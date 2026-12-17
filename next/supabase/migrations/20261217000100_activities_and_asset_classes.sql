-- Otto (new database) · 0012 activity library + asset classification
-- Samuel (Dec 17): "every task gets an activity, and each activity has a default layout of
-- fields", shown as sections under the Details tab of the task's record; and a complete asset
-- inventory classified portfolio › asset group › asset type › asset › attributes.
--
-- Borrowed:
--   * ArcGIS Utility Network: Asset group › Asset type, each type with its own attribute set
--     (the vocabulary Samuel works with every day).
--   * Snipe-IT: categories with custom fieldsets (attributes defined on the type, values on the asset).
--   * Cityworks / Maximo: a work-activity library, each activity with its own custom fields
--     (Cityworks "work order templates", Maximo "job plans"), tied to the kind of asset it is done on.
--   * Notion / Airtable: one field definition format used everywhere, rendered as form sections.
--
-- The portfolio is the person: everything a user owns is their portfolio, so it is not a table.
--
-- Layout format (used by asset_types.layout and activities.layout):
--   {"sections": [{"key": "specs", "title": "Specs", "fields": [
--      {"key": "storage_gb", "label": "Storage", "type": "number", "unit": "GB"},
--      {"key": "oil", "label": "Oil", "type": "choice", "options": ["0W-20", "5W-30"], "required": true}]}]}
--   field types: text, longtext, number, money (integer cents), date, bool, choice, multichoice,
--   url, thing, person, place (the last three hold a record id).
-- Values are a flat object keyed by field key: things.attributes, tasks.fields.

-- ───────────── Layout + value checks ─────────────
create or replace function private.layout_valid(layout jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare s jsonb; f jsonb; keys text[] := '{}';
begin
  if layout is null or jsonb_typeof(layout) <> 'object' or jsonb_typeof(layout -> 'sections') is distinct from 'array' then
    return false;
  end if;
  for s in select * from jsonb_array_elements(layout -> 'sections') loop
    if jsonb_typeof(s -> 'title') is distinct from 'string' or jsonb_typeof(s -> 'fields') is distinct from 'array' then return false; end if;
    for f in select * from jsonb_array_elements(s -> 'fields') loop
      if coalesce(f ->> 'key', '') !~ '^[a-z][a-z0-9_]*$' or jsonb_typeof(f -> 'label') is distinct from 'string'
         or coalesce(f ->> 'type', '') not in ('text', 'longtext', 'number', 'money', 'date', 'bool', 'choice',
                                               'multichoice', 'url', 'thing', 'person', 'place')
         or (f ->> 'type' in ('choice', 'multichoice') and jsonb_typeof(f -> 'options') is distinct from 'array')
         or (f ->> 'key') = any (keys) then
        return false;
      end if;
      keys := keys || (f ->> 'key');
    end loop;
  end loop;
  return true;
end $$;

-- Values must use the layout's keys and types; required fields must be filled.
create or replace function private.values_match(layout jsonb, vals jsonb)
returns text language plpgsql immutable set search_path = '' as $$
declare f jsonb; v jsonb; k text; ok boolean; known text[] := '{}';
begin
  if jsonb_typeof(vals) <> 'object' then return 'values must be an object'; end if;
  for f in select x from jsonb_array_elements(coalesce(layout -> 'sections', '[]')) s,
                         jsonb_array_elements(s -> 'fields') x loop
    k := f ->> 'key';
    known := known || k;
    v := vals -> k;
    if v is null or v = 'null'::jsonb then
      if coalesce((f ->> 'required')::boolean, false) then return k || ' is required'; end if;
      continue;
    end if;
    ok := case f ->> 'type'
        when 'number' then jsonb_typeof(v) = 'number'
        when 'money' then jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric)
        when 'bool' then jsonb_typeof(v) = 'boolean'
        when 'date' then jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'
        when 'choice' then (f -> 'options') @> jsonb_build_array(v)
        when 'multichoice' then jsonb_typeof(v) = 'array' and (f -> 'options') @> v
        when 'thing' then jsonb_typeof(v) = 'number'
        when 'person' then jsonb_typeof(v) = 'number'
        when 'place' then jsonb_typeof(v) = 'number'
        else jsonb_typeof(v) = 'string'
      end;
    if not ok then
      return k || ' must be ' || (f ->> 'type');
    end if;
  end loop;
  for k in select jsonb_object_keys(vals) loop
    if not k = any (known) then return k || ' is not a field of this layout'; end if;
  end loop;
  return null;
end $$;

-- Runs as the function owner: the private schema is not visible to app users.
create or replace function private.check_layout()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not private.layout_valid(new.layout) then
    raise exception '%.layout is not a valid field layout', tg_table_name using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.layout_valid(jsonb), private.values_match(jsonb, jsonb), private.check_layout() from public;

-- ───────────── Assets: group › type ─────────────
create sequence public.asset_groups_code_seq;
create table public.asset_groups (
  id bigint generated always as identity primary key,
  code text not null default ('AG-' || lpad(nextval('public.asset_groups_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),       -- Electronics, Instruments…
  icon text,
  color text,
  sort integer not null default 0,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, name)
);
select private.own_table('public.asset_groups');

create sequence public.asset_types_code_seq;
create table public.asset_types (
  id bigint generated always as identity primary key,
  code text not null default ('AT-' || lpad(nextval('public.asset_types_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  group_id bigint not null references public.asset_groups (id) on delete restrict,
  name text not null check (length(trim(name)) between 1 and 60),       -- Laptop, Phone, Electric guitar…
  layout jsonb not null default '{"sections": []}'::jsonb,
  -- facts about the type itself, not each asset (closet: {"slot": "bottom", "warmth": 2, "wears_before_wash": 3})
  properties jsonb not null default '{}'::jsonb check (jsonb_typeof(properties) = 'object'),
  icon text,
  sort integer not null default 0,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, group_id, name)
);
create index asset_types_group_idx on public.asset_types (group_id);
select private.own_table('public.asset_types');
create trigger asset_types_layout_check before insert or update of layout on public.asset_types
  for each row execute function private.check_layout();

-- Every thing has a type (and through it a group); category/subcategory are replaced.
drop index if exists public.things_category_idx;
drop view public.map_things;
alter table public.things
  drop constraint things_category_check,
  drop column category,
  drop column subcategory,
  add column asset_type_id bigint not null references public.asset_types (id) on delete restrict;
create index things_type_idx on public.things (asset_type_id);
comment on column public.things.attributes is 'Values for the asset type''s layout, keyed by field key';

create or replace function private.check_thing_attributes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare lay jsonb; err text;
begin
  select layout into lay from public.asset_types where id = new.asset_type_id and owner_id = new.owner_id;
  if not found then raise exception 'things.asset_type_id: no such asset type' using errcode = '23503'; end if;
  err := private.values_match(lay, new.attributes);
  if err is not null then
    raise exception 'things.attributes: %', err using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.check_thing_attributes() from public;
create trigger things_attributes_check before insert or update of attributes, asset_type_id on public.things
  for each row execute function private.check_thing_attributes();

-- Closet types are asset types in the Clothing group (their slot/warmth/wash defaults go in properties).
alter table public.garments drop column type_code;
drop table public.garment_types;

-- A vehicle's brand and model are the thing's; its odometer is read from its logs.
alter table public.vehicles
  drop column make,
  drop column model,
  drop column odometer_mi,
  drop column odometer_on,
  drop column specs;
alter table public.vehicle_logs drop constraint vehicle_logs_kind_check;
alter table public.vehicle_logs add constraint vehicle_logs_kind_check
  check (kind in ('fuel', 'service', 'repair', 'inspection', 'registration', 'odometer', 'other'));

create view public.v_vehicles with (security_invoker = true) as
  select v.*, th.name, th.brand as make, th.model, o.odometer_mi, o.on_date as odometer_on
  from public.vehicles v
  join public.things th on th.id = v.thing_id
  left join lateral (
    select l.odometer_mi, l.on_date from public.vehicle_logs l
    where l.thing_id = v.thing_id and l.odometer_mi is not null
    order by l.on_date desc, l.odometer_mi desc limit 1) o on true;

-- Portfolio view: each asset with its type and group.
create view public.v_assets with (security_invoker = true) as
  select th.*, at.name as asset_type, at.code as asset_type_code, ag.id as asset_group_id,
         ag.name as asset_group, ag.code as asset_group_code, p.name as place_name
  from public.things th
  join public.asset_types at on at.id = th.asset_type_id
  join public.asset_groups ag on ag.id = at.group_id
  left join public.places p on p.id = th.place_id;

-- ───────────── Activity library ─────────────
create sequence public.activities_code_seq;
create table public.activities (
  id bigint generated always as identity primary key,
  code text not null default ('AC-' || lpad(nextval('public.activities_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  area_id bigint not null references public.life_areas (id) on delete restrict,   -- Work, School, Errands & car…
  name text not null check (length(trim(name)) between 1 and 80),               -- Oil change, Homework, Pay a bill…
  description text,
  layout jsonb not null default '{"sections": []}'::jsonb,
  asset_type_id bigint references public.asset_types (id) on delete set null,   -- done on this kind of asset
  default_priority smallint check (default_priority between 1 and 4),
  default_effort_minutes integer check (default_effort_minutes > 0),
  icon text,
  sort integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, area_id, name)
);
create index activities_area_idx on public.activities (area_id);
select private.own_table('public.activities');
create trigger activities_layout_check before insert or update of layout on public.activities
  for each row execute function private.check_layout();

-- Every task has an activity; the task's area is the activity's (no second copy on the task).
drop view public.map_tasks;
alter table public.tasks
  drop column area_id,
  add column activity_id bigint not null references public.activities (id) on delete restrict,
  add column fields jsonb not null default '{}'::jsonb;
create index tasks_activity_idx on public.tasks (activity_id);
comment on column public.tasks.fields is 'Values for the activity''s layout, keyed by field key';

create or replace function private.check_task_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare lay jsonb; err text;
begin
  select layout into lay from public.activities where id = new.activity_id and owner_id = new.owner_id;
  if not found then raise exception 'tasks.activity_id: no such activity' using errcode = '23503'; end if;
  err := private.values_match(lay, new.fields);
  if err is not null then
    raise exception 'tasks.fields: %', err using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.check_task_fields() from public;
create trigger tasks_fields_check before insert or update of fields, activity_id on public.tasks
  for each row execute function private.check_task_fields();

-- ───────────── Map layers that changed ─────────────
create view public.map_things with (security_invoker = true) as
  select th.id, th.code, th.name as title,
         concat_ws(' · ', at.name, nullif(th.brand, ''), nullif(th.model, ''), p.name) as subtitle,
         ag.name as kind, th.status, th.estimated_value_cents,
         coalesce(th.geom, p.geom) as geom
  from public.things th
  join public.asset_types at on at.id = th.asset_type_id
  join public.asset_groups ag on ag.id = at.group_id
  left join public.places p on p.id = th.place_id
  where th.archived_at is null and th.status not in ('sold', 'gone');

-- Open tasks sit at their place, else at the asset they are about.
create view public.map_tasks with (security_invoker = true) as
  select t.id, t.code, t.title, concat_ws(' · ', a.name, coalesce(p.name, th.name)) as subtitle,
         ar.name as kind, t.priority, t.due_on,
         coalesce(p.geom, th.geom, tp.geom) as geom
  from public.tasks t
  join public.activities a on a.id = t.activity_id
  join public.life_areas ar on ar.id = a.area_id
  left join public.places p on p.id = t.place_id
  left join public.things th on th.id = t.thing_id
  left join public.places tp on tp.id = th.place_id
  where t.status = 'open' and t.archived_at is null
    and coalesce(p.geom, th.geom, tp.geom) is not null;

update public.map_layers set title = 'Open tasks' where key = 'tasks';
update public.map_layers set title = 'Assets', group_name = 'Assets' where key = 'things';
