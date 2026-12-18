-- Otto · data migration, old "Personal Database" → new Otto database.
-- NOT a schema migration: it defines functions in a `migrate` schema and moves nothing by itself.
-- Run it only after Samuel has seen the list (what moves, row counts, decisions) and said yes.
--
-- How it runs (Samuel's choice, Dec 18: no database password anywhere):
--   1. Samuel creates his account in the new app (every row is owned by his user).
--   2. A session with SQL access to both projects runs each read query in next/supabase/data/old_otto_read_queries.sql
--      on the OLD project (plain SELECTs: the old database is only read). Each returns one line of SQL,
--      `select * from migrate.add(...)` or `select * from migrate.expect(...)`, to run as-is on the NEW project.
--      migrate.add checks the batch's md5, so a batch that was cut or changed on the way is refused.
--      (Alternative, not used: migrate.load() pulls everything over dblink with a Vault connection string.)
--   3. select * from migrate.check();                      -- every table loaded, counts as the old database had them
--   4. select * from migrate.run('<his user id>', true);   -- dry run: does everything, reports, rolls back
--   5. select * from migrate.run('<his user id>', false);  -- the real run (refuses if he already has data)
--   6. select * from migrate.report('<his user id>');      -- counts and money totals, old vs new, any time
--
-- Old rows go through migrate.src, so the transform never reads the old database directly and can be
-- tested on any copy. Every old row with an id is recorded in private.legacy_ids (old code included),
-- so old TD-/AS-/… codes stay findable. The mapping rules are in next/docs/DATABASE.md
-- ("Old → new map", "Migration readiness"); decisions taken here are marked DECISION.

create schema if not exists migrate;
revoke all on schema migrate from public, anon, authenticated;

create table if not exists migrate.src (old_table text not null, data jsonb not null, batch text);
alter table migrate.src add column if not exists batch text;
-- What the old database had (from read query 0): rows per table and the money totals, for migrate.check().
create table if not exists migrate.expected (old_table text primary key, row_count bigint not null, sum_cents bigint);
create index if not exists src_table_idx on migrate.src (old_table);
-- Old rows left out on purpose (Samuel, Dec 18), with the reason. migrate.rows() never returns them.
create table if not exists migrate.skip (old_table text not null, old_key text not null, reason text not null,
  primary key (old_table, old_key));
-- References to a skipped row that should land on another old row instead (e.g. the closed checking → Primary Checking).
create table if not exists migrate.redirect (old_table text not null, old_key text not null, to_key text not null, reason text not null,
  primary key (old_table, old_key));
-- old key (id, or the text key of tables without one) → new row
create table if not exists migrate.map (old_table text not null, old_key text not null, new_table text not null,
  new_id bigint not null, old_code text, primary key (old_table, old_key));

-- Tables copied from the old database. Not copied (DECISION, see the list sent to Samuel):
-- routine_blocks (deprecated), chat_actions, plaid_sync_log, job_runs, data_registry,
-- spending_snapshots(+_lines), app_secrets (re-entered per function), and tables that are empty.
create or replace function migrate.tables() returns text[] language sql immutable as $$
  select array['accounts', 'areas', 'asset_electronics', 'assets', 'balance_snapshots', 'body_measurements',
    'budget_allocations', 'budget_periods', 'card_rewards', 'category_rules', 'clothing_types', 'credit_factors',
    'credit_snapshots', 'daily_activity', 'daily_checkins', 'documents', 'education', 'exercises', 'financial_goals', 'food_items',
    'food_unit_conversions', 'gifts', 'grocery_list_items', 'grocery_trip_items', 'grocery_trips', 'ideas',
    'income_sources', 'location_points', 'locations', 'meal_items', 'meal_log', 'meal_plan_items', 'meal_plans',
    'next_steps', 'pantry_items', 'people', 'plaid_category_map', 'plaid_items', 'plan_categories', 'projects',
    'receipt_items', 'receipts', 'recipe_ingredients', 'recipes', 'recurring_bills', 'sleep_nights', 'subscriptions',
    'todo_dependencies', 'todo_projects', 'todos', 'transaction_categories', 'transactions', 'vehicle_maintenance',
    'vehicle_services', 'vehicles', 'visits', 'wardrobe_items', 'workout_sets', 'workouts', 'zones']
$$;

-- ───────────── 1. Load: old database → migrate.src (server to server, nothing passes through a client) ─────────────
create or replace function migrate.load() returns table (old_table text, row_count bigint)
language plpgsql set search_path = '' as $$
declare conn text; t text;
begin
  create extension if not exists dblink with schema extensions;
  select decrypted_secret into conn from vault.decrypted_secrets where name = 'old_otto_db_url';
  if conn is null then raise exception 'Store the old database connection string in Vault as old_otto_db_url first'; end if;
  truncate migrate.src;
  foreach t in array migrate.tables() loop
    execute format('insert into migrate.src (old_table, data) select %L, j from extensions.dblink(%L, %L) as x(j jsonb)',
      t, conn, format('select to_jsonb(t) - ''location'' - ''geom'' - ''search'' from public.%I t', t));
  end loop;
  return query select s.old_table, count(*) from migrate.src s group by 1 order by 1;
end $$;

-- ───────────── 1b. Load from JSON batches (old_otto_read_queries.sql), no connection between the databases ─────────────
-- A batch: {"b": "<batch name>", "tables": {"<old table>": {"c": [column names], "r": [[values in column order], …]}}}.
-- Loading the same batch again replaces it, so a batch can be re-run safely.
create or replace function migrate.add(p jsonb, p_md5 text) returns table (old_table text, batch text, row_count bigint)
language plpgsql set search_path = '' as $$
declare t text; tb jsonb;
begin
  if md5(p::text) is distinct from p_md5 then
    raise exception 'Batch % was changed or cut on the way (md5 % ≠ %): run its read query again', p->>'b', md5(p::text), p_md5;
  end if;
  for t, tb in select key, value from jsonb_each(p->'tables') loop
    if not t = any (migrate.tables()) then raise exception 'Unknown old table %', t; end if;
    delete from migrate.src s where s.old_table = t and s.batch = p->>'b';
    insert into migrate.src (old_table, data, batch)
    select t, (select jsonb_object_agg(c.k, r.v -> (c.o::int - 1)) from jsonb_array_elements_text(tb->'c') with ordinality c(k, o)), p->>'b'
    from jsonb_array_elements(tb->'r') r(v);
  end loop;
  return query select s.old_table, s.batch, count(*) from migrate.src s where s.batch = p->>'b' group by 1, 2 order by 1;
end $$;
create or replace function migrate.expect(p jsonb) returns bigint language plpgsql set search_path = '' as $$
begin
  truncate migrate.expected;
  insert into migrate.expected select key, (value->>'n')::bigint, (value->>'cents')::bigint from jsonb_each(p);
  return (select count(*) from migrate.expected);
end $$;
-- Loaded vs the old database: one line per table, ok = true when the rows (and money totals) match.
create or replace function migrate.check() returns table (old_table text, old_rows bigint, loaded_rows bigint, old_cents bigint, loaded_cents bigint, ok boolean)
language sql stable set search_path = '' as $$
  select e.old_table, e.row_count, coalesce(l.n, 0), e.sum_cents, l.cents,
    e.row_count = coalesce(l.n, 0) and (e.sum_cents is null or e.sum_cents = l.cents)
  from migrate.expected e
  left join (select s.old_table, count(*) n,
      sum(coalesce(s.data->>'amount_cents', s.data->>'current_balance_cents')::bigint) cents
    from migrate.src s group by 1) l on l.old_table = e.old_table
  order by 6, 1
$$;

-- ───────────── helpers ─────────────
create or replace function migrate.skipped(t text, k text) returns boolean language sql stable as $$
  select exists (select 1 from migrate.skip where old_table = t and old_key = k)
$$;
create or replace function migrate.rows(t text) returns setof jsonb language sql stable as $$
  select data from migrate.src where old_table = t and not migrate.skipped(t, data ->> 'id')
  order by (data ->> 'id')::bigint nulls last, data::text
$$;
create or replace function migrate.put(t text, k text, nt text, nid bigint, code text default null) returns void
language sql as $$ insert into migrate.map values (t, k, nt, nid, code) $$;
create or replace function migrate.get(t text, k text) returns bigint language sql stable as $$
  select coalesce((select new_id from migrate.map where old_table = t and old_key = k),
    (select m.new_id from migrate.redirect d join migrate.map m on m.old_table = d.old_table and m.old_key = d.to_key
     where d.old_table = t and d.old_key = k))
$$;

-- Samuel's calls (Dec 18): what is left out and why. Matched by old code AND name, so a different
-- database (or a renumbered row) skips nothing by accident.
create or replace function migrate.decide() returns void language plpgsql as $$
begin
  truncate migrate.skip; truncate migrate.redirect;
  insert into migrate.skip (old_table, old_key, reason)
  select s.old_table, s.data ->> 'id', d.reason from migrate.src s
  join (values
    ('accounts', 'AC-00001', 'Checking (debit%', 'Closed account (no transactions). Its bills and income now point at Primary Checking'),
    ('recurring_bills', 'RB-00005', 'Student loan payment', 'Duplicate of RB-00009 Nelnet student loan ($0, on the closed account)'),
    ('subscriptions', null, 'Richdale Convenience%', 'Not a subscription: one-time store charges'),
    ('subscriptions', null, '1 Stop Market%', 'Not a subscription: one-time store charges'),
    ('subscriptions', null, 'Checking account service fee%', 'Flagged as likely false: a bank fee, not a subscription'),
    ('subscriptions', null, 'Payment To Dashpass%', 'Flagged as likely false: DashPass charges, no bill behind it')
  ) d(old_table, code, name, reason)
    on s.old_table = d.old_table and (d.code is null or s.data ->> 'code' = d.code) and s.data ->> 'name' ilike d.name
  where d.old_table <> 'subscriptions' or s.data ->> 'recurring_bill_id' is null;
  -- the closed account's one balance snapshot goes with it
  insert into migrate.skip (old_table, old_key, reason)
  select 'balance_snapshots', s.data ->> 'id', 'Snapshot of the closed account ' || k.old_key
  from migrate.src s join migrate.skip k on k.old_table = 'accounts' and k.old_key = s.data ->> 'account_id'
  where s.old_table = 'balance_snapshots';
  -- bills, income and transactions that named the closed account land on Primary Checking (where the wages arrive)
  insert into migrate.redirect (old_table, old_key, to_key, reason)
  select 'accounts', k.old_key, a.data ->> 'id', 'Closed account → ' || (a.data ->> 'name')
  from migrate.skip k
  join migrate.src a on a.old_table = 'accounts' and a.data ->> 'name' ilike 'Primary Checking%' and coalesce(a.data ->> 'status', 'active') <> 'closed'
  where k.old_table = 'accounts';
end $$;
create or replace function migrate.ts(v jsonb, k text) returns timestamptz language sql immutable as $$ select (v ->> k)::timestamptz $$;
create or replace function migrate.d(v jsonb, k text) returns date language sql immutable as $$ select (v ->> k)::date $$;
create or replace function migrate.n(v jsonb, k text) returns numeric language sql immutable as $$ select (v ->> k)::numeric $$;
create or replace function migrate.i(v jsonb, k text) returns bigint language sql immutable as $$ select round((v ->> k)::numeric)::bigint $$;
create or replace function migrate.b(v jsonb, k text) returns boolean language sql immutable as $$ select (v ->> k)::boolean $$;
create or replace function migrate.arr(v jsonb, k text) returns text[] language sql immutable as $$
  select case when jsonb_typeof(v -> k) = 'array' then array(select jsonb_array_elements_text(v -> k)) end
$$;
create or replace function migrate.cents(v jsonb, k text) returns bigint language sql immutable as $$
  select round((v ->> k)::numeric * 100)::bigint     -- old dollars → cents
$$;

-- ───────────── 2. Run: migrate.src → new tables ─────────────
-- The whole transform for one owner (Samuel's user id in the new project). Called by migrate.run.
create or replace function migrate.work(p_owner uuid) returns void
language plpgsql set search_path = public, extensions as $$
declare
  o uuid := p_owner;
  r jsonb; x jsonb; nid bigint; k text; v bigint;
  area_unsorted bigint; car_thing bigint; t_id bigint; g_id bigint; nid_empty boolean;
begin
  truncate migrate.map;
  perform migrate.decide();
  -- Codes start at 00001 (T-00001…) on tables that are still empty: a dry run uses numbers up
  -- (sequences are never rolled back), so put them back before every run.
  for k in select c.relname from pg_class c where c.relkind = 'S' and c.relnamespace = 'public'::regnamespace and c.relname like '%\_code\_seq' loop
    if to_regclass('public.' || replace(k, '_code_seq', '')) is not null then
      execute format('select not exists (select 1 from public.%I)', replace(k, '_code_seq', '')) into strict nid_empty;
      if nid_empty then perform setval('public.' || quote_ident(k), 1, false); end if;
    end if;
  end loop;

  -- ── Places ──
  for r in select * from migrate.rows('locations') loop
    insert into places (owner_id, name, address, lat, lng, radius_m, aliases, external_ids, notes, created_at)
    values (o, r->>'name', r->>'address', migrate.n(r,'lat'), migrate.n(r,'lng'), coalesce(migrate.n(r,'radius_m'), 100),
      coalesce(migrate.arr(r,'aliases'), '{}'),
      case when r->>'owntracks_rid' is not null then jsonb_build_object('owntracks_rid', r->>'owntracks_rid') else '{}' end,
      r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('locations', r->>'id', 'places', nid, r->>'code');
  end loop;
  update places p set parent_id = migrate.get('locations', s.data->>'parent_location_id')
    from migrate.src s where s.old_table = 'locations' and s.data->>'parent_location_id' is not null
      and p.id = migrate.get('locations', s.data->>'id');
  for r in select * from migrate.rows('zones') loop
    insert into zones (owner_id, name, geojson, notes, created_at)
    values (o, r->>'name', r->'geojson', r->>'notes', coalesce(migrate.ts(r,'created_at'), now())) returning id into nid;
    perform migrate.put('zones', r->>'id', 'zones', nid, r->>'code');
  end loop;

  -- ── Life areas and the activity library (each area gets a General activity) ──
  for r in select * from migrate.rows('areas') loop
    insert into life_areas (owner_id, key, name, description, sort, created_at)
    values (o, r->>'key', r->>'name', r->>'description', coalesce(migrate.i(r,'sort'), 0), coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('areas', r->>'id', 'life_areas', nid);
    insert into activities (owner_id, area_id, name, description) values (o, nid, 'General', 'Tasks from the old Otto')
    returning id into v;
    perform migrate.put('areas.general', r->>'id', 'activities', v);
  end loop;
  insert into life_areas (owner_id, key, name, sort) values (o, 'unsorted', 'Unsorted', 99) returning id into area_unsorted;
  insert into activities (owner_id, area_id, name, description) values (o, area_unsorted, 'General', 'Tasks from the old Otto with no area')
  returning id into v;
  perform migrate.put('areas.general', 'unsorted', 'activities', v);

  -- Calendars from the old plan categories (a task's old `category` picks its calendar)
  for r in select * from migrate.rows('plan_categories') loop
    insert into calendars (owner_id, name, color, source, sort) values (o, r->>'label', r->>'color', 'otto', coalesce(migrate.i(r,'sort'), 0))
    returning id into nid;
    perform migrate.put('plan_categories', r->>'key', 'calendars', nid);
  end loop;

  -- ── Money ──
  for r in select * from migrate.rows('plaid_items') loop
    insert into bank_connections (owner_id, provider, external_id, institution_id, institution_name, status, last_error, last_synced_at, created_at)
    values (o, 'plaid', r->>'item_id', r->>'institution_id', r->>'institution_name',
      case r->>'status' when 'good' then 'ok' when 'login_required' then 'needs_login' when 'error' then 'error' else 'ok' end,
      r->>'last_error', migrate.ts(r,'last_synced_at'), coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('plaid_items', r->>'id', 'bank_connections', nid);
    -- The bank's access token is never copied through chat: the connection comes over as needing a new login.
    if r->>'access_token' is not null then
      insert into private.bank_tokens (connection_id, access_token, sync_cursor) values (nid, r->>'access_token', r->>'sync_cursor');
    else
      update bank_connections set status = 'needs_login', last_error = 'Link the bank again in the new Otto' where id = nid;
    end if;
  end loop;

  for r in select * from migrate.rows('accounts') loop
    insert into accounts (owner_id, connection_id, external_id, name, institution, type, subtype, mask, credit_limit_cents, apr,
      statement_date, payment_due_date, status, notes, created_at)
    values (o, migrate.get('plaid_items', r->>'plaid_item_id'), r->>'plaid_account_id', r->>'name', r->>'institution',
      case r->>'account_type' when 'checking' then 'checking' when 'savings' then 'savings' when 'credit card' then 'credit'
        when 'credit' then 'credit' when 'loan' then 'loan' when 'investment' then 'investment' when 'cash' then 'cash' else 'other' end,
      r->>'subtype', r->>'mask', migrate.i(r,'credit_limit_cents'), migrate.n(r,'interest_rate'),
      migrate.d(r,'statement_date'), migrate.d(r,'payment_due_date'),
      case when r->>'status' = 'closed' then 'closed' else 'open' end, r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('accounts', r->>'id', 'accounts', nid, r->>'code');
  end loop;
  insert into balance_snapshots (owner_id, account_id, captured_on, balance_cents, captured_at, created_at)
  select o, migrate.get('accounts', s->>'account_id'), migrate.d(s,'captured_on'), migrate.i(s,'balance_cents'),
         coalesce(migrate.ts(s,'created_at'), now()), coalesce(migrate.ts(s,'created_at'), now())
  from migrate.rows('balance_snapshots') s where migrate.get('accounts', s->>'account_id') is not null
  on conflict (account_id, captured_on) do nothing;
  -- the old "current balance" becomes that day's snapshot (balances live in one place now)
  insert into balance_snapshots (owner_id, account_id, captured_on, balance_cents, available_cents, captured_at)
  select o, migrate.get('accounts', a->>'id'), coalesce(migrate.ts(a,'balance_updated_at'), now())::date,
         migrate.i(a,'current_balance_cents'), migrate.i(a,'available_balance_cents'), coalesce(migrate.ts(a,'balance_updated_at'), now())
  from migrate.rows('accounts') a where a->>'current_balance_cents' is not null
  on conflict (account_id, captured_on) do update set balance_cents = excluded.balance_cents,
    available_cents = excluded.available_cents, captured_at = excluded.captured_at;

  -- Categories. Old parent_category was free text (Food, Fixed…): each name that isn't a category
  -- itself becomes a parent category; a category naming itself as parent has none.
  for k in select distinct c->>'parent_category' from migrate.rows('transaction_categories') c
           where c->>'parent_category' is not null
             and not exists (select 1 from migrate.rows('transaction_categories') c2 where c2->>'name' = c->>'parent_category') loop
    insert into categories (owner_id, name, kind) values (o, k,
      (select c->>'category_type' from migrate.rows('transaction_categories') c where c->>'parent_category' = k limit 1))
    returning id into nid;
    perform migrate.put('category_groups', k, 'categories', nid);
  end loop;
  for r in select * from migrate.rows('transaction_categories') loop
    insert into categories (owner_id, parent_id, name, kind, default_weekly_cents, rollover, sort, created_at)
    values (o, migrate.get('category_groups', r->>'parent_category'), r->>'name', r->>'category_type',
      migrate.i(r,'default_weekly_cents'), coalesce(migrate.b(r,'rollover_enabled'), false), coalesce(migrate.i(r,'sort_order'), 0),
      coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('transaction_categories', r->>'id', 'categories', nid, r->>'code');
  end loop;
  update categories c set parent_id = migrate.get('transaction_categories', p->>'id')
  from migrate.rows('transaction_categories') ch, migrate.rows('transaction_categories') p
  where p->>'name' = ch->>'parent_category' and p->>'id' <> ch->>'id' and c.id = migrate.get('transaction_categories', ch->>'id');
  insert into provider_category_map (owner_id, provider, provider_category, category_id, exclude_from_budget, notes)
  select o, 'plaid', m->>'plaid_category', migrate.get('transaction_categories', m->>'category_id'),
         coalesce(migrate.b(m,'exclude_from_budget'), false), m->>'notes'
  from migrate.rows('plaid_category_map') m;

  for r in select * from migrate.rows('transactions') loop
    insert into transactions (owner_id, account_id, posted_on, authorized_on, amount_cents, merchant, description, category_id, pending,
      exclude_from_budget, source, external_id, pending_external_id, provider_category, provider_category_detail, payment_channel,
      lat, lng, city, region, address, notes, removed_at, created_at)
    values (o, migrate.get('accounts', r->>'account_id'), migrate.d(r,'transaction_date'), migrate.d(r,'authorized_date'),
      migrate.i(r,'amount_cents'), r->>'merchant', r->>'description', migrate.get('transaction_categories', r->>'category_id'),
      coalesce(migrate.b(r,'pending'), false), coalesce(migrate.b(r,'exclude_from_budget'), false),
      case when r->>'source' in ('manual', 'plaid', 'import', 'otto') then r->>'source' else 'import' end,
      r->>'plaid_transaction_id', r->>'plaid_pending_transaction_id', r->>'plaid_category_primary', r->>'plaid_category_detailed',
      r->>'payment_channel', migrate.n(r,'location_lat'), migrate.n(r,'location_lon'), r->>'location_city', r->>'location_region',
      r->>'location_address', r->>'notes', migrate.ts(r,'removed_at'), coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('transactions', r->>'id', 'transactions', nid, r->>'code');
  end loop;

  insert into category_rules (owner_id, match_text, category_id, exclude_from_budget, created_from_transaction_id, created_at)
  select o, c->>'match_text', migrate.get('transaction_categories', c->>'category_id'), coalesce(migrate.b(c,'exclude_from_budget'), false),
         migrate.get('transactions', c->>'created_from_transaction_id'), coalesce(migrate.ts(c,'created_at'), now())
  from migrate.rows('category_rules') c;

  for r in select * from migrate.rows('budget_periods') loop
    insert into budget_periods (owner_id, starts_on, ends_on, expected_income_cents, status, notes, created_at)
    values (o, migrate.d(r,'week_start'), migrate.d(r,'week_end'), migrate.i(r,'expected_income_cents'),
      case when r->>'status' in ('planned', 'open', 'closed') then r->>'status' else 'open' end, r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('budget_periods', r->>'id', 'budget_periods', nid, r->>'code');
  end loop;
  insert into budget_lines (owner_id, period_id, category_id, planned_cents, carried_in_cents, notes, created_at)
  select o, migrate.get('budget_periods', b->>'period_id'), migrate.get('transaction_categories', b->>'category_id'),
         coalesce(migrate.i(b,'planned_cents'), 0), coalesce(migrate.i(b,'carried_in_cents'), 0), b->>'notes', coalesce(migrate.ts(b,'created_at'), now())
  from migrate.rows('budget_allocations') b;

  -- Recurring. DECISION: a $0 "fixed" bill means the amount isn't known → amount from past payments.
  -- A card payment whose amount is the card's balance: account_id = paid from, target = the card.
  for r in select * from migrate.rows('recurring_bills') loop
    insert into recurring (owner_id, kind, name, amount_cents, amount_source, cadence, due_day, autopay, account_id, target_account_id,
      category_id, match_text, status, notes, created_at)
    values (o, 'bill', r->>'name',
      case when r->>'amount_source' = 'fixed' and migrate.i(r,'amount_cents') > 0 then migrate.i(r,'amount_cents') end,
      case when r->>'amount_source' = 'fixed' and migrate.i(r,'amount_cents') > 0 then 'fixed'
           when r->>'amount_source' = 'fixed' then 'average' else r->>'amount_source' end,
      coalesce(r->>'frequency', 'monthly'), migrate.i(r,'due_day'), coalesce(migrate.b(r,'autopay'), false),
      migrate.get('accounts', r->>'account_id'),
      case when r->>'amount_source' in ('account_balance', 'statement_balance') then migrate.get('accounts', r->>'source_account_id') end,
      migrate.get('transaction_categories', r->>'category_id'), r->>'match_text',
      case when coalesce(migrate.b(r,'active'), true) then 'active' else 'paused' end,
      concat_ws(E'\n', r->>'notes', case when migrate.skipped('accounts', r->>'account_id')
        then 'Moved from the closed account ' || (select data->>'name' from migrate.src where old_table = 'accounts' and data->>'id' = r->>'account_id') || ': check which account pays this' end),
      coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('recurring_bills', r->>'id', 'recurring', nid, r->>'code');
  end loop;
  -- A subscription that has a bill row is the same charge: the bill becomes a subscription (no second row).
  for r in select * from migrate.rows('subscriptions') loop
    if migrate.get('recurring_bills', r->>'recurring_bill_id') is not null then
      update recurring set kind = 'subscription', cancel_url = coalesce(r->>'cancel_url', cancel_url),
        detected = coalesce(migrate.b(r,'detected'), detected), match_text = coalesce(match_text, r->>'merchant_match'),
        notes = concat_ws(E'\n', notes, r->>'notes')
      where id = migrate.get('recurring_bills', r->>'recurring_bill_id')
      returning id into nid;
    else
      insert into recurring (owner_id, kind, name, amount_cents, amount_source, cadence, next_due_on, match_text, status, detected,
        cancel_url, notes, created_at)
      values (o, 'subscription', r->>'name', nullif(migrate.i(r,'amount_cents'), 0),
        case when coalesce(migrate.i(r,'amount_cents'), 0) > 0 then 'fixed' else 'average' end,
        coalesce(r->>'cadence', 'monthly'), migrate.d(r,'next_charge_on'), r->>'merchant_match',
        case r->>'status' when 'cancelled' then 'cancelled' when 'paused' then 'paused' else 'active' end,
        coalesce(migrate.b(r,'detected'), false), r->>'cancel_url', r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
      returning id into nid;
    end if;
    perform migrate.put('subscriptions', r->>'id', 'recurring', nid);
  end loop;
  for r in select * from migrate.rows('income_sources') loop
    insert into recurring (owner_id, kind, name, amount_cents, amount_source, cadence, account_id, next_due_on, status, notes, created_at)
    values (o, 'income', r->>'name', nullif(migrate.i(r,'net_amount_cents'), 0),
      case when coalesce(migrate.i(r,'net_amount_cents'), 0) > 0 then 'fixed' else 'average' end,
      coalesce(r->>'frequency', 'monthly'), migrate.get('accounts', r->>'account_id'), migrate.d(r,'next_expected_date'),
      case when coalesce(migrate.b(r,'active'), true) then 'active' else 'paused' end,
      concat_ws(E'\n', nullif('Source: ' || coalesce(r->>'source_type', ''), 'Source: '), r->>'notes',
        case when migrate.skipped('accounts', r->>'account_id') then 'Moved from the closed account: deposits arrive in Primary Checking' end),
      coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('income_sources', r->>'id', 'recurring', nid, r->>'code');
  end loop;

  for r in select * from migrate.rows('financial_goals') loop
    insert into goals (owner_id, name, kind, unit, target_value, current_value, target_date, weekly_contribution, category_id,
      priority, status, notes, created_at)
    values (o, r->>'name', case r->>'goal_type' when 'debt' then 'debt' when 'purchase' then 'purchase' else 'savings' end, 'cents',
      coalesce(migrate.n(r,'target_amount_cents'), 0), coalesce(migrate.n(r,'saved_amount_cents'), 0), migrate.d(r,'target_date'),
      migrate.n(r,'weekly_contribution_cents'), migrate.get('transaction_categories', r->>'category_id'),
      case r->>'priority' when 'high' then 1 when 'medium' then 2 when 'low' then 3 else 4 end,
      case when r->>'status' in ('active', 'paused', 'done', 'dropped') then r->>'status' else 'active' end,
      r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('financial_goals', r->>'id', 'goals', nid, r->>'code');
  end loop;

  -- DECISION: card rewards (3) have no table yet → a note on the card's account.
  update accounts a set notes = concat_ws(E'\n', a.notes, 'Rewards: ' || cr.txt)
  from (select migrate.get('accounts', c->>'account_id') acct,
               string_agg(concat_ws(' ', c->>'category_name', (migrate.n(c,'cashback_rate') * 100)::numeric(5,2) || '%',
                 'from ' || (c->>'period_start'), 'to ' || (c->>'period_end'), c->>'notes'), '; ') txt
        from migrate.rows('card_rewards') c group by 1) cr
  where a.id = cr.acct;

  insert into credit_reports (owner_id, captured_on, source, score, band, factors, notes, created_at)
  select o, migrate.d(s,'captured_on'), coalesce(s->>'source', 'unknown'), migrate.i(s,'score_value'), s->>'score_band',
         coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('factor', f->>'factor', 'rating', f->>'rating',
           'impact', f->>'impact', 'notes', f->>'notes')))
           from migrate.rows('credit_factors') f where f->>'snapshot_id' = s->>'id'), '[]'::jsonb),
         s->>'notes', coalesce(migrate.ts(s,'created_at'), now())
  from migrate.rows('credit_snapshots') s;

  -- ── Assets: groups › types from the old category › sub_category ──
  for r in select distinct jsonb_build_object('g', g.name, 'sort', g.sort) from migrate.rows('assets') a
           cross join lateral (select case a->>'category'
             when 'Musical Instrument' then 'Instruments' when 'Sporting Goods' then 'Sporting goods' when 'Jewelry' then 'Jewelry & watches'
             when 'Accessory' then 'Accessories' when 'Vehicle' then 'Vehicles' else a->>'category' end as name, 0 as sort) g loop
    insert into asset_groups (owner_id, name) values (o, r->>'g') on conflict (owner_id, name) do nothing;
  end loop;
  insert into asset_groups (owner_id, name) values (o, 'Vehicles'), (o, 'Clothing') on conflict (owner_id, name) do nothing;
  for r in select * from migrate.rows('assets') loop
    k := case r->>'category'
      when 'Musical Instrument' then 'Instruments' when 'Sporting Goods' then 'Sporting goods' when 'Jewelry' then 'Jewelry & watches'
      when 'Accessory' then 'Accessories' when 'Vehicle' then 'Vehicles' else r->>'category' end;
    select id into g_id from asset_groups where owner_id = o and name = k;
    k := case
      when r->>'category' = 'Vehicle' then 'Car'
      when r->>'sub_category' is null then 'Other ' || lower(case r->>'category' when 'Musical Instrument' then 'instrument' else r->>'category' end)
      when r->>'category' = 'Musical Instrument' and r->>'sub_category' = 'Accessory' then 'Instrument accessory'
      else upper(left(r->>'sub_category', 1)) || lower(substr(r->>'sub_category', 2)) end;
    insert into asset_types (owner_id, group_id, name, layout) values (o, g_id, k,
      case when r->>'category' = 'Electronics' then
        '{"sections":[{"key":"specs","title":"Specs","fields":[{"key":"model_number","label":"Model number","type":"text"},{"key":"storage","label":"Storage","type":"text"},{"key":"express_service_code","label":"Express service code","type":"text"},{"key":"year_made","label":"Year made","type":"number"},{"key":"form_factor","label":"Form factor","type":"text"}]}]}'::jsonb
      else '{"sections":[]}'::jsonb end)
    on conflict (owner_id, group_id, name) do nothing;
    select id into t_id from asset_types where owner_id = o and group_id = g_id and name = k;
    x := (select e from migrate.rows('asset_electronics') e where e->>'asset_id' = r->>'id' limit 1);
    insert into things (owner_id, asset_type_id, name, brand, model, serial_number, color, condition, status, acquired_on,
      purchase_price_cents, estimated_value_cents, warranty_until, place_id, lat, lng, location_note, location_source,
      location_updated_at, attributes, notes, created_at)
    values (o, t_id, r->>'item', r->>'brand', r->>'model', x->>'serial_number', r->>'color',
      case when r->>'condition' in ('new', 'excellent', 'good', 'fair', 'poor', 'broken') then r->>'condition' end,
      case when r->>'status' in ('owned', 'lent', 'stored', 'for_sale', 'sold', 'lost', 'gone') then r->>'status' else 'owned' end,
      migrate.d(r,'acquired_date'), migrate.cents(r,'purchase_price'), migrate.cents(r,'estimated_value'), migrate.d(x,'warranty_expiration'),
      migrate.get('locations', r->>'location_id'), migrate.n(r,'location_lat'), migrate.n(r,'location_lng'), r->>'location_note',
      case when r->>'location_source' in ('manual', 'tracker', 'place', 'photo') then r->>'location_source' end,
      migrate.ts(r,'location_updated_at'),
      case when x is null then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object('model_number', x->>'model_number',
        'storage', x->>'storage_capacity', 'express_service_code', x->>'express_service_code',
        'year_made', migrate.i(x,'manufactured_year'), 'form_factor', x->'specs'->>'form_factor')) end,
      concat_ws(E'\n', r->>'notes', case when coalesce(r->>'owner', 'Samuel') <> 'Samuel' then 'Owner: ' || (r->>'owner') end),
      coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('assets', r->>'id', 'things', nid, r->>'code');
    if r->>'category' = 'Vehicle' then car_thing := nid; end if;
  end loop;

  -- The car: the old vehicles row is the same Jetta as the Vehicle asset (AS-00001): one asset + its vehicle facts.
  for r in select * from migrate.rows('vehicles') loop
    if car_thing is null then
      select id into g_id from asset_groups where owner_id = o and name = 'Vehicles';
      insert into asset_types (owner_id, group_id, name) values (o, g_id, 'Car') on conflict (owner_id, group_id, name) do nothing;
      select id into t_id from asset_types where owner_id = o and group_id = g_id and name = 'Car';
      insert into things (owner_id, asset_type_id, name, status) values (o, t_id, coalesce(r->>'name', 'Car'), 'owned') returning id into car_thing;
    end if;
    update things set brand = coalesce(brand, r->>'make'), model = coalesce(nullif(model, ''), r->>'model'),
      acquired_on = coalesce(acquired_on, migrate.d(r,'purchased_on')), notes = concat_ws(E'\n', notes, r->>'notes')
    where id = car_thing;
    insert into vehicles (thing_id, owner_id, vin, year, plate) values (car_thing, o, r->>'vin', migrate.i(r,'year'), r->>'plate');
    perform migrate.put('vehicles', r->>'id', 'things', car_thing);
    if r->>'odometer_miles' is not null then
      insert into vehicle_logs (owner_id, thing_id, kind, on_date, odometer_mi, description)
      values (o, car_thing, 'odometer', coalesce(migrate.d(r,'odometer_on'), current_date), migrate.i(r,'odometer_miles'), 'Odometer from the old Otto');
    end if;
  end loop;
  for r in select * from migrate.rows('vehicle_services') loop
    insert into vehicle_logs (owner_id, thing_id, kind, on_date, odometer_mi, description, cost_cents, shop, next_due_on, next_due_mi,
      transaction_id, created_at)
    values (o, coalesce(migrate.get('vehicles', r->>'vehicle_id'), car_thing),
      case when r->>'kind' in ('fuel', 'service', 'repair', 'inspection', 'registration', 'odometer') then r->>'kind' else 'other' end,
      migrate.d(r,'service_on'), migrate.i(r,'odometer_miles'), r->>'description',
      case when migrate.get('transactions', r->>'transaction_id') is null then migrate.i(r,'cost_cents') end, r->>'shop',
      migrate.d(r,'next_due_on'), migrate.i(r,'next_due_miles'), migrate.get('transactions', r->>'transaction_id'), coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('vehicle_services', r->>'id', 'vehicle_logs', nid);
  end loop;
  -- DECISION: an old maintenance row on a day that already has a service log is the same work (logged twice).
  for r in select * from migrate.rows('vehicle_maintenance') loop
    v := coalesce(migrate.get('assets', r->>'asset_id'), car_thing);
    select id into nid from vehicle_logs where thing_id = v and on_date = migrate.d(r,'service_date') limit 1;
    if nid is null then
      insert into vehicle_logs (owner_id, thing_id, kind, on_date, odometer_mi, description, cost_cents, shop, next_due_on, next_due_mi, notes, created_at)
      values (o, v, 'service', migrate.d(r,'service_date'), migrate.i(r,'odometer'), r->>'service_type', migrate.cents(r,'cost'), r->>'shop',
        migrate.d(r,'next_due_date'), migrate.i(r,'next_due_odometer'), r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
      returning id into nid;
    end if;
    perform migrate.put('vehicle_maintenance', r->>'id', 'vehicle_logs', nid, r->>'code');
  end loop;

  -- Clothing: each old clothing type is an asset type in the Clothing group; garments are assets of those types.
  select id into g_id from asset_groups where owner_id = o and name = 'Clothing';
  for r in select * from migrate.rows('clothing_types') loop
    insert into asset_types (owner_id, group_id, name, properties, sort)
    values (o, g_id, r->>'label', jsonb_strip_nulls(jsonb_build_object('code', r->>'code', 'slot', r->>'category',
      'warmth', migrate.i(r,'default_warmth'), 'wears_before_wash', migrate.i(r,'default_wears_before_wash'))), coalesce(migrate.i(r,'sort'), 0))
    returning id into nid;
    perform migrate.put('clothing_types', r->>'code', 'asset_types', nid);
  end loop;
  for r in select * from migrate.rows('wardrobe_items') loop
    t_id := migrate.get('clothing_types', r->>'type_code');
    if t_id is null then
      insert into asset_types (owner_id, group_id, name) values (o, g_id, 'Other clothing') on conflict (owner_id, group_id, name) do nothing;
      select id into t_id from asset_types where owner_id = o and group_id = g_id and name = 'Other clothing';
    end if;
    insert into things (owner_id, asset_type_id, name, brand, color, condition, status, acquired_on, purchase_price_cents,
      estimated_value_cents, value_as_of, transaction_id, image_path, notes, created_at)
    values (o, t_id, r->>'name', r->>'brand', r->>'color',
      case when r->>'condition' in ('new', 'excellent', 'good', 'fair', 'poor', 'broken') then r->>'condition' end,
      case when coalesce(migrate.b(r,'retired'), false) then 'gone' else 'owned' end, migrate.d(r,'purchased_on'),
      case when migrate.get('transactions', r->>'transaction_id') is null then migrate.i(r,'purchase_price_cents') end,
      migrate.i(r,'est_value_cents'), migrate.d(r,'est_value_on'), migrate.get('transactions', r->>'transaction_id'), r->>'image_url',
      concat_ws(E'\n', r->>'notes', 'Retired: ' || (r->>'retired_reason')), coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('wardrobe_items', r->>'id', 'things', nid);
    insert into garments (thing_id, owner_id, size, fit, material, pattern, secondary_color, sleeve_length, neckline, care, formality, seasons,
      warmth, wears_before_wash, wears_since_wash, laundry_status, last_worn_on, favorite, store, retail_price_cents, product_title,
      product_url, stock_image_path, image_choice)
    values (nid, o, r->>'size', r->>'fit', r->>'material', r->>'pattern', r->>'secondary_color', r->>'sleeve_length', r->>'neckline',
      r->>'care', r->>'formality', coalesce(migrate.arr(r,'seasons'), case when r->>'season' is not null then array[r->>'season'] end, '{}'),
      migrate.i(r,'warmth'), migrate.i(r,'wears_before_wash'), coalesce(migrate.i(r,'wears_since_wash'), 0),
      case when r->>'laundry_status' in ('clean', 'worn', 'dirty', 'washing') then r->>'laundry_status' else 'clean' end,
      migrate.d(r,'last_worn_on'), coalesce(migrate.b(r,'favorite'), false), r->>'store', migrate.i(r,'retail_price_cents'),
      r->>'product_title', r->>'product_url', r->>'stock_image_path',
      case when r->>'image_choice' in ('photo', 'stock', 'cutout') then r->>'image_choice' end);
  end loop;

  -- ── Plan: projects, tasks (T- codes; old TD- code kept), dependencies, next steps, ideas ──
  for r in select * from migrate.rows('projects') loop
    insert into projects (owner_id, title, kind, status, area_id, target_date, completed_at, details, notes, created_at)
    values (o, r->>'title', case when r->>'kind' = 'ongoing' then 'ongoing' else 'project' end,
      case r->>'status' when 'done' then 'done' when 'paused' then 'paused' when 'dropped' then 'dropped' else 'active' end,
      migrate.get('areas', r->>'area_id'), migrate.d(r,'target_date'), migrate.ts(r,'completed_at'), r->>'details', r->>'notes',
      coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('projects', r->>'id', 'projects', nid, r->>'code');
  end loop;
  update projects p set parent_id = migrate.get('projects', s->>'parent_id')
  from migrate.rows('projects') s where s->>'parent_id' is not null and p.id = migrate.get('projects', s->>'id');
  update goals g set project_id = migrate.get('projects', f->>'project_id')
  from migrate.rows('financial_goals') f where f->>'project_id' is not null and g.id = migrate.get('financial_goals', f->>'id');

  for r in select j from migrate.rows('todos') j order by (j->>'created_at')::timestamptz, (j->>'id')::bigint loop
    -- the task's activity = its area's General activity (area from area_id, else from the old domain tag)
    k := coalesce(r->>'area_id', (select a->>'id' from migrate.rows('areas') a where a->>'key' = case r->>'domain_tag'
           when 'vehicle' then 'car' when 'finance' then 'money' when 'education' then 'school' when 'health' then 'health'
           when 'system' then 'otto' end), 'unsorted');
    insert into tasks (owner_id, activity_id, title, notes, status, priority, due_on, hard_deadline, scheduled_start, scheduled_end,
      effort_minutes, someday, project_id, calendar_id, thing_id, claimed_by, claimed_at, closed_at, reviewed_at, created_at)
    values (o, migrate.get('areas.general', k), r->>'title', r->>'notes',
      case when r->>'status' in ('open', 'done', 'cancelled') then r->>'status' else 'open' end,
      case r->>'priority' when 'high' then 1 when 'medium' then 2 when 'low' then 3 else 4 end,
      migrate.d(r,'due_date'), coalesce(migrate.b(r,'hard_deadline'), false), migrate.ts(r,'scheduled_start'), migrate.ts(r,'scheduled_end'),
      migrate.i(r,'effort_minutes'), coalesce(migrate.b(r,'someday'), false), migrate.get('projects', r->>'project_id'),
      migrate.get('plan_categories', r->>'category'), migrate.get('assets', r->>'asset_id'), r->>'claimed_by', migrate.ts(r,'claimed_at'),
      case when r->>'status' in ('done', 'cancelled') then coalesce(migrate.ts(r,'completed_at'),
        case when r->>'status' = 'done' then coalesce(migrate.ts(r,'created_at'), now()) end) end,
      migrate.ts(r,'reviewed_at'), coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('todos', r->>'id', 'tasks', nid, r->>'code');
  end loop;
  insert into task_dependencies (owner_id, blocker_id, blocked_id, note, created_at)
  select o, migrate.get('todos', d->>'blocker_todo_id'), migrate.get('todos', d->>'blocked_todo_id'), d->>'note', coalesce(migrate.ts(d,'created_at'), now())
  from migrate.rows('todo_dependencies') d
  where migrate.get('todos', d->>'blocker_todo_id') is not null and migrate.get('todos', d->>'blocked_todo_id') is not null
  on conflict do nothing;
  insert into links (owner_id, from_type, from_id, to_type, to_id, relation, note, created_by, created_at)
  select o, 'task', migrate.get('todos', l->>'todo_id'), 'project', migrate.get('projects', l->>'project_id'), 'also_in', l->>'note', 'user',
         coalesce(migrate.ts(l,'created_at'), now())
  from migrate.rows('todo_projects') l
  where migrate.get('todos', l->>'todo_id') is not null and migrate.get('projects', l->>'project_id') is not null;

  for r in select * from migrate.rows('next_steps') loop
    insert into next_steps (owner_id, task_id, project_id, step, why, source, status, rank, resolved_at, created_at)
    values (o, migrate.get('todos', r->>'task_id'), migrate.get('projects', r->>'project_id'), r->>'step', r->>'why', coalesce(r->>'source', 'otto'),
      case r->>'status' when 'suggested' then 'open' when 'accepted' then 'open' when 'done' then 'done' when 'dismissed' then 'dismissed'
        when 'later' then 'later' else 'open' end,
      coalesce(migrate.i(r,'rank'), 100), migrate.ts(r,'resolved_at'), coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('next_steps', r->>'id', 'next_steps', nid, r->>'code');
  end loop;
  for r in select * from migrate.rows('ideas') loop
    insert into ideas (owner_id, title, pitch, origin, had_on, area_id, score_demand, score_feasibility, score_money, score_fit,
      biggest_unknown, next_test, status, project_id, notes, created_at)
    values (o, r->>'title', r->>'pitch', r->>'origin', migrate.d(r,'had_on'), migrate.get('areas', r->>'area_id'),
      migrate.i(r,'score_demand'), migrate.i(r,'score_feasibility'), migrate.i(r,'score_money'), migrate.i(r,'score_fit'),
      r->>'biggest_unknown', r->>'next_test',
      case r->>'status' when 'raw' then 'new' when 'exploring' then 'testing' when 'promoted' then 'promoted' when 'parked' then 'parked'
        when 'dropped' then 'dropped' else 'new' end,
      migrate.get('projects', r->>'project_id'), r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('ideas', r->>'id', 'ideas', nid, r->>'code');
  end loop;

  -- ── Movement: one device (his phone via OwnTracks), raw points, visits ──
  for k in select distinct coalesce(p->>'device', 'phone') from migrate.rows('location_points') p loop
    insert into devices (owner_id, name, kind, source, external_id) values (o, 'iPhone (OwnTracks ' || k || ')', 'phone', 'owntracks', k)
    returning id into nid;
    perform migrate.put('devices', k, 'devices', nid);
  end loop;
  insert into location_points (owner_id, device_id, recorded_at, lat, lng, accuracy_m, altitude_m, speed_mps, battery_pct, source, created_at)
  select o, migrate.get('devices', coalesce(p->>'device', 'phone')), migrate.ts(p,'recorded_at'), migrate.n(p,'lat'), migrate.n(p,'lon'),
         migrate.n(p,'accuracy_m'), migrate.n(p,'altitude_m'), migrate.n(p,'speed_kmh') / 3.6, migrate.n(p,'battery_pct'), coalesce(p->>'source', 'owntracks'),
         coalesce(migrate.ts(p,'created_at'), now())
  from migrate.rows('location_points') p;
  for r in select * from migrate.rows('visits') loop
    insert into visits (owner_id, place_id, place_name, arrived_at, left_at, lat, lng, status, source, notes, created_at)
    values (o, migrate.get('locations', r->>'location_id'), r->>'place_name', migrate.ts(r,'arrived_at'), migrate.ts(r,'left_at'),
      migrate.n(r,'lat'), migrate.n(r,'lon'),
      case r->>'status' when 'declined' then 'ignored' when 'confirmed' then 'confirmed' else 'suggested' end,
      coalesce(r->>'source', 'detected'), r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('visits', r->>'id', 'visits', nid, r->>'code');
  end loop;

  -- ── Body ──
  insert into daily_metrics (owner_id, on_date, steps, active_kcal, distance_m, resting_hr_bpm, hrv_ms, source, created_at)
  select distinct on (migrate.d(a,'activity_date')) o, migrate.d(a,'activity_date'), migrate.i(a,'steps'), migrate.n(a,'active_energy_kcal'),
         migrate.n(a,'distance_walking_running_qty') * case a->>'distance_unit' when 'km' then 1000 when 'm' then 1 else 1609.344 end,
         migrate.n(a,'resting_hr_bpm'), migrate.n(a,'hrv_ms'), coalesce(a->>'source', 'apple_health'), coalesce(migrate.ts(a,'created_at'), now())
  from migrate.rows('daily_activity') a
  order by migrate.d(a,'activity_date'), migrate.ts(a,'updated_at') desc nulls last;
  insert into sleep_nights (owner_id, night_of, bedtime, wake_at, in_bed_min, asleep_min, deep_min, rem_min, core_min, awake_min, source, created_at)
  select distinct on (migrate.d(s,'sleep_date')) o, migrate.d(s,'sleep_date'), migrate.ts(s,'bedtime'), migrate.ts(s,'wake_time'),
         migrate.n(s,'in_bed_min'), migrate.n(s,'asleep_min'), migrate.n(s,'deep_min'), migrate.n(s,'rem_min'), migrate.n(s,'core_min'),
         migrate.n(s,'awake_min'), coalesce(s->>'source', 'apple_health'), coalesce(migrate.ts(s,'created_at'), now())
  from migrate.rows('sleep_nights') s order by migrate.d(s,'sleep_date'), migrate.ts(s,'updated_at') desc nulls last;
  for r in select * from migrate.rows('exercises') loop
    insert into exercises (owner_id, name, primary_muscle, secondary_muscles, equipment, notes, created_at)
    values (o, r->>'name', r->>'primary_muscle', coalesce(migrate.arr(r,'secondary_muscles'), '{}'), r->>'equipment', r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('exercises', r->>'id', 'exercises', nid, r->>'code');
  end loop;
  for r in select * from migrate.rows('workouts') loop
    insert into workouts (owner_id, activity_type, started_at, ended_at, duration_s, active_kcal, total_kcal, distance_m, avg_hr_bpm,
      source, external_id, notes, created_at)
    values (o, r->>'activity_type', migrate.ts(r,'start_time'), migrate.ts(r,'end_time'), migrate.i(r,'duration_seconds'),
      migrate.n(r,'active_energy_kcal'), migrate.n(r,'total_energy_kcal'),
      migrate.n(r,'distance_qty') * case r->>'distance_unit' when 'km' then 1000 when 'm' then 1 else 1609.344 end,
      migrate.n(r,'avg_heart_rate'), coalesce(r->>'source', 'apple_health'), r->>'external_id', r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('workouts', r->>'id', 'workouts', nid, r->>'code');
  end loop;
  insert into workout_sets (owner_id, workout_id, exercise_id, performed_on, set_number, reps, weight_lb, duration_s, rpe, side, is_warmup, notes, created_at)
  select o, migrate.get('workouts', s->>'workout_id'), migrate.get('exercises', s->>'exercise_id'), migrate.d(s,'performed_on'),
         coalesce(migrate.i(s,'set_number'), 1), migrate.i(s,'reps'), migrate.n(s,'weight_lb'), migrate.i(s,'duration_seconds'), migrate.n(s,'rpe'),
         s->>'side', coalesce(migrate.b(s,'is_warmup'), false), s->>'notes', coalesce(migrate.ts(s,'created_at'), now())
  from migrate.rows('workout_sets') s;
  insert into body_measurements (owner_id, measured_at, weight_lb, source, notes, created_at)
  select o, migrate.ts(m,'measured_at'), migrate.n(m,'weight_lb'), coalesce(m->>'source', 'manual'), m->>'notes', coalesce(migrate.ts(m,'created_at'), now())
  from migrate.rows('body_measurements') m;
  insert into checkins (owner_id, on_date, mood, energy, highlight, journal, created_at)
  select o, migrate.d(c,'checkin_date'), migrate.i(c,'mood'), migrate.i(c,'energy'), c->>'highlight', c->>'journal', coalesce(migrate.ts(c,'created_at'), now())
  from migrate.rows('daily_checkins') c;

  -- ── Kitchen ──
  for r in select * from migrate.rows('food_items') loop
    insert into foods (owner_id, name, emoji, store_section, purchase_unit, typical_price_cents, price_as_of, staple, notes, created_at)
    values (o, r->>'name', r->>'emoji', r->>'store_section', r->>'purchase_unit', migrate.i(r,'typical_price_cents'), migrate.d(r,'price_as_of'),
      coalesce(migrate.b(r,'is_pantry_staple'), false),
      concat_ws(E'\n', r->>'notes', 'Price source: ' || (r->>'price_source')), coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('food_items', r->>'id', 'foods', nid, r->>'code');
  end loop;
  insert into food_units (owner_id, food_id, unit, per_purchase, notes, created_at)
  select o, migrate.get('food_items', u->>'food_item_id'), u->>'unit', migrate.n(u,'units_per_purchase'), u->>'notes', coalesce(migrate.ts(u,'created_at'), now())
  from migrate.rows('food_unit_conversions') u on conflict (food_id, unit) do nothing;
  insert into pantry_items (owner_id, food_id, quantity, unit, storage, status, purchased_on, best_before)
  select o, migrate.get('food_items', p->>'food_item_id'), migrate.n(p,'quantity'), p->>'unit',
         case when p->>'location' in ('pantry', 'fridge', 'freezer', 'counter') then p->>'location' else 'other' end,
         case p->>'status' when 'low' then 'low' when 'out' then 'out' when 'out_of_stock' then 'out' else 'have' end,
         migrate.d(p,'last_purchased_on'), migrate.d(p,'best_before')
  from migrate.rows('pantry_items') p;
  for r in select * from migrate.rows('recipes') loop
    insert into recipes (owner_id, name, emoji, cuisine, meal_type, servings, prep_min, cook_min, rating, freezer_friendly, status,
      last_made_on, instructions, source_url, notes, created_at)
    values (o, r->>'name', r->>'emoji', r->>'cuisine', r->>'meal_type', migrate.i(r,'servings'), migrate.i(r,'prep_minutes'),
      migrate.i(r,'cook_minutes'), migrate.i(r,'rating'), coalesce(migrate.b(r,'freezer_friendly'), false),
      case r->>'status' when 'want_to_try' then 'to_try' when 'retired' then 'retired' else 'active' end,
      migrate.d(r,'last_made'), r->>'instructions', r->>'source_url', r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('recipes', r->>'id', 'recipes', nid, r->>'code');
  end loop;
  insert into recipe_ingredients (owner_id, recipe_id, food_id, quantity, unit, prep_note, optional, sort, created_at)
  select o, migrate.get('recipes', i->>'recipe_id'), migrate.get('food_items', i->>'food_item_id'), migrate.n(i,'quantity'), i->>'unit',
         i->>'prep_note', coalesce(migrate.b(i,'is_optional'), false),
         row_number() over (partition by i->>'recipe_id' order by (i->>'id')::bigint), coalesce(migrate.ts(i,'created_at'), now())
  from migrate.rows('recipe_ingredients') i;
  for r in select * from migrate.rows('meal_plans') loop
    insert into meal_plans (owner_id, starts_on, ends_on, budget_cents, budget_period_id, status, notes, created_at)
    values (o, coalesce(migrate.d(r,'started_on'), migrate.d(r,'week_start')), coalesce(migrate.d(r,'ended_on'), migrate.d(r,'week_start') + 6),
      migrate.i(r,'budget_cents'), migrate.get('budget_periods', r->>'budget_period_id'),
      case r->>'status' when 'active' then 'active' when 'done' then 'done' else 'planned' end, r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('meal_plans', r->>'id', 'meal_plans', nid, r->>'code');
  end loop;
  for r in select * from migrate.rows('meal_plan_items') loop
    insert into meal_plan_items (owner_id, meal_plan_id, recipe_id, title, meal_type, planned_on, servings, recipe_scale, notes, created_at)
    values (o, migrate.get('meal_plans', r->>'meal_plan_id'), migrate.get('recipes', r->>'recipe_id'), r->>'title', r->>'meal_type',
      migrate.d(r,'planned_date'), migrate.i(r,'planned_servings'), coalesce(migrate.n(r,'recipe_scale'), 1), r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('meal_plan_items', r->>'id', 'meal_plan_items', nid);
  end loop;
  update meal_plan_items m set leftover_of = migrate.get('meal_plan_items', s->>'leftover_of')
  from migrate.rows('meal_plan_items') s where s->>'leftover_of' is not null and m.id = migrate.get('meal_plan_items', s->>'id');
  for r in select * from migrate.rows('meal_log') loop
    insert into meals (owner_id, eaten_on, meal_type, kind, title, vendor, recipe_id, meal_plan_item_id, servings, transaction_id, items, notes, created_at)
    values (o, migrate.d(r,'eaten_on'),
      case when r->>'meal_type' in ('breakfast', 'lunch', 'dinner', 'snack') then r->>'meal_type' end,
      case r->>'kind' when 'eating_out' then 'restaurant' when 'takeout' then 'takeout' when 'home' then 'home' when 'planned' then 'home'
        when 'work' then 'work' else 'other' end,
      r->>'title', r->>'vendor', migrate.get('recipes', r->>'recipe_id'), migrate.get('meal_plan_items', r->>'meal_plan_item_id'),
      migrate.n(r,'servings'), migrate.get('transactions', r->>'transaction_id'),
      coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('item', i->>'item', 'quantity', migrate.n(i,'quantity'), 'unit', i->>'unit',
        'size', i->>'size', 'detail', i->>'detail', 'notes', i->>'notes')) order by (i->>'id')::bigint)
        from migrate.rows('meal_items') i where i->>'meal_id' = r->>'id'), '[]'::jsonb),
      r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('meal_log', r->>'id', 'meals', nid, r->>'code');
  end loop;
  insert into shopping_list_items (owner_id, meal_plan_id, food_id, label, quantity, needed, est_price_cents, checked, on_hand, source, notes, created_at)
  select o, migrate.get('meal_plans', g->>'meal_plan_id'), migrate.get('food_items', g->>'food_item_id'),
         coalesce(g->>'label', (select f->>'name' from migrate.rows('food_items') f where f->>'id' = g->>'food_item_id'), 'Item'),
         migrate.n(g,'purchase_qty'), g->>'needed', migrate.i(g,'est_price_cents'), coalesce(migrate.b(g,'checked'), false),
         coalesce(migrate.b(g,'on_hand'), false), coalesce(g->>'source', 'manual'), g->>'notes', coalesce(migrate.ts(g,'created_at'), now())
  from migrate.rows('grocery_list_items') g;

  -- Receipts and grocery trips → receipts (+ lines). The amount lives on the transaction once matched.
  for r in select * from migrate.rows('receipts') loop
    v := migrate.get('transactions', r->>'transaction_id');
    insert into receipts (owner_id, kind, merchant, purchased_on, tax_cents, tip_cents, total_cents, transaction_id, raw_text, notes, created_at)
    values (o, case r->>'kind' when 'dining' then 'restaurant' when 'clothing' then 'retail' when 'grocery' then 'grocery'
        when 'fuel' then 'fuel' when 'retail' then 'retail' when 'restaurant' then 'restaurant' else 'other' end,
      r->>'store', migrate.d(r,'receipt_date'), migrate.i(r,'tax_cents'), migrate.i(r,'tip_cents'),
      case when v is null then coalesce(migrate.i(r,'total_cents'), (select coalesce(sum(migrate.i(i,'price_cents')), 0)
        from migrate.rows('receipt_items') i where i->>'receipt_id' = r->>'id')) end,
      v, r->>'receipt_text', r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('receipts', r->>'id', 'receipts', nid, r->>'code');
  end loop;
  insert into receipt_lines (owner_id, receipt_id, line_no, name, raw_text, quantity, price_cents, thing_id, created_at)
  select o, migrate.get('receipts', i->>'receipt_id'), row_number() over (partition by i->>'receipt_id' order by (i->>'id')::bigint),
         coalesce(i->>'name', i->>'raw_text', 'Item'), i->>'raw_text', migrate.n(i,'quantity'), migrate.i(i,'price_cents'),
         migrate.get('wardrobe_items', i->>'wardrobe_item_id'), coalesce(migrate.ts(i,'created_at'), now())
  from migrate.rows('receipt_items') i;
  for r in select * from migrate.rows('grocery_trips') loop
    v := migrate.get('transactions', r->>'transaction_id');
    insert into receipts (owner_id, kind, merchant, purchased_on, tax_cents, total_cents, transaction_id, raw_text, source, notes, created_at)
    -- a trip with no total and no payment (GT-00001) keeps the sum of its lines as its total
    values (o, 'grocery', r->>'store', migrate.d(r,'trip_date'), migrate.i(r,'tax_cents'),
      case when v is null then coalesce(migrate.i(r,'total_cents'), (select coalesce(sum(migrate.i(i,'price_cents')), 0)
        from migrate.rows('grocery_trip_items') i where i->>'trip_id' = r->>'id')) end,
      v, r->>'receipt_text', coalesce(r->>'source', 'manual'), r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('grocery_trips', r->>'id', 'receipts', nid, r->>'code');
  end loop;
  insert into receipt_lines (owner_id, receipt_id, line_no, name, raw_text, quantity, unit, price_cents, food_id, created_at)
  select o, migrate.get('grocery_trips', i->>'trip_id'), row_number() over (partition by i->>'trip_id' order by (i->>'id')::bigint),
         coalesce(i->>'name', i->>'raw_text', 'Item'), i->>'raw_text', migrate.n(i,'quantity'), i->>'unit', migrate.i(i,'price_cents'),
         migrate.get('food_items', i->>'food_item_id'), coalesce(migrate.ts(i,'created_at'), now())
  from migrate.rows('grocery_trip_items') i;

  -- ── People, gifts, documents ──
  for r in select * from migrate.rows('people') loop
    insert into people (owner_id, name, aliases, relationship, circle, phone, email, birthday, how_met, keep_in_touch_days, last_seen_on,
      place_id, notes, created_at)
    values (o, r->>'name', coalesce(migrate.arr(r,'aliases'), '{}'), r->>'relationship',
      case when r->>'category' = 'family' then 'family'
           when r->>'relationship' ilike '%girlfriend%' or r->>'relationship' ilike '%boyfriend%' and r->>'category' <> 'family' then 'partner'
           when r->>'category' = 'personal' then 'friend' when r->>'category' = 'professional' then 'work' else 'other' end,
      r->>'phone', r->>'email', migrate.d(r,'birthday'), r->>'how_met', migrate.i(r,'keep_in_touch_days'), migrate.d(r,'last_seen_on'),
      migrate.get('locations', r->>'location_id'), r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('people', r->>'id', 'people', nid, r->>'code');
    if nullif(trim(r->>'gift_ideas'), '') is not null then   -- old free-text gift ideas → one gift idea row
      insert into gifts (owner_id, direction, person_id, title, status, notes)
      values (o, 'give', nid, left(r->>'gift_ideas', 120), 'idea', case when length(r->>'gift_ideas') > 120 then r->>'gift_ideas' end);
    end if;
  end loop;
  for r in select * from migrate.rows('gifts') loop
    v := migrate.get('transactions', r->>'transaction_id');
    insert into gifts (owner_id, direction, person_id, title, occasion, occasion_on, store, url, price_cents, priority, status, transaction_id, notes, created_at)
    values (o, case r->>'direction' when 'want' then 'wishlist' when 'receive' then 'receive' else 'give' end,
      migrate.get('people', r->>'person_id'), r->>'title', r->>'occasion', migrate.d(r,'occasion_date'), r->>'store', r->>'url',
      case when v is null then migrate.i(r,'price_cents') end, migrate.i(r,'priority'),
      case when r->>'status' in ('idea', 'bought', 'given', 'received', 'dropped') then r->>'status' else 'idea' end, v, r->>'notes',
      coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('gifts', r->>'id', 'gifts', nid);
  end loop;
  for r in select * from migrate.rows('documents') loop
    insert into documents (owner_id, name, kind, issuer, number_last4, issued_on, expires_on, renew_reminder_days, area_id, file_path,
      mime_type, file_size, content, tags, notes, created_at)
    values (o, r->>'name', coalesce(r->>'kind', 'other'), r->>'issuer', r->>'number_last4', migrate.d(r,'issued_on'), migrate.d(r,'expires_on'),
      migrate.i(r,'renew_reminder_days'), migrate.get('areas', r->>'area_id'), null, r->>'mime_type', migrate.i(r,'file_size'),
      r->>'content', coalesce(migrate.arr(r,'tags'), '{}'),
      concat_ws(E'\n', r->>'notes', case when coalesce(r->>'file_path', r->>'file_url') is not null
        then 'Old file: ' || coalesce(r->>'file_path', r->>'file_url') || ' (not copied: the old bucket is empty)' end),
      coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('documents', r->>'id', 'documents', nid);
    if r->>'vehicle_id' is not null and migrate.get('vehicles', r->>'vehicle_id') is not null then
      insert into links (owner_id, from_type, from_id, to_type, to_id, relation, created_by)
      values (o, 'document', nid, 'thing', migrate.get('vehicles', r->>'vehicle_id'), 'about', 'user');
    end if;
  end loop;

  -- ── School history: education → enrollments (DECISION: old status past → attended) ──
  for r in select * from migrate.rows('education') loop
    insert into enrollments (owner_id, school, status, starts_on, ends_on, credits_earned, project_id, notes, created_at)
    values (o, r->>'institution',
      case r->>'status' when 'past' then 'attended' when 'current' then 'enrolled' when 'planned' then 'planned'
        when 'graduated' then 'graduated' when 'transferred' then 'transferred' else 'attended' end,
      migrate.d(r,'start_date'), migrate.d(r,'end_date'), migrate.n(r,'credits_earned'),
      case when r->>'status' = 'planned' then (select p.id from projects p where p.owner_id = o
        and p.title ilike '%' || split_part(r->>'institution', ' ', 1) || '%' order by p.id limit 1) end,
      r->>'notes', coalesce(migrate.ts(r,'created_at'), now()))
    returning id into nid;
    perform migrate.put('education', r->>'id', 'enrollments', nid, r->>'code');
  end loop;

  -- ── Crosswalk: every old row with a numeric id, with its old code ──
  insert into private.legacy_ids (old_table, old_id, old_code, new_table, new_id)
  select old_table, old_key::bigint, old_code, new_table, new_id from migrate.map
  where old_key ~ '^\d+$' and old_table not like '%.%' and old_table not in ('devices')
  on conflict (old_table, old_id) do update set old_code = excluded.old_code, new_table = excluded.new_table, new_id = excluded.new_id;

end $$;

-- p_dry_run (default): do everything, report, then undo it all. false: the real run.
create or replace function migrate.run(p_owner uuid, p_dry_run boolean default true)
returns table (step text, old_rows bigint, new_rows bigint)
language plpgsql set search_path = public, extensions as $$
declare rep jsonb;
begin
  if not exists (select 1 from auth.users where id = p_owner) then raise exception 'No such user %', p_owner; end if;
  if exists (select 1 from public.tasks where owner_id = p_owner) or exists (select 1 from public.transactions where owner_id = p_owner)
     or exists (select 1 from public.things where owner_id = p_owner) then
    raise exception 'This account already has tasks, transactions or assets: migrate into an empty account';
  end if;
  if not exists (select 1 from migrate.src) then raise exception 'migrate.src is empty: load the batches first'; end if;
  if exists (select 1 from migrate.check() c where not c.ok) then
    raise exception 'Loaded rows do not match the old database: see select * from migrate.check()';
  end if;
  begin
    perform migrate.work(p_owner);
    select jsonb_agg(jsonb_build_object('step', m.step, 'old_rows', m.old_rows, 'new_rows', m.new_rows)) into rep from migrate.report(p_owner) m;
    if p_dry_run then raise exception 'migrate: dry run'; end if;
  exception when raise_exception then
    if sqlerrm <> 'migrate: dry run' then raise; end if;   -- dry run: everything above is undone, the report is kept
  end;
  return query select e ->> 'step', (e ->> 'old_rows')::bigint, (e ->> 'new_rows')::bigint from jsonb_array_elements(rep) e;
end $$;


-- Old rows vs new rows for each destination (the new side counts only this owner's rows).
create or replace function migrate.report(o uuid) returns table (step text, old_rows bigint, new_rows bigint)
language sql stable set search_path = public as $$
  with s as (select old_table, count(*) n from migrate.src where not migrate.skipped(old_table, data ->> 'id') group by 1)
  select * from (values
    ('places ← locations', (select n from s where old_table = 'locations'), (select count(*) from places where owner_id = o)),
    ('zones', (select n from s where old_table = 'zones'), (select count(*) from zones where owner_id = o)),
    ('life_areas ← areas (+ Unsorted)', (select n from s where old_table = 'areas'), (select count(*) from life_areas where owner_id = o)),
    ('activities (one General per area)', null::bigint, (select count(*) from activities where owner_id = o)),
    ('calendars ← plan_categories', (select n from s where old_table = 'plan_categories'), (select count(*) from calendars where owner_id = o)),
    ('bank_connections ← plaid_items', (select n from s where old_table = 'plaid_items'), (select count(*) from bank_connections where owner_id = o)),
    ('accounts', (select n from s where old_table = 'accounts'), (select count(*) from accounts where owner_id = o)),
    ('balance_snapshots', (select n from s where old_table = 'balance_snapshots'), (select count(*) from balance_snapshots where owner_id = o)),
    ('categories ← transaction_categories (+ parent groups)', (select n from s where old_table = 'transaction_categories'), (select count(*) from categories where owner_id = o)),
    ('category_rules', (select n from s where old_table = 'category_rules'), (select count(*) from category_rules where owner_id = o)),
    ('provider_category_map ← plaid_category_map', (select n from s where old_table = 'plaid_category_map'), (select count(*) from provider_category_map where owner_id = o)),
    ('transactions', (select n from s where old_table = 'transactions'), (select count(*) from transactions where owner_id = o)),
    ('budget_periods', (select n from s where old_table = 'budget_periods'), (select count(*) from budget_periods where owner_id = o)),
    ('budget_lines ← budget_allocations', (select n from s where old_table = 'budget_allocations'), (select count(*) from budget_lines where owner_id = o)),
    ('recurring ← bills + subscriptions + income', (select sum(n) from s where old_table in ('recurring_bills', 'subscriptions', 'income_sources'))::bigint, (select count(*) from recurring where owner_id = o)),
    ('goals ← financial_goals', (select n from s where old_table = 'financial_goals'), (select count(*) from goals where owner_id = o)),
    ('credit_reports ← credit_snapshots', (select n from s where old_table = 'credit_snapshots'), (select count(*) from credit_reports where owner_id = o)),
    ('receipts ← receipts + grocery_trips', (select sum(n) from s where old_table in ('receipts', 'grocery_trips'))::bigint, (select count(*) from receipts where owner_id = o)),
    ('receipt_lines ← receipt_items + grocery_trip_items', (select sum(n) from s where old_table in ('receipt_items', 'grocery_trip_items'))::bigint, (select count(*) from receipt_lines where owner_id = o)),
    ('things ← assets + wardrobe_items', (select sum(n) from s where old_table in ('assets', 'wardrobe_items'))::bigint, (select count(*) from things where owner_id = o)),
    ('asset_types (incl. 67 clothing types)', (select n from s where old_table = 'clothing_types'), (select count(*) from asset_types where owner_id = o)),
    ('vehicles', (select n from s where old_table = 'vehicles'), (select count(*) from vehicles where owner_id = o)),
    ('vehicle_logs ← services + maintenance (+ odometer)', (select sum(n) from s where old_table in ('vehicle_services', 'vehicle_maintenance'))::bigint, (select count(*) from vehicle_logs where owner_id = o)),
    ('garments ← wardrobe_items', (select n from s where old_table = 'wardrobe_items'), (select count(*) from garments where owner_id = o)),
    ('projects', (select n from s where old_table = 'projects'), (select count(*) from projects where owner_id = o)),
    ('tasks ← todos', (select n from s where old_table = 'todos'), (select count(*) from tasks where owner_id = o)),
    ('task_dependencies', (select n from s where old_table = 'todo_dependencies'), (select count(*) from task_dependencies where owner_id = o)),
    ('links ← todo_projects (+ document → car)', (select n from s where old_table = 'todo_projects'), (select count(*) from links where owner_id = o)),
    ('next_steps', (select n from s where old_table = 'next_steps'), (select count(*) from next_steps where owner_id = o)),
    ('ideas', (select n from s where old_table = 'ideas'), (select count(*) from ideas where owner_id = o)),
    ('location_points', (select n from s where old_table = 'location_points'), (select count(*) from location_points where owner_id = o)),
    ('visits', (select n from s where old_table = 'visits'), (select count(*) from visits where owner_id = o)),
    ('daily_metrics ← daily_activity', (select n from s where old_table = 'daily_activity'), (select count(*) from daily_metrics where owner_id = o)),
    ('sleep_nights', (select n from s where old_table = 'sleep_nights'), (select count(*) from sleep_nights where owner_id = o)),
    ('workouts', (select n from s where old_table = 'workouts'), (select count(*) from workouts where owner_id = o)),
    ('exercises', (select n from s where old_table = 'exercises'), (select count(*) from exercises where owner_id = o)),
    ('workout_sets', (select n from s where old_table = 'workout_sets'), (select count(*) from workout_sets where owner_id = o)),
    ('body_measurements', (select n from s where old_table = 'body_measurements'), (select count(*) from body_measurements where owner_id = o)),
    ('checkins ← daily_checkins', (select n from s where old_table = 'daily_checkins'), (select count(*) from checkins where owner_id = o)),
    ('foods ← food_items', (select n from s where old_table = 'food_items'), (select count(*) from foods where owner_id = o)),
    ('food_units', (select n from s where old_table = 'food_unit_conversions'), (select count(*) from food_units where owner_id = o)),
    ('pantry_items', (select n from s where old_table = 'pantry_items'), (select count(*) from pantry_items where owner_id = o)),
    ('recipes', (select n from s where old_table = 'recipes'), (select count(*) from recipes where owner_id = o)),
    ('recipe_ingredients', (select n from s where old_table = 'recipe_ingredients'), (select count(*) from recipe_ingredients where owner_id = o)),
    ('meal_plans', (select n from s where old_table = 'meal_plans'), (select count(*) from meal_plans where owner_id = o)),
    ('meal_plan_items', (select n from s where old_table = 'meal_plan_items'), (select count(*) from meal_plan_items where owner_id = o)),
    ('meals ← meal_log (+ meal_items as JSON)', (select n from s where old_table = 'meal_log'), (select count(*) from meals where owner_id = o)),
    ('shopping_list_items ← grocery_list_items', (select n from s where old_table = 'grocery_list_items'), (select count(*) from shopping_list_items where owner_id = o)),
    ('people', (select n from s where old_table = 'people'), (select count(*) from people where owner_id = o)),
    ('gifts (+ people.gift_ideas)', (select n from s where old_table = 'gifts'), (select count(*) from gifts where owner_id = o)),
    ('documents', (select n from s where old_table = 'documents'), (select count(*) from documents where owner_id = o)),
    ('enrollments ← education', (select n from s where old_table = 'education'), (select count(*) from enrollments where owner_id = o)),
    ('LEFT OUT on purpose (see migrate.skip)', (select count(*) from migrate.skip), null::bigint),
    ('MONEY: sum of transaction cents', (select sum((data->>'amount_cents')::bigint) from migrate.src where old_table = 'transactions' and not migrate.skipped('transactions', data->>'id'))::bigint,
      (select sum(amount_cents) from transactions where owner_id = o)::bigint),
    ('MONEY: latest balance cents, all accounts', (select sum((data->>'current_balance_cents')::bigint) from migrate.src where old_table = 'accounts' and not migrate.skipped('accounts', data->>'id'))::bigint,
      (select sum(balance_cents) from public.v_accounts where owner_id = o)::bigint)
  ) t(step, old_rows, new_rows)
$$;

revoke all on all functions in schema migrate from public, anon, authenticated;
