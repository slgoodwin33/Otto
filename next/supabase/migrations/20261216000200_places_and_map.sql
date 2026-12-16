-- Otto (new database) · 0002 places, location and the map
-- GIS core. Points are stored as lat/lng (what apps, GPS and Plaid give us) with a generated
-- PostGIS geometry (EPSG:4326) + GiST index, so the server can do spatial queries.
-- Borrowed: OwnTracks/Traccar (devices → positions), Google Timeline / Arc (visits), ArcGIS
-- (layer catalog with feature classes), Home Assistant (zones), OSM (place kinds).

create sequence public.places_code_seq;
create table public.places (
  id bigint generated always as identity primary key,
  code text not null default ('PL-' || lpad(nextval('public.places_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null default 'other',     -- home, work, family, friend, store, restaurant, gym, school, outdoors, other
  parent_id bigint references public.places (id) on delete set null,  -- sub-places: "Dad's house › Garage"
  address text,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  radius_m real not null default 100 check (radius_m > 0),
  boundary extensions.geometry(MultiPolygon, 4326),   -- optional drawn footprint
  aliases text[] not null default '{}',
  external_ids jsonb not null default '{}'::jsonb,   -- {"owntracks_rid": "...", "osm": "way/123"}
  tags text[] not null default '{}',
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  check (parent_id is null or parent_id <> id)
);
create index places_geom_idx on public.places using gist (geom);
create index places_boundary_idx on public.places using gist (boundary);
create index places_parent_idx on public.places (parent_id);
select private.own_table('public.places');

alter table public.profiles
  add constraint profiles_home_place_fk foreign key (home_place_id) references public.places (id) on delete set null;

-- Zones: polygons drawn on the map. GeoJSON (RFC 7946) is the source, geometry is derived.
create sequence public.zones_code_seq;
create table public.zones (
  id bigint generated always as identity primary key,
  code text not null default ('ZN-' || lpad(nextval('public.zones_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  kind text not null default 'area',      -- area, neighborhood, geofence, spending
  color text,
  geojson jsonb not null check (geojson ->> 'type' in ('Polygon', 'MultiPolygon')),
  geom extensions.geometry(MultiPolygon, 4326) generated always as (
    extensions.st_multi(extensions.st_setsrid(extensions.st_geomfromgeojson(geojson::text), 4326))) stored,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
create index zones_geom_idx on public.zones using gist (geom);
select private.own_table('public.zones');

-- Devices that report positions: the phone (OwnTracks), GPS trackers on things (car, bag…).
create sequence public.devices_code_seq;
create table public.devices (
  id bigint generated always as identity primary key,
  code text not null default ('DV-' || lpad(nextval('public.devices_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  kind text not null default 'phone' check (kind in ('phone', 'watch', 'tracker', 'vehicle', 'other')),
  source text not null default 'owntracks',   -- owntracks, traccar, airtag, manual
  external_id text,                            -- tid / unique id the feed sends
  thing_id bigint,                             -- FK added in 0007 (things)
  last_seen_at timestamptz,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, source, external_id)
);
select private.own_table('public.devices');

-- Raw GPS fixes. SI units. Idempotent ingest on (owner, device, recorded_at).
create table public.location_points (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id bigint references public.devices (id) on delete set null,
  recorded_at timestamptz not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)) stored,
  accuracy_m real,
  altitude_m real,
  speed_mps real,
  heading_deg real,
  battery_pct real,
  source text not null default 'owntracks',
  created_at timestamptz not null default now()
);
create unique index location_points_dedupe on public.location_points (owner_id, coalesce(device_id, 0), recorded_at);
create index location_points_time_brin on public.location_points using brin (recorded_at);
create index location_points_geom_idx on public.location_points using gist (geom);
select private.own_table('public.location_points');

-- Stays: detected from points or confirmed by hand.
create sequence public.visits_code_seq;
create table public.visits (
  id bigint generated always as identity primary key,
  code text not null default ('VS-' || lpad(nextval('public.visits_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  place_id bigint references public.places (id) on delete set null,
  place_name text,                          -- label when no saved place (reverse-geocoded)
  arrived_at timestamptz not null,
  left_at timestamptz,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  status text not null default 'suggested' check (status in ('suggested', 'confirmed', 'ignored')),
  source text not null default 'detected',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  check (left_at is null or left_at >= arrived_at)
);
create index visits_time_idx on public.visits (owner_id, arrived_at desc);
create index visits_place_idx on public.visits (place_id);
create index visits_geom_idx on public.visits using gist (geom);
select private.own_table('public.visits');

-- Layer catalog: what the map's Layers panel offers. Shared reference data (migrations write it).
-- source = a view named map_<key> with columns id, code, title, subtitle, kind, geom (+ props).
create table public.map_layers (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  title text not null,
  group_name text not null,          -- feature class group in the Layers panel
  module text not null,              -- which module tab owns the layer
  geometry_type text not null check (geometry_type in ('point', 'line', 'polygon')),
  entity entity_type,                -- record type a feature opens
  style jsonb not null default '{}'::jsonb,   -- {"color": "#D7FF3D", "icon": "pin"}
  default_visible boolean not null default false,
  time_aware boolean not null default false,  -- filtered by the day/time slider
  sort integer not null default 0
);
select private.reference_table('public.map_layers');

-- Per-user layer state (on/off, order, style overrides).
create table public.map_layer_prefs (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  layer_key text not null references public.map_layers (key) on delete cascade,
  visible boolean,
  opacity real check (opacity between 0 and 1),
  sort integer,
  style jsonb,
  updated_at timestamptz not null default now(),
  primary key (owner_id, layer_key)
);
select private.own_table('public.map_layer_prefs');

-- Saved map views (bookmarks): camera + layers.
create table public.map_views (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  center_lat double precision not null,
  center_lng double precision not null,
  zoom real not null,
  bearing real not null default 0,
  pitch real not null default 0,
  layers text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.map_views');
