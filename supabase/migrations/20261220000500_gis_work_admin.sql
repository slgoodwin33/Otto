-- New Otto on Personal Database, UI spec of Dec 19 (Samuel): map sets, activity library, change history,
-- asset-type fields for imports, and automations.
-- Additive only: new tables, new nullable columns, new functions and triggers, one pg_cron job.
-- Nothing existing is renamed, dropped or emptied. Policies copy the owner check from gifts_owner_all,
-- so no email is written here. Registry rows use area 'otto' (a key in public.areas).

-- pg_temp helper: owner-only RLS policy for a table, copied from gifts_owner_all.
create function pg_temp.owner_policy(t text) returns void language plpgsql as $$
declare q text;
begin
  select qual into q from pg_policies where schemaname = 'public' and tablename = 'gifts' and policyname = 'gifts_owner_all';
  if q is null then raise exception 'owner policy to copy was not found'; end if;
  execute format('alter table public.%I enable row level security', t);
  execute format('create policy %I on public.%I for all using (%s) with check (%s)', t || '_owner_all', t, q, q);
end $$;

-- Codes like the other tables (MS-00001, AV-00001, AU-00001, IB-00001).
create function pg_temp.code_default(t text, prefix text) returns void language plpgsql as $$
begin
  execute format('create sequence public.%I', t || '_code_seq');
  execute format('alter table public.%I alter column code set default (%L || lpad(nextval(%L)::text, 5, ''0''))',
                 t, prefix || '-', 'public.' || t || '_code_seq');
  execute format('grant usage on sequence public.%I to authenticated', t || '_code_seq');
end $$;

-- ───────────── 1. Map sets: layers, saved views, work layers, workspaces ─────────────
-- One table for everything the left panels save (borrowed from ArcGIS web maps and QGIS layer files:
-- a layer is a source + a filter + a style; a view or workspace is a list of layers + a camera).
create table public.map_sets (
  id bigint generated always as identity primary key,
  code text unique,
  kind text not null check (kind in ('layer', 'view', 'work_layer', 'workspace')),
  name text not null,
  definition jsonb not null default '{}'::jsonb,   -- layer: {source, where[], style{color,symbol}, group}; view/workspace: {layers[], camera}
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.map_sets is 'Saved map setup from the new Otto left panels: layers (source + condition filter + style), saved views, work layers and workspaces.';
create index map_sets_kind_idx on public.map_sets (kind, sort);
select pg_temp.code_default('map_sets', 'MS');
select pg_temp.owner_policy('map_sets');
grant select, insert, update, delete on public.map_sets to authenticated;

-- ───────────── 2. Activity library ─────────────
-- Activities down, asset classes across (Samuel): tick an activity for an asset class; the default schedule lives on the tick.
-- Borrowed from CMMS job plans / PM schedules (Maximo, OpenGov Asset Management): an activity is the kind of work,
-- the class link says which assets it applies to and how often.
create table public.activities (
  id bigint generated always as identity primary key,
  code text unique,
  name text not null unique,
  description text,
  default_every_months integer check (default_every_months > 0),
  default_every_miles integer check (default_every_miles > 0),
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.activities is 'Activity library (kinds of work: oil change, repair, flushing). Linked to asset classes in activity_asset_classes.';
select pg_temp.code_default('activities', 'AV');
select pg_temp.owner_policy('activities');
grant select, insert, update, delete on public.activities to authenticated;

create table public.activity_asset_classes (
  activity_id bigint not null references public.activities (id) on delete cascade,
  asset_class_id bigint not null references public.asset_classes (id) on delete cascade,
  every_months integer check (every_months > 0),     -- default schedule for this class (falls back to the activity's)
  every_miles integer check (every_miles > 0),
  created_at timestamptz not null default now(),
  primary key (activity_id, asset_class_id)
);
comment on table public.activity_asset_classes is 'Which activities apply to which asset classes, with the default schedule (the matrix in Admin › Activities).';
create index activity_asset_classes_class_idx on public.activity_asset_classes (asset_class_id);
select pg_temp.owner_policy('activity_asset_classes');
grant select, insert, update, delete on public.activity_asset_classes to authenticated;

alter table public.todos add column activity_id bigint references public.activities (id) on delete set null;
create index todos_activity_idx on public.todos (activity_id);

-- ───────────── 3. Asset-type fields and import batches ─────────────
-- New asset types come in by import only (Samuel): the CSV/GeoJSON columns he doesn't map to name/value/location
-- become the type's own fields (field_defs) and each asset keeps its values in attributes.
-- Borrowed from Snipe-IT custom fieldsets and NetBox custom fields: definitions on the type, values as JSON on the row.
alter table public.asset_types add column field_defs jsonb not null default '[]'::jsonb;   -- [{key,label,type}]
alter table public.assets add column attributes jsonb not null default '{}'::jsonb;
comment on column public.asset_types.field_defs is 'Fields this asset type adds (from an import): [{key, label, type: text|number|date|bool}].';
comment on column public.assets.attributes is 'Values of the asset type''s own fields (asset_types.field_defs), keyed by field key.';

create table public.import_batches (
  id bigint generated always as identity primary key,
  code text unique,
  kind text not null default 'assets' check (kind in ('assets')),
  file_name text,
  asset_type_id bigint references public.asset_types (id) on delete set null,
  mapping jsonb not null default '{}'::jsonb,       -- {name, value, lat, lng, fields[]}
  row_count integer not null default 0,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
comment on table public.import_batches is 'One row per import in Admin › Import; the assets it made point back here (assets.import_batch_id).';
select pg_temp.code_default('import_batches', 'IB');
select pg_temp.owner_policy('import_batches');
grant select, insert, update on public.import_batches to authenticated;
alter table public.assets add column import_batch_id bigint references public.import_batches (id) on delete set null;
create index assets_import_batch_idx on public.assets (import_batch_id);

-- ───────────── 4. Change history ─────────────
-- What changed on a record, field by field, for the record panel's History tab.
-- Inserts and updates are recorded (removals are not tracked here).
create table public.change_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id bigint not null,
  action text not null check (action in ('insert', 'update')),
  changes jsonb not null default '{}'::jsonb,       -- update: {field: [old, new]}; insert: {}
  changed_at timestamptz not null default now()
);
comment on table public.change_log is 'Field-level history of records (written by trigger log_change); read by the new Otto History tab.';
create index change_log_row_idx on public.change_log (table_name, row_id, changed_at desc);
select pg_temp.owner_policy('change_log');
grant select on public.change_log to authenticated;

create function public.log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare diff jsonb := '{}'::jsonb; k text; o jsonb; n jsonb;
begin
  if TG_OP = 'UPDATE' then
    o := to_jsonb(OLD); n := to_jsonb(NEW);
    for k in select jsonb_object_keys(n) loop
      if k not in ('search', 'updated_at') and (o -> k) is distinct from (n -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_array(o -> k, n -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then return NEW; end if;
  end if;
  insert into public.change_log (table_name, row_id, action, changes)
  values (TG_TABLE_NAME, NEW.id, lower(TG_OP), diff);
  return NEW;
end $$;
revoke all on function public.log_change() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['assets', 'todos', 'projects', 'documents', 'people', 'locations', 'vehicle_services',
                           'recurring_bills', 'subscriptions', 'apartment_listings', 'trips']
  loop
    execute format('create trigger %I after insert or update on public.%I for each row execute function public.log_change()',
                   t || '_log_change', t);
  end loop;
end $$;

-- ───────────── 5. Automations ─────────────
-- Modelled on OpenGov Asset Management automations: a trigger, conditions, actions; on/off; last and next run;
-- a run history that links every record it made.
--   kind 'schedule':   every N months (miles later) per asset that matches → make a task (activity, title).
--   kind 'field_calc': when an asset is saved → set one attribute from a formula over its other attributes
--                      (numbers, + - * / ^ ( ), sqrt abs round power, attribute keys).
create table public.automations (
  id bigint generated always as identity primary key,
  code text unique,
  name text not null,
  kind text not null check (kind in ('schedule', 'field_calc')),
  enabled boolean not null default true,
  asset_class_id bigint references public.asset_classes (id) on delete set null,
  asset_type_id bigint references public.asset_types (id) on delete set null,
  conditions jsonb not null default '[]'::jsonb,    -- [{field, op, value}] on the asset (v_asset_inventory columns or attributes)
  trigger jsonb not null default '{}'::jsonb,       -- schedule: {every_months, every_miles}; field_calc: {on: 'save'}
  action jsonb not null default '{}'::jsonb,        -- schedule: {make: 'task', title, activity_id, due_in_days}; field_calc: {set: key, formula}
  last_run_at timestamptz,
  next_run_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);
comment on table public.automations is 'Automations (Admin › Automations): scheduled tasks per matching asset, and field calculations on assets.';
select pg_temp.code_default('automations', 'AU');
select pg_temp.owner_policy('automations');
grant select, insert, update, delete on public.automations to authenticated;

create table public.automation_runs (
  id bigint generated always as identity primary key,
  automation_id bigint not null references public.automations (id) on delete cascade,
  ran_at timestamptz not null default now(),
  status text not null default 'ok' check (status in ('ok', 'skipped', 'error')),
  made_table text,
  made_id bigint,
  asset_id bigint references public.assets (id) on delete set null,
  note text
);
comment on table public.automation_runs is 'Each automation run and the record it made (made_table + made_id).';
create index automation_runs_auto_idx on public.automation_runs (automation_id, ran_at desc);
select pg_temp.owner_policy('automation_runs');
grant select on public.automation_runs to authenticated;

alter table public.todos add column automation_id bigint references public.automations (id) on delete set null;
create index todos_automation_idx on public.todos (automation_id);

-- Does an asset match an automation's conditions? Conditions read v_asset_inventory columns or attributes.
create function public.automation_matches(a public.automations, asset_id bigint) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; c jsonb; v text; want text; op text;
begin
  select to_jsonb(i) || coalesce(s.attributes, '{}'::jsonb) into r
  from public.v_asset_inventory i join public.assets s on s.id = i.id where i.id = asset_id;
  if r is null then return false; end if;
  if a.asset_type_id is not null and (r ->> 'asset_type_id')::bigint is distinct from a.asset_type_id then return false; end if;
  if a.asset_class_id is not null and not exists (
       select 1 from public.asset_types t join public.asset_groups g on g.id = t.group_id
       where t.id = (r ->> 'asset_type_id')::bigint and g.class_id = a.asset_class_id) then return false; end if;
  if (r ->> 'status') is distinct from 'owned' then return false; end if;
  for c in select * from jsonb_array_elements(a.conditions) loop
    v := r ->> (c ->> 'field'); want := c ->> 'value'; op := coalesce(c ->> 'op', 'eq');
    if op = 'eq' and lower(coalesce(v, '')) <> lower(coalesce(want, '')) then return false; end if;
    if op = 'neq' and lower(coalesce(v, '')) = lower(coalesce(want, '')) then return false; end if;
    if op = 'contains' and position(lower(coalesce(want, '')) in lower(coalesce(v, ''))) = 0 then return false; end if;
    if op = 'empty' and coalesce(v, '') <> '' then return false; end if;
    if op = 'filled' and coalesce(v, '') = '' then return false; end if;
    if op in ('gt', 'lt') then
      if v !~ '^-?[0-9.]+$' or want !~ '^-?[0-9.]+$' then return false; end if;
      if op = 'gt' and not (v::numeric > want::numeric) then return false; end if;
      if op = 'lt' and not (v::numeric < want::numeric) then return false; end if;
    end if;
  end loop;
  return true;
end $$;
revoke all on function public.automation_matches(public.automations, bigint) from public, anon, authenticated;

-- Scheduled automations: for every matching asset with no open task from this automation, when the last
-- task it made (or the asset, the first time) is older than the schedule, make the task. Daily via pg_cron.
create function public.run_automations(only_id bigint default null) returns integer
language plpgsql security definer set search_path = public as $$
declare a public.automations; s record; last_done timestamptz; made bigint; n integer := 0; months integer;
begin
  for a in select * from public.automations where enabled and kind = 'schedule' and (only_id is null or id = only_id) loop
    months := nullif(a.trigger ->> 'every_months', '')::integer;
    if months is null then
      insert into public.automation_runs (automation_id, status, note) values (a.id, 'skipped', 'No schedule in months yet (mileage comes later).');
      continue;
    end if;
    for s in select id, item from public.assets loop
      continue when not public.automation_matches(a, s.id);
      continue when exists (select 1 from public.todos t where t.automation_id = a.id and t.asset_id = s.id and t.status = 'open');
      select max(coalesce(t.completed_at, t.created_at)) into last_done from public.todos t where t.automation_id = a.id and t.asset_id = s.id;
      continue when last_done is not null and last_done + make_interval(months => months) > now() + interval '14 days';
      insert into public.todos (title, status, asset_id, activity_id, automation_id, due_date, notes)
      values (coalesce(nullif(a.action ->> 'title', ''), a.name) || ' · ' || s.item, 'open', s.id,
              nullif(a.action ->> 'activity_id', '')::bigint, a.id,
              coalesce((last_done + make_interval(months => months))::date, current_date + coalesce(nullif(a.action ->> 'due_in_days', '')::integer, 7)),
              'Made by automation ' || a.code || '.')
      returning id into made;
      insert into public.automation_runs (automation_id, made_table, made_id, asset_id, note)
      values (a.id, 'todos', made, s.id, 'Task made for ' || s.item);
      n := n + 1;
    end loop;
    update public.automations set last_run_at = now(), next_run_at = (current_date + 1)::timestamptz + interval '11 hours' where id = a.id;
  end loop;
  return n;
end $$;
revoke all on function public.run_automations(bigint) from public, anon, authenticated;

-- "Run now" from the app: only the owner may call it (the same check as the policies, read from gifts_owner_all).
create function public.run_automation_now(p_id bigint) returns integer
language plpgsql security definer set search_path = public as $$
declare q text; ok boolean;
begin
  select qual into q from pg_policies where schemaname = 'public' and tablename = 'gifts' and policyname = 'gifts_owner_all';
  execute 'select ' || q into ok;
  if not coalesce(ok, false) then raise exception 'not allowed'; end if;
  return public.run_automations(p_id);
end $$;
revoke all on function public.run_automation_now(bigint) from public, anon;
grant execute on function public.run_automation_now(bigint) to authenticated;

-- Field calculations: a formula over the asset's attributes, checked against a short list of allowed tokens
-- before Postgres evaluates it (numbers, operators, parentheses, sqrt/abs/round/power, attribute keys).
create function public.eval_formula(formula text, vals jsonb) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare expr text := lower(formula); k text; out numeric; tok text;
begin
  if expr is null or length(expr) > 300 then return null; end if;
  -- swap attribute keys (longest first) for their numeric values
  for k in select key from jsonb_each_text(vals)
           where value ~ '^-?[0-9]+(\.[0-9]+)?$' and lower(key) ~ '^[a-z_][a-z0-9_]*$' order by length(key) desc loop
    expr := regexp_replace(expr, '\m' || lower(k) || '\M', '(' || (vals ->> k) || ')', 'g');
  end loop;
  -- what's left may only be numbers, operators, parentheses, spaces and the allowed functions
  for tok in select (regexp_matches(expr, '[a-z_][a-z0-9_]*', 'g'))[1] loop
    if tok not in ('sqrt', 'abs', 'round', 'power') then return null; end if;
  end loop;
  if expr !~ '^[0-9a-z_.+\-*/^(), ]+$' then return null; end if;
  execute 'select (' || expr || ')::numeric' into out;
  return out;
exception when others then return null;
end $$;
revoke all on function public.eval_formula(text, jsonb) from public, anon;
grant execute on function public.eval_formula(text, jsonb) to authenticated;

create function public.apply_field_calcs() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.automations; v numeric; key text;
begin
  for a in select * from public.automations where enabled and kind = 'field_calc' loop
    key := a.action ->> 'set';
    continue when key is null or key = '';
    if a.asset_type_id is not null and NEW.asset_type_id is distinct from a.asset_type_id then continue; end if;
    if a.asset_class_id is not null and not exists (
         select 1 from public.asset_types t join public.asset_groups g on g.id = t.group_id
         where t.id = NEW.asset_type_id and g.class_id = a.asset_class_id) then continue; end if;
    v := public.eval_formula(a.action ->> 'formula', coalesce(NEW.attributes, '{}'::jsonb));
    if v is not null and (NEW.attributes ->> key) is distinct from round(v, 4)::text then
      NEW.attributes := coalesce(NEW.attributes, '{}'::jsonb) || jsonb_build_object(key, round(v, 4));
      insert into public.automation_runs (automation_id, made_table, made_id, asset_id, note)
      values (a.id, 'assets', NEW.id, case when TG_OP = 'UPDATE' then NEW.id end, key || ' = ' || round(v, 4));
      update public.automations set last_run_at = now() where id = a.id;
    end if;
  end loop;
  return NEW;
end $$;
revoke all on function public.apply_field_calcs() from public, anon, authenticated;
create trigger assets_field_calcs before insert or update of attributes, asset_type_id on public.assets
  for each row execute function public.apply_field_calcs();

-- Daily at 11:07 UTC (about 6 AM Boston), after the 7 AM-ish bank sync window is clear of the hour mark.
select cron.schedule('otto-run-automations', '7 11 * * *', 'select public.run_automations()');

-- ───────────── registry ─────────────
insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('map_sets', 'otto', 'New Otto map setup: layers, saved views, work layers, workspaces', 'canonical', 'Added 2026-12-20 (UI spec Dec 19).'),
  ('activities', 'otto', 'Activity library (kinds of work)', 'canonical', 'Added 2026-12-20. todos.activity_id points here.'),
  ('activity_asset_classes', 'otto', 'Activities ticked per asset class, with default schedule', 'canonical', 'Added 2026-12-20.'),
  ('import_batches', 'otto', 'Asset imports from Admin › Import; assets.import_batch_id points here', 'canonical', 'Added 2026-12-20.'),
  ('change_log', 'otto', 'Field-level history of records (trigger log_change)', 'canonical', 'Added 2026-12-20.'),
  ('automations', 'otto', 'Automations: scheduled tasks and field calculations', 'canonical', 'Added 2026-12-20. Runs daily via pg_cron otto-run-automations.'),
  ('automation_runs', 'otto', 'Automation run history and what each run made', 'canonical', 'Added 2026-12-20.')
on conflict (table_name) do nothing;
