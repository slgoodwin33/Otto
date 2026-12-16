-- Otto (new database) · 0009 links, AI actions, storage, map feature services, search
-- Borrowed: ArcGIS feature services (one GeoJSON endpoint per layer, bbox + time filters),
-- Notion relations / Capacities (typed links between any two records), Supabase Storage
-- per-user folders.

-- Links between any two records ("Linked" strip on every record).
create table public.links (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_type public.entity_type not null,
  from_id bigint not null,
  to_type public.entity_type not null,
  to_id bigint not null,
  relation text not null default 'related',   -- related, paid_by, bought_at, about, attended…
  note text,
  created_by text not null default 'user' check (created_by in ('user', 'otto', 'rule')),
  created_at timestamptz not null default now(),
  unique (owner_id, from_type, from_id, to_type, to_id, relation),
  check (not (from_type = to_type and from_id = to_id))
);
create index links_from_idx on public.links (from_type, from_id);
create index links_to_idx on public.links (to_type, to_id);
select private.own_table('public.links');

-- Every change Otto (the assistant) makes, with what is needed to undo it.
create table public.ai_actions (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tool text not null,
  input jsonb not null default '{}'::jsonb,
  summary text not null,
  entity public.entity_type,
  entity_id bigint,
  undo jsonb,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index ai_actions_time_idx on public.ai_actions (owner_id, created_at desc);
select private.own_table('public.ai_actions');

-- Storage: private buckets, one folder per user (<bucket>/<auth.uid()>/…).
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false), ('photos', 'photos', false), ('receipts', 'receipts', false)
on conflict (id) do nothing;

create policy otto_storage_owner_read on storage.objects for select to authenticated
  using (bucket_id in ('documents', 'photos', 'receipts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy otto_storage_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('documents', 'photos', 'receipts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy otto_storage_owner_update on storage.objects for update to authenticated
  using (bucket_id in ('documents', 'photos', 'receipts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy otto_storage_owner_delete on storage.objects for delete to authenticated
  using (bucket_id in ('documents', 'photos', 'receipts') and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ───────────── Map layer views ─────────────
-- Contract: id, code, title, subtitle, kind, geom, [at timestamptz for time-aware layers].
-- security_invoker so the caller's RLS applies.

create view public.map_places with (security_invoker = true) as
  select p.id, p.code, p.name as title, p.address as subtitle, p.kind, p.radius_m, p.geom
  from public.places p where p.archived_at is null and p.geom is not null;

create view public.map_zones with (security_invoker = true) as
  select z.id, z.code, z.name as title, z.notes as subtitle, z.kind, z.color, z.geom
  from public.zones z where z.archived_at is null;

create view public.map_visits with (security_invoker = true) as
  select v.id, v.code, coalesce(p.name, v.place_name, 'Stop') as title,
         to_char(v.arrived_at at time zone 'America/New_York', 'Mon DD, HH12:MI AM') as subtitle,
         v.status as kind, v.arrived_at as at, v.left_at,
         round(extract(epoch from (coalesce(v.left_at, now()) - v.arrived_at)) / 60) as minutes,
         coalesce(v.geom, p.geom) as geom
  from public.visits v left join public.places p on p.id = v.place_id
  where v.status <> 'ignored';

-- One line per local day from raw GPS points.
create view public.map_track with (security_invoker = true) as
  select (d.day - date '2000-01-01')::bigint as id, d.day::text as code,
         to_char(d.day, 'Dy Mon DD') as title, d.n || ' points' as subtitle, 'track'::text as kind,
         d.first_at as at,
         d.geom
  from (
    select (lp.recorded_at at time zone 'America/New_York')::date as day,
           count(*) as n, min(lp.recorded_at) as first_at,
           extensions.st_makeline(lp.geom order by lp.recorded_at) as geom
    from public.location_points lp
    where lp.accuracy_m is null or lp.accuracy_m <= 100
    group by 1
    having count(*) > 1
  ) d;

create view public.map_spending with (security_invoker = true) as
  select t.id, t.code, coalesce(t.merchant, t.description, 'Purchase') as title,
         to_char(-t.amount_cents / 100.0, 'FM$999,990.00') as subtitle,
         coalesce(c.name, 'Uncategorized') as kind, t.amount_cents, t.posted_on,
         t.posted_on::timestamptz as at,
         coalesce(t.geom, p.geom) as geom
  from public.transactions t
  left join public.categories c on c.id = t.category_id
  left join public.places p on p.id = t.place_id
  where t.removed_at is null and t.amount_cents < 0;

create view public.map_things with (security_invoker = true) as
  select th.id, th.code, th.name as title,
         concat_ws(' · ', nullif(th.brand, ''), nullif(th.model, ''), p.name) as subtitle,
         th.category as kind, th.status, th.estimated_value_cents,
         coalesce(th.geom, p.geom) as geom
  from public.things th left join public.places p on p.id = th.place_id
  where th.archived_at is null and th.status not in ('sold', 'gone');

create view public.map_people with (security_invoker = true) as
  select pe.id, pe.code, pe.name as title, concat_ws(' · ', pe.relationship, p.name) as subtitle,
         pe.circle as kind, p.geom
  from public.people pe join public.places p on p.id = pe.place_id
  where pe.archived_at is null;

create view public.map_events with (security_invoker = true) as
  select e.id, e.code, e.title, e.location_text as subtitle, coalesce(c.name, 'Calendar') as kind,
         e.starts_at as at, coalesce(e.geom, p.geom) as geom
  from public.events e
  left join public.places p on p.id = e.place_id
  left join public.calendars c on c.id = e.calendar_id
  where e.status <> 'cancelled';

create view public.map_tasks with (security_invoker = true) as
  select t.id, t.code, t.title, p.name as subtitle, 'p' || t.priority as kind, t.due_on, p.geom
  from public.tasks t join public.places p on p.id = t.place_id
  where t.status = 'open' and t.archived_at is null;

create view public.map_meals with (security_invoker = true) as
  select m.id, m.code, coalesce(m.title, m.vendor, p.name, 'Meal') as title, p.name as subtitle,
         m.kind, m.eaten_on::timestamptz as at, p.geom
  from public.meals m join public.places p on p.id = m.place_id;

create view public.map_workouts with (security_invoker = true) as
  select w.id, w.code, initcap(w.activity_type) as title,
         to_char(w.started_at at time zone 'America/New_York', 'Mon DD') as subtitle,
         w.activity_type as kind, w.started_at as at, w.distance_m, w.route as geom
  from public.workouts w where w.route is not null;

create view public.map_trips with (security_invoker = true) as
  select tr.id, tr.code, tr.name as title, tr.destination as subtitle, tr.status as kind,
         tr.starts_on::timestamptz as at, tr.geom
  from public.trips tr where tr.archived_at is null;

create view public.map_listings with (security_invoker = true) as
  select l.id, l.code, l.title, to_char(l.rent_cents / 100.0, 'FM$999,990') || '/mo' as subtitle,
         l.status as kind, l.rent_cents, l.geom
  from public.listings l where l.archived_at is null;

create view public.map_flights with (security_invoker = true) as
  select f.id, f.code, coalesce(f.location_name, 'Flight') as title, f.purpose as subtitle,
         'flight'::text as kind, f.flown_on::timestamptz as at, f.geom
  from public.flights f;

-- Layer catalog seed (reference data).
insert into public.map_layers (key, title, group_name, module, geometry_type, entity, style, default_visible, time_aware, sort) values
  ('track',    'Route',                'Your day',         'map',     'line',    null,          '{"color":"#D7FF3D"}', true,  true,  10),
  ('visits',   'Stops',                'Your day',         'map',     'point',   'visit',       '{"color":"#F2F5EA","icon":"stop"}', true,  true,  20),
  ('spending', 'Purchases',            'Money',            'money',   'point',   'transaction', '{"color":"#EF7A52","icon":"dollar"}', false, true,  30),
  ('places',   'Saved places',         'Places & people',  'places',  'point',   'place',       '{"color":"#8FB4E8","icon":"pin"}', true,  false, 40),
  ('people',   'People',               'Places & people',  'people',  'point',   'person',      '{"color":"#C9A7F5","icon":"person"}', false, false, 50),
  ('zones',    'Zones',                'Places & people',  'places',  'polygon', 'zone',        '{"color":"#8FB4E8"}', false, false, 60),
  ('things',   'Things',               'Things',           'things',  'point',   'thing',       '{"color":"#E9B35C","icon":"box"}', false, false, 70),
  ('tasks',    'Tasks with a place',   'Plan',             'plan',    'point',   'task',        '{"color":"#D7FF3D","icon":"check"}', false, false, 80),
  ('events',   'Calendar events',      'Plan',             'plan',    'point',   'event',       '{"color":"#7FD6C2","icon":"calendar"}', false, true,  90),
  ('workouts', 'Workout routes',       'Body',             'body',    'line',    'workout',     '{"color":"#FF8FA3"}', false, true,  100),
  ('meals',    'Meals out',            'Kitchen',          'kitchen', 'point',   'meal',        '{"color":"#F5C26B","icon":"fork"}', false, true,  110),
  ('trips',    'Trips',                'Travel',           'more',    'point',   'trip',        '{"color":"#7FB2FF","icon":"plane"}', false, false, 120),
  ('listings', 'Apartment listings',   'Travel',           'more',    'point',   'listing',     '{"color":"#B5E48C","icon":"home"}', false, false, 130),
  ('flights',  'Drone flights',        'Travel',           'more',    'point',   'flight',      '{"color":"#9AD0F5","icon":"drone"}', false, true,  140);

-- Feature service: GeoJSON FeatureCollection for one layer, optional bbox + time window.
-- security invoker: RLS of the caller applies through the security_invoker views.
create or replace function public.layer_geojson(
  p_layer text,
  p_bbox double precision[] default null,      -- [west, south, east, north]
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 5000
) returns jsonb
language plpgsql stable set search_path = public, extensions as $$
declare
  lyr public.map_layers;
  sql text;
  result jsonb;
begin
  select * into lyr from public.map_layers where key = p_layer;
  if not found then raise exception 'unknown layer %', p_layer using errcode = '22023'; end if;
  if to_regclass('public.map_' || lyr.key) is null then raise exception 'layer % has no view', p_layer; end if;

  sql := format('select t.* from public.%I t where t.geom is not null', 'map_' || lyr.key);
  if p_bbox is not null then
    if array_length(p_bbox, 1) <> 4 then raise exception 'bbox needs 4 numbers'; end if;
    sql := sql || format(' and t.geom && st_makeenvelope(%s, %s, %s, %s, 4326)',
                         p_bbox[1], p_bbox[2], p_bbox[3], p_bbox[4]);
  end if;
  if lyr.time_aware and p_from is not null then sql := sql || format(' and t.at >= %L', p_from); end if;
  if lyr.time_aware and p_to is not null then sql := sql || format(' and t.at < %L', p_to); end if;
  sql := sql || format(' limit %s', least(greatest(coalesce(p_limit, 5000), 1), 20000));

  execute format($q$
    select jsonb_build_object('type', 'FeatureCollection', 'layer', %L, 'features', coalesce(jsonb_agg(
      jsonb_build_object('type', 'Feature', 'id', f.id,
        'geometry', st_asgeojson(f.geom, 6)::jsonb,
        'properties', to_jsonb(f) - 'geom')), '[]'::jsonb))
    from (%s) f $q$, lyr.key, sql) into result;
  return result;
end $$;
revoke all on function public.layer_geojson(text, double precision[], timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.layer_geojson(text, double precision[], timestamptz, timestamptz, integer) to authenticated;

-- ───────────── Search ─────────────
create view public.v_search with (security_invoker = true) as
  select 'place'::public.entity_type as entity, id, code, name as title, address as subtitle, 'places' as module, extensions.st_y(geom) as lat, extensions.st_x(geom) as lng, updated_at from public.places where archived_at is null
  union all select 'thing', th.id, th.code, th.name, concat_ws(' · ', th.brand, th.model), 'things', extensions.st_y(coalesce(th.geom, p.geom)), extensions.st_x(coalesce(th.geom, p.geom)), th.updated_at from public.things th left join public.places p on p.id = th.place_id where th.archived_at is null
  union all select 'person', pe.id, pe.code, pe.name, pe.relationship, 'people', extensions.st_y(p.geom), extensions.st_x(p.geom), pe.updated_at from public.people pe left join public.places p on p.id = pe.place_id where pe.archived_at is null
  union all select 'task', t.id, t.code, t.title, t.status, 'plan', extensions.st_y(p.geom), extensions.st_x(p.geom), t.updated_at from public.tasks t left join public.places p on p.id = t.place_id where t.archived_at is null
  union all select 'project', id, code, title, status, 'plan', null, null, updated_at from public.projects where archived_at is null
  union all select 'event', e.id, e.code, e.title, e.location_text, 'plan', extensions.st_y(coalesce(e.geom, p.geom)), extensions.st_x(coalesce(e.geom, p.geom)), e.updated_at from public.events e left join public.places p on p.id = e.place_id
  union all select 'transaction', t.id, t.code, coalesce(t.merchant, t.description), to_char(t.posted_on, 'Mon DD, YYYY'), 'money', extensions.st_y(coalesce(t.geom, p.geom)), extensions.st_x(coalesce(t.geom, p.geom)), t.updated_at from public.transactions t left join public.places p on p.id = t.place_id where t.removed_at is null
  union all select 'account', id, code, name, institution, 'money', null, null, updated_at from public.accounts where archived_at is null
  union all select 'recurring', id, code, name, kind, 'money', null, null, updated_at from public.recurring where archived_at is null
  union all select 'document', id, code, name, kind, 'docs', null, null, updated_at from public.documents where archived_at is null
  union all select 'recipe', id, code, name, cuisine, 'kitchen', null, null, updated_at from public.recipes where archived_at is null
  union all select 'trip', id, code, name, destination, 'more', extensions.st_y(geom), extensions.st_x(geom), updated_at from public.trips where archived_at is null
  union all select 'listing', id, code, title, address, 'more', extensions.st_y(geom), extensions.st_x(geom), updated_at from public.listings where archived_at is null;

-- Ranked search across everything (title trigram similarity, then prefix/contains).
create or replace function public.search_all(q text, lim integer default 30)
returns setof public.v_search
language sql stable set search_path = public, extensions as $$
  select s.* from public.v_search s
  where length(trim(q)) > 0
    and (s.title ilike '%' || q || '%' or s.code ilike q || '%' or s.subtitle ilike '%' || q || '%'
         or similarity(s.title, q) > 0.3)
  order by (s.code ilike q || '%') desc, (s.title ilike q || '%') desc, similarity(s.title, q) desc, s.updated_at desc
  limit least(greatest(lim, 1), 100)
$$;
revoke all on function public.search_all(text, integer) from public, anon;
grant execute on function public.search_all(text, integer) to authenticated;

-- ───────────── Money read view ─────────────
-- Budget lines vs actual spending in each period (planned and actual side by side).
create view public.v_budget_progress with (security_invoker = true) as
  select bp.id as period_id, bp.code as period_code, bp.starts_on, bp.ends_on,
         c.id as category_id, c.code as category_code, c.name as category, c.kind,
         bl.planned_cents, bl.carried_in_cents,
         coalesce(s.spent_cents, 0) as spent_cents,
         bl.planned_cents + bl.carried_in_cents - coalesce(s.spent_cents, 0) as remaining_cents
  from public.budget_lines bl
  join public.budget_periods bp on bp.id = bl.period_id
  join public.categories c on c.id = bl.category_id
  left join lateral (
    select -sum(t.amount_cents) as spent_cents
    from public.transactions t
    left join public.accounts a on a.id = t.account_id
    where t.category_id = bl.category_id
      and t.posted_on between bp.starts_on and bp.ends_on
      and t.removed_at is null and not t.exclude_from_budget
      and coalesce(a.include_in_budget, true)
  ) s on true;
