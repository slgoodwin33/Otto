-- Samuel's yes, Dec 28 ("yes, add all six, as designed in docs/proposals/layers-libraries-editing.md … Delete and drop nothing").
-- Additive only: nothing is dropped, renamed or deleted.
-- B1. Libraries (domains, after ArcGIS coded-value / range domains): a list of code + label shared by many fields.
-- Values are never deleted, only retired (active = false), so old records keep their label.

create table if not exists public.libraries (
  id bigint generated always as identity primary key,
  key text not null unique,                  -- feature_classes, place_types
  name text not null,
  kind text not null default 'coded' check (kind in ('coded', 'range')),
  min_value numeric,                         -- range libraries
  max_value numeric,
  description text,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'coded' or min_value is not null or max_value is not null)
);

create table if not exists public.library_values (
  id bigint generated always as identity primary key,
  library_id bigint not null references public.libraries (id),
  code text not null,                        -- what a record stores; never changes
  label text not null,                       -- what he sees; renaming it renames it everywhere
  sort int not null default 0,
  active boolean not null default true,      -- retired instead of deleted
  color text,
  icon text,
  parent_id bigint references public.library_values (id),   -- sub-lists (Land › Parcels)
  asset_class_id bigint references public.asset_classes (id), -- Feature classes: the asset class this value is
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (library_id, code)
);
create index if not exists library_values_library on public.library_values (library_id, sort);

do $$
declare q text; t text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.zones'::regclass and polcmd in ('*', 'r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  foreach t in array array['libraries', 'library_values'] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_policy where polrelid = ('public.' || t)::regclass and polname = t || '_owner_all') then
      execute format('create policy %I on public.%I for all to authenticated using (%s) with check (%s)', t || '_owner_all', t, q, q);
    end if;
    if not exists (select 1 from pg_trigger where tgname = t || '_log_change') then
      execute format('create trigger %I after insert or update on public.%I for each row execute function public.log_change()', t || '_log_change', t);
    end if;
  end loop;
end $$;
revoke all on public.libraries, public.library_values from anon;
grant select, insert, update on public.libraries, public.library_values to authenticated;   -- no delete: retire instead

insert into public.libraries (key, name, kind, description, sort) values
  ('feature_classes', 'Feature classes', 'coded', 'What every asset and layer is: the asset classes, plus layer types for what isn''t owned', 0),
  ('place_types', 'Place types', 'coded', 'What a place in My places is (Landmarks are places of these types)', 1)
on conflict (key) do nothing;

-- Feature classes: the 9 asset classes, each linked to its asset_classes row
insert into public.library_values (library_id, code, label, sort, asset_class_id)
select l.id, lower(regexp_replace(c.name, '[^A-Za-z0-9]+', '_', 'g')), c.name, c.sort, c.id
from public.asset_classes c, public.libraries l where l.key = 'feature_classes'
on conflict (library_id, code) do nothing;

-- … and layer types for what isn't an asset (Land › Parcels, Land › Boundaries)
insert into public.library_values (library_id, code, label, sort)
select l.id, v.code, v.label, v.sort from public.libraries l,
  (values ('land', 'Land', 100), ('landmarks', 'Landmarks', 110), ('historic', 'Historic', 120),
          ('trails_roads', 'Trails and roads', 130), ('water', 'Water', 140), ('imported', 'Imported', 150)) v(code, label, sort)
where l.key = 'feature_classes'
on conflict (library_id, code) do nothing;
insert into public.library_values (library_id, code, label, sort, parent_id)
select l.id, v.code, v.label, v.sort, p.id from public.libraries l
  join public.library_values p on p.library_id = l.id and p.code = 'land',
  (values ('parcels', 'Parcels', 101), ('boundaries', 'Boundaries', 102)) v(code, label, sort)
where l.key = 'feature_classes'
on conflict (library_id, code) do nothing;

insert into public.library_values (library_id, code, label, sort)
select l.id, v.code, v.label, v.sort from public.libraries l,
  (values ('home', 'Home', 0), ('family', 'Family', 1), ('friends', 'Friends', 2), ('work', 'Work', 3), ('landmark', 'Landmark', 4),
          ('historic_site', 'Historic site', 5), ('trailhead', 'Trailhead', 6), ('favourite', 'Favourite', 7)) v(code, label, sort)
where l.key = 'place_types'
on conflict (library_id, code) do nothing;

insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('libraries', 'home', 'Libraries (domains): managed lists that fields and layers use', 'canonical', 'Admin › Libraries'),
  ('library_values', 'home', 'The values of each library: code (stored), label (shown), retired instead of deleted', 'canonical', 'Admin › Libraries')
on conflict (table_name) do nothing;
