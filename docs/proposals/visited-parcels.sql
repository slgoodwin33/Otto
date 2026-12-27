-- Visited parcels (Samuel, Dec 27, TD-00193): "a parcels layer that just shows the parcels I travel to".
-- DRAFT: not applied until Samuel says yes (docs/proposals/visited-parcels.md). Additive only: one table, one nullable column,
-- two views, one layer source. Nothing is dropped, renamed or deleted.
--
-- P1 parcels: only parcels a visit falls in (plus one he picks when GPS landed on the neighbour), each stored once.
--    The app fetches them from the public parcel services (MassGIS L3 in Massachusetts, GRANIT in New Hampshire) for a
--    ~500 m square around a spot, never the exact point, and keeps only the parcels that hold a visit.
-- P2 visits.parcel_id: empty = matched by location in the database; set only when he corrects a visit to another parcel.
-- P3 v_visit_parcels / v_parcels_visited: visit count, first and last visit are computed from visits, never copied.
-- P4 layer_sources 'parcels': the "Parcels I visit" layer in Add layer › Places.

-- ───────────── P1. parcels ─────────────
create table if not exists public.parcels (
  id bigint generated always as identity primary key,
  source text not null check (source in ('massgis', 'nh_granit', 'other')),
  source_id text not null,                     -- the service's parcel id (MassGIS LOC_ID…), so a parcel is stored once
  address text,
  town text,
  state text check (state in ('MA', 'NH') or state is null),
  use_code text,
  lot_acres numeric,
  geojson jsonb not null,                      -- polygon / multipolygon in WGS 84, as the map draws it
  geom extensions.geometry generated always as (extensions.st_setsrid(extensions.st_geomfromgeojson(geojson::text), 4326)) stored,
  properties jsonb not null default '{}'::jsonb,   -- the service's other fields, owner names left out
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (source, source_id)
);
comment on table public.parcels is 'Parcels Samuel has visited (TD-00193): only those a visit falls in or he picked, from MassGIS / GRANIT. Visit counts are computed in v_parcels_visited.';
create index if not exists parcels_geom_idx on public.parcels using gist (geom);
alter table public.parcels enable row level security;
grant select, insert, update on public.parcels to authenticated;
revoke all on public.parcels from anon;

-- ───────────── P2. a visit's corrected parcel ─────────────
alter table public.visits add column if not exists parcel_id bigint references public.parcels (id);
comment on column public.visits.parcel_id is 'Set only when Samuel corrects which parcel a visit was at; empty = the parcel its point falls in (v_visit_parcels).';

-- Owner policy: copied from zones' (the repo is public, so the owner check is never typed here)
do $$
declare q text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.zones'::regclass and polcmd in ('*', 'r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.parcels'::regclass and polname = 'parcels_owner_all') then
    execute format('create policy %I on public.parcels for all to authenticated using (%s) with check (%s)', 'parcels_owner_all', q, q);
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'parcels_log_change') then
    create trigger parcels_log_change after insert or update on public.parcels for each row execute function public.log_change();
  end if;
end $$;

-- ───────────── P3. views (security_invoker: RLS of visits and parcels applies) ─────────────
-- Each visit that isn't declined and its parcel: the corrected one, else the smallest parcel its point falls in
create or replace view public.v_visit_parcels with (security_invoker = true) as
select v.id as visit_id, v.code, v.arrived_at, v.left_at, v.status, v.place_name, v.lat, v.lon,
       coalesce(v.parcel_id, m.id) as parcel_id, (v.parcel_id is not null) as corrected
from public.visits v
left join lateral (
  select p.id from public.parcels p
  where v.parcel_id is null and v.lat is not null and v.lon is not null
    and extensions.st_intersects(p.geom, extensions.st_setsrid(extensions.st_makepoint(v.lon, v.lat), 4326))
  order by extensions.st_area(p.geom) asc limit 1
) m on true
where v.status <> 'declined';
comment on view public.v_visit_parcels is 'Each visit (not declined) and its parcel: corrected (visits.parcel_id) or the one its point falls in; parcel_id empty = not looked up yet.';

-- Parcels with at least one visit, and what the map shows about them
create or replace view public.v_parcels_visited with (security_invoker = true) as
select p.id, p.source, p.source_id, p.address, p.town, p.state, p.use_code, p.lot_acres, p.geojson,
       count(vp.visit_id)::int as visit_count,
       count(vp.visit_id) filter (where vp.status = 'confirmed')::int as confirmed_count,
       min(vp.arrived_at) as first_visit, max(coalesce(vp.arrived_at, vp.left_at)) as last_visit,
       (array_agg(vp.place_name order by vp.arrived_at desc) filter (where vp.place_name is not null))[1] as place_name
from public.parcels p
join public.v_visit_parcels vp on vp.parcel_id = p.id
group by p.id;
comment on view public.v_parcels_visited is 'Parcels Samuel has visited, with computed visit count, first and last visit (TD-00193).';
grant select on public.v_visit_parcels, public.v_parcels_visited to authenticated;
revoke all on public.v_visit_parcels, public.v_parcels_visited from anon;

-- ───────────── P4. the layer source ─────────────
insert into public.layer_sources (key, label, kind, folder, sort, notes)
select 'parcels', 'Parcels I visit', 'table', 'Places', coalesce(max(sort), 0) + 10, 'Only parcels a visit falls in (TD-00193); shaded by number of visits'
from public.layer_sources
on conflict (key) do nothing;

insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('parcels', 'places', 'Parcels Samuel has visited (from MassGIS / GRANIT), stored once each', 'canonical', 'Visit counts computed in v_parcels_visited')
on conflict do nothing;
