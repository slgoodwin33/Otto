-- Otto (new database) · 0013 administration: imports and custom map layers
-- Samuel (Dec 17): "an administration page where I can import stuff, or upload a new asset layer",
-- like OpenGov's asset administration (no users or roles: he is the only user).
--
-- Borrowed:
--   * OpenGov / Cityworks asset administration: bulk import into an asset type with a column → field
--     mapping, and an import log you can roll back.
--   * ArcGIS Online "add layer from file": a GeoJSON/CSV becomes a hosted feature layer with its own
--     attributes; one geometry type per layer.
--
-- An import is a batch: every asset it created points back at it (things.import_id), so the whole
-- batch can be undone. A custom layer is a reference layer that is not an asset (parcels, trails,
-- a city boundary): its features keep their own attributes as they came in.

create sequence public.imports_code_seq;
create table public.imports (
  id bigint generated always as identity primary key,
  code text not null default ('IM-' || lpad(nextval('public.imports_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('assets', 'layer')),
  file_name text not null,
  asset_type_id bigint references public.asset_types (id) on delete set null,   -- assets: the type they went into
  mapping jsonb not null default '{}'::jsonb,     -- {"name": "Item", "brand": "Make", "attributes.body_wood": "Wood"}
  row_count integer not null default 0 check (row_count >= 0),
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  unique (owner_id, code)
);
create index imports_time_idx on public.imports (owner_id, created_at desc);
select private.own_table('public.imports');

alter table public.things add column import_id bigint references public.imports (id) on delete set null;
create index things_import_idx on public.things (import_id) where import_id is not null;

create sequence public.custom_layers_code_seq;
create table public.custom_layers (
  id bigint generated always as identity primary key,
  code text not null default ('LY-' || lpad(nextval('public.custom_layers_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  group_name text not null default 'My layers',
  geometry_type text not null check (geometry_type in ('point', 'line', 'polygon')),
  style jsonb not null default '{"color": "#7FD1FF"}'::jsonb,
  title_property text,                            -- which attribute names a feature on the map
  import_id bigint references public.imports (id) on delete set null,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, name)
);
select private.own_table('public.custom_layers');

create table public.custom_features (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  layer_id bigint not null references public.custom_layers (id) on delete cascade,
  geojson jsonb not null check (geojson ->> 'type' in
    ('Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon')),
  geom extensions.geometry(Geometry, 4326) generated always as (
    extensions.st_setsrid(extensions.st_geomfromgeojson(geojson::text), 4326)) stored,
  properties jsonb not null default '{}'::jsonb check (jsonb_typeof(properties) = 'object'),
  created_at timestamptz not null default now()
);
create index custom_features_layer_idx on public.custom_features (layer_id);
create index custom_features_geom_idx on public.custom_features using gist (geom);
select private.own_table('public.custom_features');

-- A feature's geometry must match its layer's type, and the layer must be the same person's.
create or replace function private.check_custom_feature()
returns trigger language plpgsql security definer set search_path = '' as $$
declare gt text; ft text;
begin
  select geometry_type into gt from public.custom_layers where id = new.layer_id and owner_id = new.owner_id;
  if not found then raise exception 'custom_features.layer_id: no such layer' using errcode = '23503'; end if;
  ft := case when new.geojson ->> 'type' like '%Point' then 'point'
             when new.geojson ->> 'type' like '%LineString' then 'line'
             else 'polygon' end;
  if gt <> ft then
    raise exception 'custom_features: a % layer cannot hold a %', gt, new.geojson ->> 'type' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.check_custom_feature() from public;
create trigger custom_features_check before insert or update of geojson, layer_id on public.custom_features
  for each row execute function private.check_custom_feature();

-- Feature service for custom layers (same FeatureCollection shape as layer_geojson).
create or replace function public.custom_layer_geojson(p_layer bigint, p_bbox double precision[] default null,
                                                       p_limit integer default 5000)
returns jsonb language sql stable security invoker set search_path = public, extensions as $$
  select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
           'type', 'Feature', 'id', f.id,
           'geometry', st_asgeojson(f.geom, 6)::jsonb,
           'properties', jsonb_build_object('id', f.id, 'code', l.code,
             'title', coalesce(f.properties ->> l.title_property, f.properties ->> 'name', f.properties ->> 'NAME', '#' || f.id),
             'subtitle', l.name, 'kind', l.geometry_type))), '[]'::jsonb))
  from (select cf.* from public.custom_features cf
        where cf.layer_id = p_layer
          and (p_bbox is null or cf.geom && st_makeenvelope(p_bbox[1], p_bbox[2], p_bbox[3], p_bbox[4], 4326))
        limit least(greatest(p_limit, 1), 20000)) f
  join public.custom_layers l on l.id = f.layer_id
$$;
revoke all on function public.custom_layer_geojson(bigint, double precision[], integer) from public, anon;
grant execute on function public.custom_layer_geojson(bigint, double precision[], integer) to authenticated;

-- Undo a whole import: its assets (and what hangs off them) or its layer go, and the log keeps the row.
create or replace function public.undo_import(p_import bigint)
returns integer language plpgsql security invoker set search_path = public as $$
declare n integer := 0; imp public.imports;
begin
  select * into imp from public.imports where id = p_import;
  if not found then raise exception 'No such import' using errcode = 'P0002'; end if;
  if imp.undone_at is not null then return 0; end if;
  if imp.kind = 'assets' then
    delete from public.things where import_id = p_import;
    get diagnostics n = row_count;
  else
    select count(*) into n from public.custom_features f join public.custom_layers l on l.id = f.layer_id where l.import_id = p_import;
    delete from public.custom_layers where import_id = p_import;
  end if;
  update public.imports set undone_at = now() where id = p_import;
  return n;
end $$;
revoke all on function public.undo_import(bigint) from public, anon;
grant execute on function public.undo_import(bigint) to authenticated;
