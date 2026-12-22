-- Live flights (Samuel, Dec 22, ID-00042: "see where every plane is in the sky", a workspace in OTTO, data in the database).
-- Borrowed: OpenSky Network's state vector (icao24, callsign, origin_country, time_position, last_contact, lon/lat,
-- baro/geo altitude in m, on_ground, velocity m/s, true_track deg, vertical_rate m/s, squawk, category).
--
-- aircraft_states is a LIVE CACHE: one current row per plane, replaced on every pull by the flights-live Edge Function,
-- which also clears planes not heard from for 10 minutes. It holds no history. flight_pulls logs each pull
-- (area, credits spent) so pulls are shared between devices and stay inside OpenSky's daily credit allowance.

create table if not exists public.aircraft_states (
  id bigint generated always as identity primary key,
  icao24 text not null unique,
  callsign text,
  origin_country text,
  lat double precision,
  lon double precision,
  baro_altitude_m real,
  geo_altitude_m real,
  altitude_ft integer generated always as (round(coalesce(baro_altitude_m, geo_altitude_m) * 3.28084)::integer) stored,
  velocity_ms real,
  speed_kt integer generated always as (round(velocity_ms * 1.943844)::integer) stored,
  track_deg real,
  vertical_rate_ms real,
  climb_fpm integer generated always as (round(vertical_rate_ms * 196.8504)::integer) stored,
  on_ground boolean not null default false,
  squawk text,
  category smallint,
  position_at timestamptz,
  contact_at timestamptz,
  pulled_at timestamptz not null default now()
);
create index if not exists aircraft_states_lat_lon on public.aircraft_states (lat, lon);
create index if not exists aircraft_states_pulled_at on public.aircraft_states (pulled_at);
comment on table public.aircraft_states is 'Live flights: one current row per aircraft from OpenSky, replaced each pull (a cache, no history)';

create table if not exists public.flight_pulls (
  id bigint generated always as identity primary key,
  pulled_at timestamptz not null default now(),
  area text not null check (area in ('box', 'world')),
  lamin real, lomin real, lamax real, lomax real,
  credits smallint not null default 0,
  aircraft integer,
  ok boolean,
  error text
);
create index if not exists flight_pulls_pulled_at on public.flight_pulls (pulled_at desc);
comment on table public.flight_pulls is 'Each OpenSky pull by flights-live: area, credits spent, planes received';

-- RLS: the owner check is copied from an existing policy, so no email is written here.
alter table public.aircraft_states enable row level security;
alter table public.flight_pulls enable row level security;
do $$
declare q text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.zones'::regclass and polcmd in ('*', 'r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.aircraft_states'::regclass and polname = 'aircraft_states_owner_read') then
    execute format('create policy aircraft_states_owner_read on public.aircraft_states for select to authenticated using (%s)', q);
  end if;
  -- the function logs a pull with the caller's own sign-in: only the owner can, so this is also its permission check
  if not exists (select 1 from pg_policy where polrelid = 'public.flight_pulls'::regclass and polname = 'flight_pulls_owner_read') then
    execute format('create policy flight_pulls_owner_read on public.flight_pulls for select to authenticated using (%s)', q);
    execute format('create policy flight_pulls_owner_insert on public.flight_pulls for insert to authenticated with check (%s)', q);
  end if;
end $$;
revoke all on public.aircraft_states, public.flight_pulls from anon;
revoke all on public.aircraft_states, public.flight_pulls from authenticated;
grant select on public.aircraft_states to authenticated;
grant select, insert on public.flight_pulls to authenticated;

insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('aircraft_states', 'home', 'Live flights: where every plane is now (OpenSky), one row per aircraft, replaced each pull', 'canonical', 'OTTO map, Live flights layer; a cache with no history'),
  ('flight_pulls', 'home', 'Each OpenSky pull: area, credits spent, planes received', 'canonical', 'flights-live Edge Function')
on conflict (table_name) do nothing;

-- Ready-made layer + workspace: planes as their own layer, coloured by altitude; the workspace opens on New England, dark map.
do $$
declare lid bigint;
begin
  select id into lid from public.map_sets where kind = 'layer' and definition->>'source' = 'aircraft' and definition->>'preset' = 'true' limit 1;
  if lid is null then
    insert into public.map_sets (kind, name, sort, definition) values ('layer', 'Live flights',
      coalesce((select max(sort) + 1 from public.map_sets where kind = 'layer'), 0),
      jsonb_build_object('source', 'aircraft', 'group', 'Live', 'preset', true, 'where', '[]'::jsonb,
        'style', jsonb_build_object('color', '#2F80ED', 'symbol', 'plane', 'size', 1,
          'by', jsonb_build_object('mode', 'graduated', 'field', 'altitude_ft', 'breaks', jsonb_build_array(2000, 10000, 20000, 30000),
            'colors', jsonb_build_array('#4FB286', '#A8C94F', '#F2B43C', '#EB6F35', '#C8323E'), 'sizes', jsonb_build_array(0.8, 0.9, 1, 1.1, 1.2)))))
    returning id into lid;
  end if;
  if not exists (select 1 from public.map_sets where kind = 'workspace' and name = 'Live flights') then
    insert into public.map_sets (kind, name, sort, definition) values ('workspace', 'Live flights',
      coalesce((select max(sort) + 1 from public.map_sets where kind = 'workspace'), 0),
      jsonb_build_object('preset', true, 'layers', jsonb_build_array('ms_' || lid), 'basemap', 'dark', 'pitch', false,
        'camera', jsonb_build_object('center', jsonb_build_array(-70.88, 42.56), 'zoom', 7)));
  end if;
end $$;
