-- Backup before TD-00095 (database-assigned codes), TD-00102 (security housekeeping), TD-00097 (AI read views).
-- None of those change table data. What they change is schema: column defaults, sequence positions, triggers,
-- function privileges. This snapshot records how all of that looked beforehand, so any of it can be put back by
-- hand. Plus a copy of the three task rows that get marked done. Schema is not exposed to the API.
create schema if not exists backup_20261220;
revoke all on schema backup_20261220 from public, anon, authenticated;

-- every public "code" column: its default, and where its sequence stood
create table backup_20261220.code_columns as
select c.table_name, c.column_default, c.is_nullable,
       substring(c.column_default from $x$nextval\('([^']+)'$x$) as sequence_name,
       null::bigint as seq_last_value, null::boolean as seq_is_called
from information_schema.columns c
join information_schema.tables t using (table_schema, table_name)
where c.table_schema = 'public' and c.column_name = 'code' and t.table_type = 'BASE TABLE';

do $$
declare r record; lv bigint; ic boolean;
begin
  for r in select table_name, sequence_name from backup_20261220.code_columns where sequence_name is not null loop
    execute format('select last_value, is_called from public.%I', r.sequence_name) into lv, ic;
    update backup_20261220.code_columns set seq_last_value = lv, seq_is_called = ic where table_name = r.table_name;
  end loop;
end $$;

-- definitions, settings and EXECUTE grants of the functions TD-00102 touches
create table backup_20261220.functions as
select p.oid::regprocedure::text as signature, p.prosecdef as security_definer, p.proconfig, p.proacl::text as acl,
       pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in
  ('bridge_vehicle_ref', 'bridge_vehicles', 'bridge_wardrobe_items', 'bridge_wardrobe_ref',
   'ensure_budget_period', 'eval_formula', 'run_automation_now');

-- the task rows this work marks done
create table backup_20261220.todos as
select * from public.todos where code in ('TD-00095', 'TD-00097', 'TD-00102');

revoke all on all tables in schema backup_20261220 from public, anon, authenticated;
comment on schema backup_20261220 is 'Schema snapshot before DB codes / security housekeeping / AI views (2026-12-20). Read-only.';
