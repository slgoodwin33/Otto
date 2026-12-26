-- Live car data (TD-00189): a WiCAN Pro reader in the car posts its readings to the vehicle-ingest Edge Function.
-- Proposed by OTTO: Vehicle. Additive only: three new tables, one view, two functions. Nothing existing is changed.
--
-- Borrowed:
--   Traccar    the last position kept apart from the history, and one jsonb of attributes, because every car reports a
--              different set of readings
--   TeslaMate  a car's settings apart from its data; drives worked out from the samples
--   Home Assistant  long-term statistics: keep a compact min/max/last per period, not every sample
-- Changed: history is one row per minute of engine running. A post every 2 s is about 1,800 rows an hour; this is 60.
-- Units like the rest of the module: km/h, km, metres, °C, volts, psi. The app shows mph and °F.

-- 1. A reader and the car it is plugged into. Only a hash of its key is kept, so the key can't be read back from here.
create table if not exists public.vehicle_feeds (
  id bigint generated always as identity primary key,
  asset_id bigint unique references public.assets (id) on delete set null,
  simulated boolean not null default false,
  enabled boolean not null default true,
  key_hash text unique check (key_hash ~ '^[0-9a-f]{64}$'),
  key_made_at timestamptz,
  field_map jsonb not null default '{}'::jsonb check (jsonb_typeof(field_map) = 'object'),
  reader_fields jsonb,
  reader_version text,
  created_at timestamptz not null default now(),
  check (not (simulated and asset_id is not null))   -- made-up data can never belong to a real car
);
create unique index if not exists vehicle_feeds_one_simulated on public.vehicle_feeds (simulated) where simulated;
comment on column public.vehicle_feeds.field_map is
  'Overrides for what a reader field means: {"READER NAME": "fuel_pct"}, {"READER NAME": {"field": "odometer_km", "unit": "mi"}}, or {"READER NAME": null} to ignore it. The usual names are in supabase/functions/vehicle-ingest/readings.ts';
comment on column public.vehicle_feeds.reader_fields is 'Field names and units the reader announced when it last started: {"0C-EngineRPM": "rpm"}';

-- 2. What the car says now: one row per reader, replaced by every post.
create table if not exists public.vehicle_live (
  feed_id bigint primary key references public.vehicle_feeds (id) on delete cascade,
  received_at timestamptz not null,
  changed_at timestamptz not null,
  readings jsonb not null default '{}'::jsonb,
  extra jsonb not null default '{}'::jsonb
);
comment on column public.vehicle_live.changed_at is
  'When any reading last changed. The reader repeats its last values after the engine is off, so a fresh post alone does not mean fresh readings';
comment on column public.vehicle_live.extra is 'Readings OTTO has no name for yet, under the reader''s own names';

-- 3. History: one row per minute with the engine running.
create table if not exists public.vehicle_live_minutes (
  feed_id bigint not null references public.vehicle_feeds (id) on delete cascade,
  minute timestamptz not null,
  samples integer not null default 1,
  distance_m double precision not null default 0,
  speed_max_kmh real,
  rpm_max real,
  coolant_max_c real,
  battery_min_v real,
  ambient_c real,
  fuel_pct real,
  primary key (feed_id, minute)
);

-- The app reads ages from the database's clock, so a wrong clock on the iPad can't make old data look live.
create or replace view public.v_vehicle_live with (security_invoker = true) as
  select l.feed_id, f.asset_id, f.simulated, l.received_at, l.changed_at, l.readings, l.extra,
    extract(epoch from now() - l.received_at)::double precision as age_s,
    extract(epoch from l.received_at - l.changed_at)::double precision as held_s
  from public.vehicle_live l join public.vehicle_feeds f on f.id = l.feed_id;

-- 4. Make a key for a car's reader (the app's "Make a key" button). Returned once; only its hash is stored; a new key
--    stops the old one. Runs as the caller, so the owner-only policy below decides who may.
--    p_asset_id null = the one simulated reader, for testing without touching a car.
create or replace function public.vehicle_feed_new_key(p_asset_id bigint default null)
returns text language plpgsql security invoker set search_path = public as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); h text;
begin
  h := encode(sha256(convert_to(k, 'UTF8')), 'hex');
  if p_asset_id is null then
    insert into vehicle_feeds (simulated, key_hash, key_made_at) values (true, h, now())
    on conflict (simulated) where simulated do update set key_hash = excluded.key_hash, key_made_at = excluded.key_made_at, enabled = true;
  else
    insert into vehicle_feeds (asset_id, key_hash, key_made_at) values (p_asset_id, h, now())
    on conflict (asset_id) do update set key_hash = excluded.key_hash, key_made_at = excluded.key_made_at, enabled = true;
  end if;
  return k;
end $$;

-- 5. Store one post. Only the Edge Function (service role) may call it.
create or replace function public.vehicle_feed_ingest(p_key_hash text, p_readings jsonb, p_extra jsonb default '{}'::jsonb,
  p_fields jsonb default null, p_version text default null, p_simulated boolean default false, p_at timestamptz default now())
returns text language plpgsql security definer set search_path = public as $$
declare f vehicle_feeds; was vehicle_live; same boolean; secs double precision; metres double precision := 0;
  kmh real := (p_readings->>'speed_kmh')::real; rpm real := (p_readings->>'rpm')::real;
begin
  select * into f from vehicle_feeds where key_hash = p_key_hash for update;   -- one post at a time per reader
  if not found then return 'unknown'; end if;
  if not f.enabled then return 'off'; end if;
  if f.simulated is distinct from p_simulated then return 'mismatch'; end if;

  if p_fields is not null or p_version is not null then
    update vehicle_feeds set reader_fields = coalesce(p_fields, reader_fields), reader_version = coalesce(p_version, reader_version) where id = f.id;
  end if;

  select * into was from vehicle_live where feed_id = f.id;
  if found and p_at < was.received_at then return 'ok'; end if;   -- arrived late: what we have is newer
  same := was.feed_id is not null and was.readings = p_readings and was.extra = p_extra;
  insert into vehicle_live (feed_id, received_at, changed_at, readings, extra) values (f.id, p_at, p_at, p_readings, p_extra)
  on conflict (feed_id) do update set received_at = excluded.received_at, readings = excluded.readings, extra = excluded.extra,
    changed_at = case when same then vehicle_live.changed_at else excluded.changed_at end;

  -- History: only while the engine runs, and not while the reader repeats itself (30 s without any change).
  if not (coalesce(rpm, 0) > 0 or coalesce(kmh, 0) > 0) or (same and p_at - was.changed_at > interval '30 seconds') then return 'ok'; end if;
  secs := extract(epoch from p_at - was.received_at);
  if secs between 0 and 15 and kmh is not null and was.readings ? 'speed_kmh' then   -- a longer gap is not guessed at
    metres := (kmh + (was.readings->>'speed_kmh')::real) / 2 / 3.6 * secs;
  end if;
  insert into vehicle_live_minutes as m (feed_id, minute, distance_m, speed_max_kmh, rpm_max, coolant_max_c, battery_min_v, ambient_c, fuel_pct)
  values (f.id, date_trunc('minute', p_at), metres, kmh, rpm, (p_readings->>'coolant_c')::real, (p_readings->>'battery_v')::real,
    (p_readings->>'ambient_c')::real, (p_readings->>'fuel_pct')::real)
  on conflict (feed_id, minute) do update set samples = m.samples + 1, distance_m = m.distance_m + excluded.distance_m,
    speed_max_kmh = greatest(m.speed_max_kmh, excluded.speed_max_kmh), rpm_max = greatest(m.rpm_max, excluded.rpm_max),
    coolant_max_c = greatest(m.coolant_max_c, excluded.coolant_max_c), battery_min_v = least(m.battery_min_v, excluded.battery_min_v),
    ambient_c = coalesce(excluded.ambient_c, m.ambient_c), fuel_pct = coalesce(excluded.fuel_pct, m.fuel_pct);
  return 'ok';
end $$;

revoke all on function public.vehicle_feed_new_key(bigint) from public, anon;
grant execute on function public.vehicle_feed_new_key(bigint) to authenticated;
revoke all on function public.vehicle_feed_ingest(text, jsonb, jsonb, jsonb, text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.vehicle_feed_ingest(text, jsonb, jsonb, jsonb, text, boolean, timestamptz) to service_role;

-- RLS: the owner check is copied from an existing policy, so no email is written here.
alter table public.vehicle_feeds enable row level security;
alter table public.vehicle_live enable row level security;
alter table public.vehicle_live_minutes enable row level security;
do $$
declare q text; t text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.zones'::regclass and polcmd in ('*', 'r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.vehicle_feeds'::regclass and polname = 'vehicle_feeds_owner_all') then
    execute format('create policy vehicle_feeds_owner_all on public.vehicle_feeds for all to authenticated using (%s) with check (%s)', q, q);
  end if;
  foreach t in array array['vehicle_live', 'vehicle_live_minutes'] loop
    if not exists (select 1 from pg_policy where polrelid = ('public.' || t)::regclass and polname = t || '_owner_read') then
      execute format('create policy %I on public.%I for select to authenticated using (%s)', t || '_owner_read', t, q);
    end if;
  end loop;
end $$;
revoke all on public.vehicle_feeds, public.vehicle_live, public.vehicle_live_minutes, public.v_vehicle_live from anon, authenticated;
grant select, insert, update on public.vehicle_feeds to authenticated;
grant select on public.vehicle_live, public.vehicle_live_minutes, public.v_vehicle_live to authenticated;
grant select on public.vehicle_feeds to service_role;

insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('vehicle_feeds', 'home', 'Car data readers: which car, a hash of the key, what its field names mean', 'canonical', 'OTTO Vehicle > Live; posts arrive at the vehicle-ingest Edge Function'),
  ('vehicle_live', 'home', 'What each car reader says now, one row per reader, replaced by every post', 'canonical', 'A cache with no history; read it through v_vehicle_live'),
  ('vehicle_live_minutes', 'home', 'Car readings while driving, one row per minute (distance, top speed, coolant, fuel, battery)', 'canonical', 'Written by vehicle_feed_ingest()')
on conflict (table_name) do nothing;
