-- PROPOSAL from OTTO: Vehicle. NOT APPLIED. OTTO: Lead owns database changes: review, move to supabase/migrations/, apply.
-- Additive: two new tables, two new nullable columns, one constraint loosened. Nothing is dropped, renamed or deleted.
--
-- Already there and used as they are: v_assets_vehicles, asset_vehicles, vehicle_services, fuel_logs, models, location_points, locations.
-- Borrowed:
--   TeslaMate  drives (start/end time, start/end place, distance, duration, speed) and tpms_pressure_fl/fr/rl/rr
--   Traccar    trip report (a stop is a small radius held for some minutes; a trip is what lies between stops)
--   LubeLogger one table per kind of record, each row with its own date and odometer
-- Changed: distances in metres and speeds in km/h like location_points; pressure in psi, the unit on US gauges and door stickers.

-- 1. Drives he keeps for a car. The app finds drives in location_points; the phone can't know which car it was in, so
--    a drive belongs to a car only once he saves it.
create sequence if not exists public.vehicle_trips_code_seq;
create table if not exists public.vehicle_trips (
  id bigint generated always as identity primary key,
  code text not null unique default ('VT-' || lpad(nextval('public.vehicle_trips_code_seq')::text, 5, '0')),
  asset_id bigint references public.assets (id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  distance_m integer not null check (distance_m >= 0),
  top_speed_kmh real,
  start_lat double precision, start_lon double precision, start_location_id bigint references public.locations (id) on delete set null,
  end_lat double precision, end_lon double precision, end_location_id bigint references public.locations (id) on delete set null,
  source text not null default 'phone' check (source in ('phone', 'tracker', 'manual')),
  notes text,
  created_at timestamptz not null default now(),
  check (ended_at >= started_at),
  unique (started_at, source)               -- saving the same drive twice does nothing
);
create index if not exists vehicle_trips_asset_idx on public.vehicle_trips (asset_id, started_at desc);
create index if not exists vehicle_trips_start_place_idx on public.vehicle_trips (start_location_id);
create index if not exists vehicle_trips_end_place_idx on public.vehicle_trips (end_location_id);

-- 2. Tire pressure readings, one row per check.
create sequence if not exists public.vehicle_tire_readings_code_seq;
create table if not exists public.vehicle_tire_readings (
  id bigint generated always as identity primary key,
  code text not null unique default ('TP-' || lpad(nextval('public.vehicle_tire_readings_code_seq')::text, 5, '0')),
  asset_id bigint references public.assets (id) on delete set null,
  measured_on date not null default (now() at time zone 'America/New_York')::date,
  fl_psi numeric(4,1) check (fl_psi between 0 and 120),
  fr_psi numeric(4,1) check (fr_psi between 0 and 120),
  rl_psi numeric(4,1) check (rl_psi between 0 and 120),
  rr_psi numeric(4,1) check (rr_psi between 0 and 120),
  source text not null default 'manual' check (source in ('manual', 'tpms')),
  notes text,
  created_at timestamptz not null default now(),
  check (num_nonnulls(fl_psi, fr_psi, rl_psi, rr_psi) > 0)
);
create index if not exists vehicle_tire_readings_asset_idx on public.vehicle_tire_readings (asset_id, measured_on desc);

-- 3. The pressure on the door-jamb sticker. Columns, not specs jsonb: sync_vehicle_to_asset() overwrites specs from vehicles.
alter table public.asset_vehicles
  add column if not exists tire_psi_front numeric(4,1) check (tire_psi_front between 0 and 120),
  add column if not exists tire_psi_rear numeric(4,1) check (tire_psi_rear between 0 and 120);

-- 4. A car added straight to assets has no old vehicles row, so its fill-ups and services have no vehicle_id.
--    (No effect where the column is already nullable.)
alter table public.fuel_logs alter column vehicle_id drop not null;
alter table public.vehicle_services alter column vehicle_id drop not null;

-- RLS: the owner check is copied from an existing policy, so no email is written here.
alter table public.vehicle_trips enable row level security;
alter table public.vehicle_tire_readings enable row level security;
do $$
declare q text; t text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.zones'::regclass and polcmd in ('*', 'r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  foreach t in array array['vehicle_trips', 'vehicle_tire_readings'] loop
    if not exists (select 1 from pg_policy where polrelid = ('public.' || t)::regclass and polname = t || '_owner_all') then
      execute format('create policy %I on public.%I for all to authenticated using (%s) with check (%s)', t || '_owner_all', t, q, q);
    end if;
  end loop;
end $$;
revoke all on public.vehicle_trips, public.vehicle_tire_readings from anon;
grant select, insert, update, delete on public.vehicle_trips, public.vehicle_tire_readings to authenticated;
grant usage on sequence public.vehicle_trips_code_seq, public.vehicle_tire_readings_code_seq to authenticated;

insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('vehicle_trips', 'home', 'Drives saved to a car (from phone location, a tracker, or typed in)', 'canonical', 'OTTO Vehicle module'),
  ('vehicle_tire_readings', 'home', 'Tire pressure checks per car, psi per wheel', 'canonical', 'OTTO Vehicle module; sticker pressure is on asset_vehicles')
on conflict (table_name) do nothing;
