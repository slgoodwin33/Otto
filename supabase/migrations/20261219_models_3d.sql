-- 3D models on assets (Samuel, Dec 19): he imports a model file himself (e.g. the Jetta .glb) and
-- attaches it to an asset or his car; the app opens it in a 3D viewer from that record.
-- Additive only: one new table, one new private bucket, their policies, one data_registry row.
-- Policies copy the owner check from gifts_owner_all / documents_owner_* so no email is written here.
-- Run AFTER 20261219_backup_before_new_otto.sql.

create table public.models (
  id bigint generated always as identity primary key,
  code text unique,
  asset_id bigint references public.assets (id) on delete set null,
  vehicle_id bigint references public.vehicles (id) on delete set null,
  name text not null,
  file_path text not null unique,          -- object path in the private `models` bucket
  file_bytes bigint,
  file_type text not null default 'glb' check (file_type in ('glb', 'gltf')),
  notes text,
  created_at timestamptz not null default now(),
  constraint models_one_owner check (num_nonnulls(asset_id, vehicle_id) <= 1)
);
comment on table public.models is '3D model files (glTF/GLB) attached to an asset or a vehicle. The file is in storage bucket models; imported by Samuel in the app.';
create index models_asset_idx on public.models (asset_id);
create index models_vehicle_idx on public.models (vehicle_id);

-- MD-00001 codes, like the other tables' codes
create sequence public.models_code_seq;
alter table public.models alter column code set default ('MD-' || lpad(nextval('public.models_code_seq')::text, 5, '0'));

alter table public.models enable row level security;
do $$
declare q text;
begin
  select qual into q from pg_policies where schemaname = 'public' and tablename = 'gifts' and policyname = 'gifts_owner_all';
  if q is null then raise exception 'owner policy to copy was not found'; end if;
  execute format('create policy models_owner_all on public.models for all using (%s) with check (%s)', q, q);
end $$;
grant select, insert, update, delete on public.models to authenticated;
grant usage on sequence public.models_code_seq to authenticated;

-- Private bucket, 50 MB per file
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('models', 'models', false, 52428800, array['model/gltf-binary', 'model/gltf+json', 'application/octet-stream'])
on conflict (id) do nothing;

do $$
declare p record; expr text;
begin
  for p in select policyname, cmd, qual, with_check from pg_policies
           where schemaname = 'storage' and tablename = 'objects' and policyname like 'documents_owner_%'
  loop
    expr := replace(coalesce(p.qual, p.with_check), '''documents''::text', '''models''::text');
    if expr = coalesce(p.qual, p.with_check) then raise exception 'could not adapt %', p.policyname; end if;
    if p.cmd = 'INSERT' then
      execute format('create policy %I on storage.objects for insert with check (%s)', replace(p.policyname, 'documents', 'models'), expr);
    else
      execute format('create policy %I on storage.objects for %s using (%s)', replace(p.policyname, 'documents', 'models'), lower(p.cmd), expr);
    end if;
  end loop;
end $$;

insert into public.data_registry (table_name, area_key, holds, status, notes)
values ('models', 'assets', '3D model files (glTF/GLB) attached to an asset or the car; file in private bucket models', 'canonical',
        'Added 2026-12-19. Samuel imports models himself; the app opens them in a 3D viewer.')
on conflict (table_name) do nothing;
