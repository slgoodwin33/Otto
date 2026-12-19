-- Backup before bringing the new Otto's features onto Personal Database (Samuel, Dec 19:
-- "Before you change that database, back it up").
-- A full copy of every public table into schema backup_20261219, plus row counts. Nothing in public is
-- changed. The API can't reach this schema (it is not exposed, and anon/authenticated get no rights).
-- Left out on purpose: app_secrets, and plaid_items.access_token. These are secrets this work never
-- touches, and a second copy would only widen where they live.
create schema if not exists backup_20261219;
revoke all on schema backup_20261219 from public, anon, authenticated;

create table backup_20261219._counts (table_name text primary key, row_count bigint not null, copied_at timestamptz not null default now());

do $$
declare
  t record;
  n bigint;
begin
  for t in
    select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> 'app_secrets'
    order by 1
  loop
    if t.relname = 'plaid_items' then
      -- copy every column except access_token (listed by name, so nothing is dropped anywhere)
      execute format('create table backup_20261219.%I as select %s from public.%I', t.relname,
        (select string_agg(quote_ident(attname), ', ' order by attnum) from pg_attribute
          where attrelid = format('public.%I', t.relname)::regclass and attnum > 0 and not attisdropped and attname <> 'access_token'),
        t.relname);
    else
      execute format('create table backup_20261219.%I as table public.%I', t.relname, t.relname);
    end if;
    execute format('select count(*) from backup_20261219.%I', t.relname) into n;
    insert into backup_20261219._counts (table_name, row_count) values (t.relname, n);
  end loop;
end $$;

revoke all on all tables in schema backup_20261219 from public, anon, authenticated;
comment on schema backup_20261219 is 'Copy of public before the new-Otto changes (2026-12-19). Read-only; restore by hand if needed.';
