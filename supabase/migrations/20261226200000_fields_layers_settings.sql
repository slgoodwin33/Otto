-- Fields, layer sources, imported GIS files, app settings (Samuel's yes, Dec 26: "Yes, all five"; K–O in
-- docs/proposals/admin-fields-layers-3d.md). Additive only: nothing is dropped, renamed or deleted.
--
-- K  fields: one row per field, keyed by where its value is stored (the layout path, e.g. vehicle.specs.engine.horsepower).
--    Its type, unit, digits and choices live only here. Layouts keep the path, plus a label only where they caption the
--    field differently in context ("Spent" for task.details.cost_cents in a Repair). Seeded from the stored layouts.
-- L  layer_sources: what a layer is (Otto table, imported file, outside service), seeded from next/js/sources.js
--    (tools/layer-sources-sql.mjs; the code copy stays as the fallback, like layouts.js). Stored: everything but the code functions.
-- M  map_sets.source_key → layer_sources.key (map_sets.sort already exists).
-- N  gis_features (an imported GIS file's features) + private Storage bucket "gis" for the original files.
-- O  app_settings (key → jsonb), owner-only: settings that follow Samuel between devices (first: the Google Maps browser key).

-- ───────────── K. fields ─────────────
create table if not exists public.fields (
  id bigint generated always as identity primary key,
  key text not null unique,                    -- where the value is stored: asset.color, vehicle.specs.engine.horsepower, task.details.cost_cents
  label text not null,
  type text not null default 'text' check (type in ('text', 'note', 'int', 'num', 'year', 'date', 'bool', 'choice', 'usd', 'cents',
    'url', 'email', 'phone', 'list', 'records', 'record', 'photo', 'file', 'location', 'calc')),
  unit text,
  digits int check (digits between 0 and 6),
  options jsonb not null default '{}'::jsonb,  -- values (choice), cols (records), target (record), formula (calc)
  scope text not null check (scope in ('record', 'asset_class', 'asset_type', 'activity')),
  entity text,                                 -- scope record: asset, task, person…
  asset_class_id bigint references public.asset_classes (id),
  asset_type_id bigint references public.asset_types (id),
  activity_id bigint references public.activities (id),
  required boolean not null default false,
  hidden boolean not null default false,
  help text,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fields_scope_target check (
    (scope = 'record' and entity is not null) or (scope = 'asset_class' and asset_class_id is not null)
    or (scope = 'asset_type' and asset_type_id is not null) or (scope = 'activity' and activity_id is not null))
);
comment on table public.fields is 'One row per field (Admin › Structure): label, type, unit, choices. Layouts name fields by key (the storage path).';
create index if not exists fields_asset_class_idx on public.fields (asset_class_id);
create index if not exists fields_asset_type_idx on public.fields (asset_type_id);
create index if not exists fields_activity_idx on public.fields (activity_id);

-- ───────────── L. layer_sources ─────────────
create table if not exists public.layer_sources (
  id bigint generated always as identity primary key,
  key text not null unique,                    -- tasks, assets, … or gis-<n> for an imported file
  label text not null,
  folder text,                                 -- the Add layer group: Assets, Plan, Money, Places…
  kind text not null default 'table' check (kind in ('table', 'gis', 'xyz', 'wms', 'arcgis', 'geojson')),
  definition jsonb not null default '{}'::jsonb,  -- table, select, title, order, lat/lng or geojson, fields, popup, labels…
  url text,                                    -- outside services
  spatial boolean not null default true,
  min_zoom numeric check (min_zoom between 0 and 24),
  max_zoom numeric check (max_zoom between 0 and 24),
  hidden boolean not null default false,
  sort int not null default 0,
  import_batch_id bigint references public.import_batches (id),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.layer_sources is 'What each layer is and where its data comes from (Admin › Layers). The app''s js/sources.js is the fallback.';

-- ───────────── M. map_sets.source_key ─────────────
alter table public.map_sets add column if not exists source_key text references public.layer_sources (key) on update cascade;
create index if not exists map_sets_source_key_idx on public.map_sets (source_key);

-- ───────────── N. gis_features + bucket gis ─────────────
create table if not exists public.gis_features (
  id bigint generated always as identity primary key,
  layer_key text not null references public.layer_sources (key) on update cascade,
  geojson jsonb not null,                      -- the geometry as GeoJSON (what the map draws)
  geom extensions.geometry generated always as (extensions.st_setsrid(extensions.st_geomfromgeojson(geojson::text), 4326)) stored,
  properties jsonb not null default '{}'::jsonb,
  import_batch_id bigint references public.import_batches (id),
  created_at timestamptz not null default now()
);
comment on table public.gis_features is 'Features of an imported GIS file (a layer_sources row of kind gis). Import Undo removes only its batch.';
create index if not exists gis_features_layer_idx on public.gis_features (layer_key);
create index if not exists gis_features_batch_idx on public.gis_features (import_batch_id);
create index if not exists gis_features_geom_idx on public.gis_features using gist (geom);

insert into storage.buckets (id, name, public, file_size_limit)
values ('gis', 'gis', false, 104857600)        -- original GIS files, 100 MB each
on conflict (id) do nothing;

-- ───────────── O. app_settings ─────────────
create table if not exists public.app_settings (
  id bigint generated always as identity primary key,
  key text not null unique,
  value jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.app_settings is 'Settings that follow Samuel between devices (Admin › Settings), e.g. google_maps_key: a browser key limited to Otto''s address.';

-- ───────────── RLS: owner-only, copied from zones; storage policies copied from models ─────────────
alter table public.fields enable row level security;
alter table public.layer_sources enable row level security;
alter table public.gis_features enable row level security;
alter table public.app_settings enable row level security;
do $$
declare q text; t text; p record; expr text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.zones'::regclass and polcmd in ('*', 'r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  foreach t in array array['fields', 'layer_sources', 'gis_features', 'app_settings'] loop
    if not exists (select 1 from pg_policy where polrelid = ('public.' || t)::regclass and polname = t || '_owner_all') then
      execute format('create policy %I on public.%I for all to authenticated using (%s) with check (%s)', t || '_owner_all', t, q, q);
    end if;
  end loop;
  for p in select policyname, cmd, qual, with_check from pg_policies
           where schemaname = 'storage' and tablename = 'objects' and policyname like 'models_owner_%'
  loop
    if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = replace(p.policyname, 'models', 'gis')) then continue; end if;
    expr := replace(coalesce(p.qual, p.with_check), '''models''::text', '''gis''::text');
    if expr = coalesce(p.qual, p.with_check) then raise exception 'could not adapt %', p.policyname; end if;
    if p.cmd = 'INSERT' then
      execute format('create policy %I on storage.objects for insert with check (%s)', replace(p.policyname, 'models', 'gis'), expr);
    else
      execute format('create policy %I on storage.objects for %s using (%s)', replace(p.policyname, 'models', 'gis'), lower(p.cmd), expr);
    end if;
  end loop;
end $$;
revoke all on public.fields, public.layer_sources, public.gis_features, public.app_settings from anon;
grant select, insert, update on public.fields, public.layer_sources, public.app_settings to authenticated;
grant select, insert, update, delete on public.gis_features to authenticated;   -- Import Undo removes its own batch's features

-- History: fields and layer sources join the change log (app_settings stays out of it: it can hold a key)
do $$
declare t text;
begin
  foreach t in array array['fields', 'layer_sources'] loop
    if not exists (select 1 from pg_trigger where tgname = t || '_log_change') then
      execute format('create trigger %I after insert or update on public.%I for each row execute function public.log_change()', t || '_log_change', t);
    end if;
  end loop;
end $$;

insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('fields', 'home', 'Every field: label, type, unit, choices; keyed by where the value is stored', 'canonical', 'Admin › Structure; layouts name fields by key'),
  ('layer_sources', 'home', 'What each map layer is and where its data comes from', 'canonical', 'Admin › Layers; js/sources.js is the fallback'),
  ('gis_features', 'home', 'Features of imported GIS files (GeoJSON geometry + properties)', 'canonical', 'Original files in private bucket gis'),
  ('app_settings', 'home', 'Settings that follow Samuel between devices', 'canonical', 'Admin › Settings')
on conflict (table_name) do nothing;

-- (L seed and M backfill are at the end of this file)
-- ───────────── K seed: fields from the stored layouts (first use wins: classes, then types, then activities) ─────────────
with uses as (
  select 1 src, c.sort o1, c.name o2, s.i si, f.i fi, f.fd, c.id class_id, null::bigint type_id, null::bigint act_id
    from public.asset_classes c, jsonb_array_elements(c.layout -> 'sections') with ordinality s(sec, i), jsonb_array_elements(s.sec -> 'fields') with ordinality f(fd, i)
   where c.layout is not null
  union all
  select 2, 0, t.name, s.i, f.i, f.fd, g.class_id, t.id, null
    from public.asset_types t join public.asset_groups g on g.id = t.group_id, jsonb_array_elements(t.layout -> 'sections') with ordinality s(sec, i), jsonb_array_elements(s.sec -> 'fields') with ordinality f(fd, i)
   where t.layout is not null
  union all
  select 3, a.sort, a.name, s.i, f.i, f.fd, null, null, a.id
    from public.activities a, jsonb_array_elements(a.layout -> 'sections') with ordinality s(sec, i), jsonb_array_elements(s.sec -> 'fields') with ordinality f(fd, i)
   where a.layout is not null
), firsts as (
  select distinct on (fd ->> 'path') * , row_number() over (order by src, o1, o2, si, fi) n
    from uses where fd ->> 'path' is not null order by fd ->> 'path', src, o1, o2, si, fi
)
insert into public.fields (key, label, type, unit, digits, options, scope, entity, asset_class_id, asset_type_id, activity_id, sort)
select fd ->> 'path', coalesce(fd ->> 'label', fd ->> 'path'), coalesce(fd ->> 'type', 'text'), fd ->> 'unit', (fd ->> 'digits')::int,
       jsonb_strip_nulls(jsonb_build_object('values', fd -> 'values', 'cols', fd -> 'cols')),
       sc.scope, sc.entity,
       case when sc.scope = 'asset_class' then class_id end, case when sc.scope = 'asset_type' then type_id end,
       case when sc.scope = 'activity' then act_id end, n::int
  from firsts,
  lateral (select case
      when fd ->> 'path' ~ '^asset\.attributes\.' then case when type_id is not null then 'asset_type' else 'asset_class' end
      when fd ->> 'path' ~ '^asset\.' then 'record'
      when fd ->> 'path' ~ '^task\.details\.' then 'activity'
      when fd ->> 'path' ~ '^task\.' then 'record'
      when type_id is not null then 'asset_type'
      when class_id is not null then 'asset_class'
      else 'record' end scope,
    case when fd ->> 'path' ~ '^asset\.(?!attributes\.)' then 'asset' when fd ->> 'path' ~ '^task\.(?!details\.)' then 'task' end entity) sc
  -- a car field first met in an activity's "From the car" section is left to the next statement (the Vehicle class's)
  where not (sc.scope = 'record' and sc.entity is null)
on conflict (key) do nothing;
-- side-table fields met only in an activity (vehicle.* in "From the car") belong to the class with that side table
insert into public.fields (key, label, type, unit, digits, options, scope, asset_class_id, sort)
select distinct on (fd ->> 'path') fd ->> 'path', coalesce(fd ->> 'label', fd ->> 'path'), coalesce(fd ->> 'type', 'text'), fd ->> 'unit', (fd ->> 'digits')::int,
       jsonb_strip_nulls(jsonb_build_object('values', fd -> 'values', 'cols', fd -> 'cols')), 'asset_class', c.id, 10000
  from public.activities a, jsonb_array_elements(a.layout -> 'sections') s, jsonb_array_elements(s -> 'fields') fd,
       public.asset_classes c
 where a.layout is not null and c.side_table = 'asset_' || case split_part(fd ->> 'path', '.', 1) when 'vehicle' then 'vehicles' when 'electronics' then 'electronics'
         when 'instrument' then 'instruments' when 'clothing' then 'clothing' end
on conflict (key) do nothing;

-- Layouts now point at fields: keep each field's path, and its label only where it differs from the field's.
-- (Type, unit, digits and choices are read from fields.) Only rewrites a layout whose every field is in fields.
create or replace function pg_temp.slim_layout(l jsonb) returns jsonb language sql stable as $$
  select jsonb_set(l, '{sections}', coalesce((
    select jsonb_agg(s.sec - 'fields' || jsonb_build_object('fields', coalesce((
      select jsonb_agg(case when fd.f ? 'label' and fd.label is distinct from (fd.f ->> 'label') then jsonb_build_object('path', fd.f ->> 'path', 'label', fd.f ->> 'label')
                            else jsonb_build_object('path', fd.f ->> 'path') end order by fd.i)
        from (select f.f, f.i, (select label from public.fields where key = f.f ->> 'path') label
                from jsonb_array_elements(s.sec -> 'fields') with ordinality f(f, i)) fd), '[]'::jsonb)) order by s.i)
      from jsonb_array_elements(l -> 'sections') with ordinality s(sec, i)), '[]'::jsonb))
$$;
create or replace function pg_temp.all_known(l jsonb) returns boolean language sql stable as $$
  select not exists (select 1 from jsonb_array_elements(l -> 'sections') s, jsonb_array_elements(s -> 'fields') f
                      where not exists (select 1 from public.fields where key = f ->> 'path'))
$$;
-- each rewrite is written to change_log with the old layout, so it can be put back
with c as (update public.asset_classes n set layout = pg_temp.slim_layout(n.layout) from public.asset_classes o
            where o.id = n.id and n.layout is not null and pg_temp.all_known(n.layout) and pg_temp.slim_layout(n.layout) is distinct from n.layout
            returning n.id, o.layout old, n.layout new)
insert into public.change_log (table_name, row_id, action, changes) select 'asset_classes', id, 'update', jsonb_build_object('layout', jsonb_build_array(old, new)) from c;
with c as (update public.asset_types n set layout = pg_temp.slim_layout(n.layout) from public.asset_types o
            where o.id = n.id and n.layout is not null and pg_temp.all_known(n.layout) and pg_temp.slim_layout(n.layout) is distinct from n.layout
            returning n.id, o.layout old, n.layout new)
insert into public.change_log (table_name, row_id, action, changes) select 'asset_types', id, 'update', jsonb_build_object('layout', jsonb_build_array(old, new)) from c;
with c as (update public.activities n set layout = pg_temp.slim_layout(n.layout) from public.activities o
            where o.id = n.id and n.layout is not null and pg_temp.all_known(n.layout) and pg_temp.slim_layout(n.layout) is distinct from n.layout
            returning n.id, o.layout old, n.layout new)
insert into public.change_log (table_name, row_id, action, changes) select 'activities', id, 'update', jsonb_build_object('layout', jsonb_build_array(old, new)) from c;

-- ───────────── L seed: the 17 sources in next/js/sources.js (generated by tools/layer-sources-sql.mjs) ─────────────
insert into public.layer_sources (key, label, folder, kind, definition, spatial, sort) values
  ('assets', 'Assets', 'Assets', 'table', '{"entity":"asset","table":"v_asset_inventory","title":"item","select":"id,code,item,portfolio,asset_class,asset_group,asset_type,asset_type_id,status,brand,model,color,condition,place,estimated_value,purchase_price,acquired_date,lat,lng","order":"asset_class.asc,item.asc","lat":"lat","lng":"lng","classField":"asset_class","fields":[{"key":"item","label":"Name","type":"text"},{"key":"asset_class","label":"Asset class","type":"choice"},{"key":"asset_group","label":"Asset group","type":"choice"},{"key":"asset_type","label":"Asset type","type":"choice"},{"key":"status","label":"Status","type":"choice","values":["owned","sold","lost","disposed"]},{"key":"brand","label":"Brand","type":"text"},{"key":"model","label":"Model","type":"text"},{"key":"color","label":"Color","type":"text"},{"key":"condition","label":"Condition","type":"text"},{"key":"place","label":"Place","type":"text"},{"key":"estimated_value","label":"Estimated value","type":"num"},{"key":"acquired_date","label":"Acquired","type":"date"}],"key":"assets"}'::jsonb, true, 10),
  ('tasks', 'Tasks', 'Plan', 'table', '{"entity":"task","table":"todos","title":"title","select":"id,code,title,status,priority,due_date,category,scheduled_start,project:projects!todos_project_id_fkey(title),asset:assets(item,location_lat,location_lng),activity:activities(name)","order":"due_date.asc.nullslast,id.desc","lat":"asset.location_lat","lng":"asset.location_lng","fields":[{"key":"title","label":"Title","type":"text"},{"key":"status","label":"Status","type":"choice","values":["open","done","cancelled"]},{"key":"priority","label":"Priority","type":"choice","values":["high","medium","low"]},{"key":"due_date","label":"Due","type":"date"},{"key":"category","label":"Category","type":"choice"},{"key":"activity.name","label":"Activity","type":"choice","from":{"table":"activities","col":"name"}},{"key":"asset.item","label":"Asset","type":"choice","from":{"table":"assets","col":"item"}},{"key":"project.title","label":"Project","type":"choice","from":{"table":"projects","col":"title"}}],"key":"tasks"}'::jsonb, true, 20),
  ('transactions', 'Purchases', 'Money', 'table', '{"entity":"transaction","table":"transactions","title":"merchant","fallbackTitle":"description","select":"id,code,transaction_date,merchant,description,amount_cents,pending,location_city,location_lat,location_lon,category:transaction_categories(name),account:accounts(name)","order":"transaction_date.desc,id.desc","fixed":{"removed_at":"is.null"},"lat":"location_lat","lng":"location_lon","fields":[{"key":"merchant","label":"Merchant","type":"text"},{"key":"description","label":"Description","type":"text"},{"key":"amount_cents","label":"Amount","type":"money"},{"key":"transaction_date","label":"Date","type":"date"},{"key":"pending","label":"Pending","type":"bool"},{"key":"location_city","label":"City","type":"text"},{"key":"category.name","label":"Category","type":"choice","from":{"table":"transaction_categories","col":"name"}},{"key":"account.name","label":"Account","type":"choice","from":{"table":"accounts","col":"name"}}],"key":"transactions"}'::jsonb, true, 30),
  ('visits', 'Visits', 'Places', 'table', '{"entity":"visit","table":"v_visits","title":"place","select":"id,code,place,arrived_at,left_at,minutes,status,source,lat,lon","order":"arrived_at.desc","lat":"lat","lng":"lon","fields":[{"key":"place","label":"Place","type":"text"},{"key":"arrived_at","label":"Arrived","type":"datetime"},{"key":"minutes","label":"Minutes","type":"num"},{"key":"status","label":"Status","type":"choice"}],"key":"visits"}'::jsonb, true, 40),
  ('places', 'Places', 'Places', 'table', '{"entity":"place","table":"locations","title":"name","select":"id,code,name,address,lat,lng,radius_m","order":"name.asc","lat":"lat","lng":"lng","fields":[{"key":"name","label":"Name","type":"text"},{"key":"address","label":"Address","type":"text"}],"key":"places"}'::jsonb, true, 50),
  ('people', 'People', 'People', 'table', '{"entity":"person","table":"people","title":"name","select":"id,code,name,relationship,category,phone,phone_office,email,birthday,last_seen_on,location:locations(name,lat,lng)","order":"name.asc","lat":"location.lat","lng":"location.lng","fields":[{"key":"name","label":"Name","type":"text"},{"key":"relationship","label":"Relationship","type":"text"},{"key":"category","label":"Circle","type":"choice"},{"key":"birthday","label":"Birthday","type":"date"},{"key":"last_seen_on","label":"Last seen","type":"date"}],"key":"people"}'::jsonb, true, 60),
  ('apartments', 'Apartment listings', 'Places', 'table', '{"entity":"listing","table":"apartment_listings","title":"title","fallbackTitle":"address","select":"id,title,address,rent_cents,beds,baths,sqft,available_on,status,room_type,source,lat,lon","order":"rent_cents.asc.nullslast","lat":"lat","lng":"lon","fields":[{"key":"title","label":"Title","type":"text"},{"key":"address","label":"Address","type":"text"},{"key":"rent_cents","label":"Rent","type":"money"},{"key":"beds","label":"Beds","type":"num"},{"key":"baths","label":"Baths","type":"num"},{"key":"status","label":"Status","type":"choice"},{"key":"room_type","label":"Room type","type":"choice"},{"key":"available_on","label":"Available","type":"date"}],"key":"apartments"}'::jsonb, true, 70),
  ('trips', 'Trips', 'Places', 'table', '{"entity":"trip","table":"trips","title":"name","select":"id,name,destination,start_on,end_on,status,budget_cents,lat,lon","order":"start_on.desc.nullslast","lat":"lat","lng":"lon","fields":[{"key":"name","label":"Name","type":"text"},{"key":"destination","label":"Destination","type":"text"},{"key":"start_on","label":"From","type":"date"},{"key":"status","label":"Status","type":"choice"}],"key":"trips"}'::jsonb, true, 80),
  ('flights', 'Drone flights', 'Work', 'table', '{"entity":"flight","table":"drone_flights","title":"location_name","select":"id,flown_on,location_name,purpose,aircraft,duration_min,lat,lon","order":"flown_on.desc","lat":"lat","lng":"lon","fields":[{"key":"location_name","label":"Location","type":"text"},{"key":"purpose","label":"Purpose","type":"text"},{"key":"flown_on","label":"Flown","type":"date"},{"key":"aircraft","label":"Aircraft","type":"choice"}],"key":"flights"}'::jsonb, true, 90),
  ('zones', 'Zones', 'Places', 'table', '{"entity":"zone","table":"zones","title":"name","select":"id,code,name,notes,geojson","order":"name.asc","geojson":"geojson","fields":[{"key":"name","label":"Name","type":"text"}],"key":"zones"}'::jsonb, true, 100),
  ('bills', 'Bills', 'Money', 'table', '{"entity":"bill","table":"v_bill_status","title":"name","select":"id,code,name,amount_cents,frequency,due_day,autopay,status,next_due_on,paid_on","order":"next_due_on.asc.nullslast","fields":[{"key":"name","label":"Name","type":"text"},{"key":"amount_cents","label":"Amount","type":"money"},{"key":"frequency","label":"Every","type":"choice"},{"key":"status","label":"Status","type":"choice"},{"key":"next_due_on","label":"Next due","type":"date"},{"key":"autopay","label":"Autopay","type":"bool"}],"key":"bills"}'::jsonb, false, 110),
  ('subscriptions', 'Subscriptions', 'Money', 'table', '{"entity":"subscription","table":"subscriptions","title":"name","select":"id,name,amount_cents,cadence,next_charge_on,last_charge_on,status","order":"next_charge_on.asc.nullslast","fields":[{"key":"name","label":"Name","type":"text"},{"key":"amount_cents","label":"Amount","type":"money"},{"key":"cadence","label":"Every","type":"choice"},{"key":"status","label":"Status","type":"choice"},{"key":"next_charge_on","label":"Next charge","type":"date"}],"key":"subscriptions"}'::jsonb, false, 120),
  ('projects', 'Projects', 'Plan', 'table', '{"entity":"project","table":"projects","title":"title","select":"id,code,title,status,kind,target_date,domain_tag","order":"status.asc,target_date.asc.nullslast","fields":[{"key":"title","label":"Title","type":"text"},{"key":"status","label":"Status","type":"choice"},{"key":"kind","label":"Kind","type":"choice"},{"key":"target_date","label":"Target","type":"date"}],"key":"projects"}'::jsonb, false, 130),
  ('documents', 'Documents', 'Docs', 'table', '{"entity":"document","table":"documents","title":"name","select":"id,name,kind,issuer,issued_on,expires_on,tags,asset_id","order":"name.asc","fields":[{"key":"name","label":"Name","type":"text"},{"key":"kind","label":"Kind","type":"choice"},{"key":"issuer","label":"Issuer","type":"text"},{"key":"expires_on","label":"Expires","type":"date"}],"key":"documents"}'::jsonb, false, 140),
  ('vehicle_services', 'Vehicle services', 'Assets', 'table', '{"entity":"vehicle_service","table":"vehicle_services","title":"kind","select":"id,service_on,kind,description,odometer_miles,cost_cents,shop,next_due_on,asset:assets(item)","order":"service_on.desc","fields":[{"key":"kind","label":"Kind","type":"choice"},{"key":"service_on","label":"Date","type":"date"},{"key":"odometer_miles","label":"Odometer","type":"num"},{"key":"cost_cents","label":"Cost","type":"money"},{"key":"shop","label":"Shop","type":"text"},{"key":"asset.item","label":"Asset","type":"choice","from":{"table":"assets","col":"item"}}],"key":"vehicle_services"}'::jsonb, false, 150),
  ('aircraft', 'Live flights', 'Live', 'table', '{"entity":"aircraft","table":"aircraft_states","title":"callsign","fallbackTitle":"icao24","select":"id,icao24,callsign,origin_country,altitude_ft,speed_kt,climb_fpm,track_deg,on_ground,squawk,contact_at,lat,lon","order":"altitude_ft.desc.nullslast","lat":"lat","lng":"lon","live":true,"heading":"track_deg","limit":12000,"fields":[{"key":"callsign","label":"Callsign","type":"text"},{"key":"origin_country","label":"Country","type":"choice"},{"key":"altitude_ft","label":"Altitude (ft)","type":"num"},{"key":"speed_kt","label":"Speed (kt)","type":"num"},{"key":"climb_fpm","label":"Climb (ft/min)","type":"num"},{"key":"on_ground","label":"On the ground","type":"bool"},{"key":"squawk","label":"Squawk","type":"text"}],"key":"aircraft"}'::jsonb, true, 160),
  ('workouts', 'Workouts', 'Body', 'table', '{"entity":"workout","table":"workouts","title":"activity_type","select":"id,code,activity_type,start_time,duration_seconds,active_energy_kcal,distance_qty,distance_unit,avg_heart_rate","order":"start_time.desc","fields":[{"key":"activity_type","label":"Workout","type":"choice"},{"key":"start_time","label":"When","type":"datetime"},{"key":"duration_seconds","label":"Seconds","type":"num"}],"key":"workouts"}'::jsonb, false, 170)
on conflict (key) do nothing;

-- M backfill: each layer and work layer points at its source
update public.map_sets m set source_key = m.definition ->> 'source' where m.source_key is null and m.kind in ('layer', 'work_layer')
   and exists (select 1 from public.layer_sources s where s.key = m.definition ->> 'source');
