-- TD-00178: every asset has a spot on the map, and GPS trackers can move it.
-- Modeled on Traccar (traccar.org), the open-source GPS tracking server:
--   tc_devices   (id, name, uniqueid, status, lastupdate, positionid, category, model, disabled, attributes)
--   tc_positions (id, deviceid, protocol, servertime, devicetime, fixtime, valid, latitude, longitude, altitude, speed, course, accuracy, attributes)
-- Borrowed: one row per device with its hardware id + protocol + last fix, one row per position fix with fix vs server time,
-- validity, speed/course/accuracy and a jsonb bag for device-specific extras (ignition, odometer, battery…).
-- Changed: speed in km/h like location_points (Traccar stores knots), and a device points at the asset or vehicle it rides on.
-- The owner check is copied from an existing owner policy so the email never appears in this public repo.

create sequence if not exists public.trackers_code_seq;
create table if not exists public.trackers (
  id bigint generated always as identity primary key,
  code text not null unique default ('TRK-' || lpad(nextval('public.trackers_code_seq')::text, 5, '0')),
  name text not null,
  unique_id text unique,                 -- IMEI / device id the hardware reports
  protocol text,                         -- osmand, owntracks, teltonika, airtag-export…
  category text,                         -- car, bag, bike, keys…
  asset_id bigint references public.assets(id) on delete set null,
  vehicle_id bigint references public.vehicles(id) on delete set null,
  status text not null default 'unknown' check (status in ('online','offline','unknown')),
  last_fix_at timestamptz, last_lat double precision, last_lon double precision, battery_pct smallint,
  disabled boolean not null default false,
  attributes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.tracker_positions (
  id bigint generated always as identity primary key,
  tracker_id bigint not null references public.trackers(id) on delete cascade,
  fix_time timestamptz not null, server_time timestamptz not null default now(),
  valid boolean not null default true,
  lat double precision not null, lon double precision not null, altitude_m real,
  speed_kmh real, course_deg real, accuracy_m real, battery_pct smallint,
  attributes jsonb not null default '{}'::jsonb
);
create index if not exists tracker_positions_tracker_fix on public.tracker_positions (tracker_id, fix_time desc);

-- a valid fix moves the tracker, and the asset it rides on
create or replace function public.tracker_position_apply() returns trigger language plpgsql security definer set search_path = public as $$
declare t public.trackers;
begin
  if not new.valid then return new; end if;
  update public.trackers set last_fix_at = new.fix_time, last_lat = new.lat, last_lon = new.lon, status = 'online', battery_pct = coalesce(new.battery_pct, battery_pct)
    where id = new.tracker_id and (last_fix_at is null or last_fix_at <= new.fix_time) returning * into t;
  if t.asset_id is not null then
    update public.assets set location_lat = new.lat, location_lng = new.lon, location_source = 'tracker', location_accuracy_m = new.accuracy_m, location_updated_at = new.fix_time where id = t.asset_id;
  end if;
  return new;
end $$;
revoke all on function public.tracker_position_apply() from anon, authenticated;
drop trigger if exists tracker_position_apply on public.tracker_positions;
create trigger tracker_position_apply after insert on public.tracker_positions for each row execute function public.tracker_position_apply();

alter table public.trackers enable row level security;
alter table public.tracker_positions enable row level security;
do $$
declare q text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.zones'::regclass and polcmd in ('*','r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.trackers'::regclass and polname = 'trackers_owner_all') then
    execute format('create policy trackers_owner_all on public.trackers for all to authenticated using (%s) with check (%s)', q, q); end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.tracker_positions'::regclass and polname = 'tracker_positions_owner_all') then
    execute format('create policy tracker_positions_owner_all on public.tracker_positions for all to authenticated using (%s) with check (%s)', q, q); end if;
end $$;

-- where each asset is on the map: its own coordinates, else its place's
create or replace view public.v_asset_map with (security_invoker = true) as
select a.id, a.code, a.item, a.category, a.sub_category, a.brand, a.model, a.condition, a.color, a.status,
       a.estimated_value, a.purchase_price, a.location_id, l.name as place, a.location_note,
       coalesce(a.location_lat::double precision, l.lat::double precision) as lat, coalesce(a.location_lng::double precision, l.lng::double precision) as lon,
       case when a.location_lat is not null then coalesce(a.location_source, 'set') when l.lat is not null then 'place' end as located_by,
       a.location_accuracy_m, a.location_updated_at,
       (select tr.code from public.trackers tr where tr.asset_id = a.id and not tr.disabled limit 1) as tracker_code
from public.assets a left join public.locations l on l.id = a.location_id;
grant select on public.v_asset_map to authenticated;
