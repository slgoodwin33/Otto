-- TD-00095: the database assigns every record code (PE-00014, AS-00041, ID-00020, TD-00184 ...), so an insert never
-- needs to send one, and the counters can't fall behind again.
--
-- Why counters drifted: most tables already had a sequence default, but several writers work out codes themselves
-- as max(code)+1 (chat_apply, chat_apply_place, record_grocery_trip, health_ingest, resolve_region, and the edge
-- functions' nextCode()). Those inserts skip the sequence, so it falls behind and the next default insert collides
-- (ideas: sequence at 15, highest code ID-00019).
--
-- The fix, for every table with a prefix code:
--   1. a sequence default on the 7 tables that had none (accounts AC, balance_snapshots BS, card_rewards CR,
--      daily_activity DA, locations LOC, people PE, transaction_categories TC);
--   2. every sequence moved up to the highest code already in its table;
--   3. trigger aa_assign_code (BEFORE INSERT / UPDATE OF code, named "aa_" so it runs before the other BEFORE
--      triggers): a missing or blank code gets the next one; an explicitly written code in the table's own
--      format pushes the sequence up to it. The max+1 writers keep working unchanged and can no longer cause drift.
-- Prefixes stay as they are, TD- included (CLAUDE.md: don't rename the TD- prefix; T- was discussed Nov 17, not adopted).
-- Left alone on purpose: clothing_types (codes are slugs like 'tshirt'), courses (course numbers, no record code),
-- housing_search (deprecated, writes blocked). recipes and receipts both use RC-: separate tables, so no clash;
-- not renamed (existing references).

create or replace function public.assign_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  pfx text := tg_argv[0];        -- e.g. 'PE'
  seq regclass := tg_argv[1]::regclass;
  n bigint; lv bigint; called boolean; taken boolean;
begin
  if new.code is null or btrim(new.code) = '' then
    loop   -- next free code (the loop only repeats if someone wrote codes ahead of the sequence by hand)
      new.code := pfx || '-' || lpad(nextval(seq)::text, 5, '0');
      execute format('select exists (select 1 from %I.%I where code = $1)', tg_table_schema, tg_table_name)
        into taken using new.code;
      exit when not taken;
    end loop;
  elsif new.code ~ ('^' || pfx || '-[0-9]+$') then
    n := substring(new.code from '([0-9]+)$')::bigint;
    execute format('select last_value, is_called from %s', seq) into lv, called;
    if n > lv or (n = lv and not called) then perform setval(seq, n, true); end if;
  end if;
  return new;
end $$;
revoke execute on function public.assign_code() from public, anon, authenticated;
comment on function public.assign_code() is
  'TD-00095. Trigger: fills a missing code from the table sequence (args: prefix, sequence) and keeps the sequence at or above any code written explicitly.';

-- 1. sequences + defaults where missing
do $$
declare r record;
begin
  for r in select * from (values
      ('accounts', 'AC'), ('balance_snapshots', 'BS'), ('card_rewards', 'CR'), ('daily_activity', 'DA'),
      ('locations', 'LOC'), ('people', 'PE'), ('transaction_categories', 'TC')) v(t, p)
  loop
    execute format('create sequence if not exists public.%I owned by public.%I.code', r.t || '_code_seq', r.t);
    execute format($f$alter table public.%I alter column code set default (%L || lpad(nextval(%L::regclass)::text, 5, '0'))$f$,
      r.t, r.p || '-', 'public.' || r.t || '_code_seq');
    execute format('grant usage, select on sequence public.%I to authenticated, service_role', r.t || '_code_seq');
  end loop;
end $$;

-- 2 + 3. sync every prefix-code sequence to its table, attach the trigger
do $$
declare r record; mx bigint;
begin
  for r in
    select c.table_name as t,
           substring(c.column_default from $x$\('([A-Z]+)-'::text$x$) as p,
           substring(c.column_default from $x$nextval\('([^']+)'$x$)   as s
    from information_schema.columns c
    join information_schema.tables tb using (table_schema, table_name)
    where c.table_schema = 'public' and c.column_name = 'code' and tb.table_type = 'BASE TABLE'
      and c.column_default ~ 'nextval'
  loop
    if r.p is null then raise exception 'no prefix parsed for %', r.t; end if;
    execute format($q$select max(substring(code from '([0-9]+)$')::bigint) from public.%I where code ~ %L$q$,
      r.t, '^' || r.p || '-[0-9]+$') into mx;
    if mx is not null then
      execute format('select setval(%L::regclass, greatest(%s, (select last_value from public.%I)), true)', 'public.' || r.s, mx, r.s);
    end if;
    execute format('drop trigger if exists aa_assign_code on public.%I', r.t);
    execute format('create trigger aa_assign_code before insert or update of code on public.%I for each row execute function public.assign_code(%L, %L)',
      r.t, r.p, 'public.' || r.s);
  end loop;
end $$;
