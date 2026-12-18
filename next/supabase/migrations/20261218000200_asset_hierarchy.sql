-- Otto (new database) · 0016 asset hierarchy, ISO 55001 style (Samuel's review, Dec 18)
-- Portfolio > Asset class > Asset group > Asset, e.g. Water > Hydrants > (group) > one hydrant,
-- or Personal > Electronics > Laptops > his MacBook.
-- The two middle levels already exist; their tables keep their names (renaming would ripple through
-- every view, function and the data migration), only what the app calls them changes:
--   asset_groups (AG-) = Asset class   ·   asset_types (AT-) = Asset group   ·   things (TH-) = Asset
-- New here: portfolios (PF-), the top level, and asset_groups.portfolio_id.
-- Borrowed: ISO 55000/55001 asset portfolio terms; Esri/Cityworks asset class → asset type layer pattern.

create sequence public.portfolios_code_seq;
create table public.portfolios (
  id bigint generated always as identity primary key,
  code text not null default ('PF-' || lpad(nextval('public.portfolios_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),       -- Personal, Home, Water…
  description text,
  sort integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, name)
);
select private.own_table('public.portfolios');

alter table public.asset_groups add column portfolio_id bigint references public.portfolios (id) on delete set null;
create index asset_groups_portfolio_idx on public.asset_groups (portfolio_id);
comment on table public.asset_groups is 'Asset class (Portfolio > Asset class > Asset group > Asset). Code AG-.';
comment on table public.asset_types is 'Asset group (Portfolio > Asset class > Asset group > Asset): holds the attribute layout. Code AT-.';
comment on table public.portfolios is 'Asset portfolio, the top of the asset hierarchy. Code PF-.';

-- The map serves every asset once; the layer panel shows one layer per asset group, grouped by class.
create or replace view public.map_things with (security_invoker = true) as
  select th.id, th.code, th.name as title,
         concat_ws(' · ', at.name, nullif(th.brand, ''), nullif(th.model, ''), p.name) as subtitle,
         ag.name as kind, th.status, th.estimated_value_cents,
         coalesce(th.geom, p.geom) as geom,
         ag.id as asset_class_id, ag.name as asset_class, at.id as asset_group_id, at.name as asset_group, pf.name as portfolio
  from public.things th
  join public.asset_types at on at.id = th.asset_type_id
  join public.asset_groups ag on ag.id = at.group_id
  left join public.portfolios pf on pf.id = ag.portfolio_id
  left join public.places p on p.id = th.place_id
  where th.archived_at is null and th.status not in ('sold', 'gone');

-- Layer catalog follows the new modules (Body → Health; Places tab removed, its pages live under More).
update public.map_layers set module = 'health', group_name = 'Health' where module = 'body';
update public.map_layers set module = 'more' where module = 'places';
update public.map_layers set group_name = 'Places' where group_name = 'Places & people';
update public.map_layers set group_name = 'People' where key = 'people';
