-- Otto (new database) · 0014 3D models
-- Samuel (Dec 17): tap a feature on the map (his car), open its record, and a "3D model" button opens
-- that asset's actual model. A general viewer: models for more than the car (the farmhouse in Ackworth).
--
-- Borrowed: Sketchfab / Google <model-viewer> (one self-contained glTF binary per model, orbit viewer,
-- AR on phones), ArcGIS scene layers (a model belongs to a feature: an asset or a place).
--
-- A model belongs to exactly one asset or one place. The file is in the private `models` bucket
-- under <user id>/…; GLB (or a .gltf with its buffers embedded) so one file is the whole model.

create sequence public.models_code_seq;
create table public.models (
  id bigint generated always as identity primary key,
  code text not null default ('MD-' || lpad(nextval('public.models_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  thing_id bigint references public.things (id) on delete cascade,
  place_id bigint references public.places (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  file_path text not null,                      -- storage: models/<owner>/…
  file_bytes bigint check (file_bytes > 0),
  source text,                                  -- where it came from: built by Otto, Sketchfab, photogrammetry…
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  check (num_nonnulls(thing_id, place_id) = 1),
  check (file_path ~* '\.(glb|gltf)$')
);
create index models_thing_idx on public.models (thing_id) where thing_id is not null;
create index models_place_idx on public.models (place_id) where place_id is not null;
select private.own_table('public.models');

-- Private bucket, one folder per user (same rule as documents/photos/receipts). 50 MB per file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('models', 'models', false, 52428800, array['model/gltf-binary', 'model/gltf+json', 'application/octet-stream'])
on conflict (id) do nothing;

create policy models_read on storage.objects for select to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy models_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy models_update on storage.objects for update to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy models_delete on storage.objects for delete to authenticated
  using (bucket_id = 'models' and (storage.foldername(name))[1] = (select auth.uid())::text);

alter type public.entity_type add value if not exists 'model';
