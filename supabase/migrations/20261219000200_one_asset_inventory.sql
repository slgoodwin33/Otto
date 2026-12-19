-- One asset inventory (Samuel, Dec 19): everything he owns lives in `assets`, classified
-- Portfolio › Asset class › Asset group › Asset type, with one side table per type family for its own fields
-- (asset_clothing, asset_vehicles, asset_electronics, asset_instruments) and a flattened view per family so each
-- reads like a GIS layer (all attributes on one row).
--   1. wardrobe_items → assets (class Clothing) + asset_clothing
--   2. vehicles (the Jetta) merged into the existing Jetta asset AS-00001; vehicle fields in asset_vehicles;
--      vehicle_services, fuel_logs (and documents) get asset_id, pointing at that asset
--   3. pantry_items and gifts are not touched
-- Additive only. Nothing is dropped, renamed or deleted. wardrobe_items, clothing_types and vehicles stay in place
-- until Samuel has checked the move; until then triggers copy any change made through them (old screens, Otto chat,
-- receipts) into the inventory, so nothing he adds is lost. Dropping them is a separate step he approves.
-- Run AFTER 20261219000100_backup_before_new_otto.sql. Policies copy the owner check from gifts_owner_all.

-- ───────────── helpers ─────────────
create or replace function pg_temp.private_owner_policy(p_table regclass) returns void language plpgsql as $$
declare q text;
begin
  select qual into q from pg_policies where schemaname = 'public' and tablename = 'gifts' and policyname = 'gifts_owner_all';
  if q is null then raise exception 'owner policy to copy was not found'; end if;
  execute format('alter table %s enable row level security', p_table);
  execute format('create policy %I on %s for all using (%s) with check (%s)', replace(p_table::text, 'public.', '') || '_owner_all', p_table, q, q);
  execute format('grant select, insert, update, delete on %s to authenticated', p_table);
end $$;

-- ───────────── 1. classification ─────────────
create table public.asset_portfolios (
  id bigint generated always as identity primary key,
  code text unique, name text not null unique, description text, sort smallint not null default 100,
  created_at timestamptz not null default now());
create table public.asset_classes (
  id bigint generated always as identity primary key,
  code text unique, portfolio_id bigint not null references public.asset_portfolios (id),
  name text not null, side_table text,            -- the type family's side table, e.g. asset_clothing
  color text, sort smallint not null default 100, created_at timestamptz not null default now(),
  unique (portfolio_id, name));
create table public.asset_groups (
  id bigint generated always as identity primary key,
  code text unique, class_id bigint not null references public.asset_classes (id),
  name text not null, sort smallint not null default 100, created_at timestamptz not null default now(),
  unique (class_id, name));
create table public.asset_types (
  id bigint generated always as identity primary key,
  code text unique, group_id bigint not null references public.asset_groups (id),
  name text not null, legacy_code text unique,     -- clothing_types.code for clothing types
  defaults jsonb not null default '{}'::jsonb,     -- e.g. {"warmth":2,"wears_before_wash":1}
  sort smallint not null default 100, created_at timestamptz not null default now(),
  unique (group_id, name));
create sequence public.asset_portfolios_code_seq; create sequence public.asset_classes_code_seq;
create sequence public.asset_groups_code_seq; create sequence public.asset_types_code_seq;
alter table public.asset_portfolios alter column code set default ('PF-' || lpad(nextval('public.asset_portfolios_code_seq')::text, 5, '0'));
alter table public.asset_classes alter column code set default ('CL-' || lpad(nextval('public.asset_classes_code_seq')::text, 5, '0'));
alter table public.asset_groups alter column code set default ('GP-' || lpad(nextval('public.asset_groups_code_seq')::text, 5, '0'));
alter table public.asset_types alter column code set default ('TY-' || lpad(nextval('public.asset_types_code_seq')::text, 5, '0'));
grant usage on sequence public.asset_portfolios_code_seq, public.asset_classes_code_seq, public.asset_groups_code_seq, public.asset_types_code_seq to authenticated;
select pg_temp.private_owner_policy('public.asset_portfolios'); select pg_temp.private_owner_policy('public.asset_classes');
select pg_temp.private_owner_policy('public.asset_groups'); select pg_temp.private_owner_policy('public.asset_types');

alter table public.assets add column asset_type_id bigint references public.asset_types (id);
create index assets_asset_type_idx on public.assets (asset_type_id);

-- Seed: one portfolio, a class per existing category (+ Clothing), groups from sub_category, types.
insert into public.asset_portfolios (name, description, sort) values ('Personal', 'Everything Samuel owns', 10);
insert into public.asset_classes (portfolio_id, name, side_table, sort)
select p.id, c.name, c.side, c.sort from public.asset_portfolios p,
  (values ('Vehicle', 'asset_vehicles', 10), ('Electronics', 'asset_electronics', 20), ('Musical Instrument', 'asset_instruments', 30),
          ('Clothing', 'asset_clothing', 40), ('Accessory', null, 50), ('Jewelry', null, 60), ('Furniture', null, 70), ('Sporting Goods', null, 80)) c(name, side, sort)
where p.name = 'Personal';
insert into public.asset_classes (portfolio_id, name, sort)   -- any other category already in use
select p.id, a.category, 90 from public.asset_portfolios p, (select distinct category from public.assets where category is not null) a
where p.name = 'Personal' and not exists (select 1 from public.asset_classes c where c.name = a.category);

-- groups and types for existing (non-clothing) assets: group = sub_category, one type per group of the same name
insert into public.asset_groups (class_id, name)
select c.id, g.group_name from (
  select distinct a.category as class_name,
    coalesce(a.sub_category, case a.category when 'Vehicle' then 'Cars' when 'Accessory' then 'Other accessories'
                                             when 'Musical Instrument' then 'Other instruments' else 'Other' end) as group_name
  from public.assets a where a.category is not null) g
join public.asset_classes c on c.name = g.class_name;
insert into public.asset_types (group_id, name)
select g.id, case when c.name = 'Vehicle' and g.name = 'Cars' then 'Passenger car' else g.name end
from public.asset_groups g join public.asset_classes c on c.id = g.class_id where c.name <> 'Clothing';

-- clothing: group = clothing_types.category, type = each clothing type (all 67, so new items can use them)
insert into public.asset_groups (class_id, name, sort)
select c.id, x.name, x.sort from public.asset_classes c,
  (values ('top', 'Tops', 10), ('layer', 'Layers', 20), ('outerwear', 'Outerwear', 30), ('bottom', 'Bottoms', 40), ('shoes', 'Shoes', 50),
          ('accessory', 'Accessories', 60), ('basics', 'Basics', 70), ('sleep_lounge', 'Sleep & lounge', 80), ('swim', 'Swim', 90)) x(cat, name, sort)
where c.name = 'Clothing';
insert into public.asset_types (group_id, name, legacy_code, defaults, sort)
select g.id, t.label, t.code,
  jsonb_strip_nulls(jsonb_build_object('warmth', t.default_warmth, 'wears_before_wash', t.default_wears_before_wash)), t.sort
from public.clothing_types t
join public.asset_classes c on c.name = 'Clothing'
join public.asset_groups g on g.class_id = c.id and g.name = case t.category when 'top' then 'Tops' when 'layer' then 'Layers' when 'outerwear' then 'Outerwear'
  when 'bottom' then 'Bottoms' when 'shoes' then 'Shoes' when 'accessory' then 'Accessories' when 'basics' then 'Basics'
  when 'sleep_lounge' then 'Sleep & lounge' when 'swim' then 'Swim' end;

-- classify every existing asset
update public.assets a set asset_type_id = t.id
from public.asset_types t join public.asset_groups g on g.id = t.group_id join public.asset_classes c on c.id = g.class_id
where c.name = a.category and c.name <> 'Clothing'
  and g.name = coalesce(a.sub_category, case a.category when 'Vehicle' then 'Cars' when 'Accessory' then 'Other accessories'
                                                          when 'Musical Instrument' then 'Other instruments' else 'Other' end);

-- ───────────── 2. clothing side table + move ─────────────
create table public.asset_clothing (
  id bigint generated always as identity primary key,
  asset_id bigint not null unique references public.assets (id) on delete cascade,
  wardrobe_item_id bigint unique,                 -- where it came from (wardrobe_items.id), kept until that table is dropped
  size text, fit text check (fit is null or fit in ('slim','regular','relaxed','oversized')),
  material text, sleeve_length text check (sleeve_length is null or sleeve_length in ('sleeveless','short','three_quarter','long')),
  neckline text check (neckline is null or neckline in ('crew','v_neck','collared','button_down_collar','hooded','mock','henley','quarter_zip','full_zip','scoop','other')),
  pattern text check (pattern is null or pattern in ('solid','graphic','logo','striped','plaid','check','camo','floral','colorblock','heathered','print','other')),
  secondary_color text, care text,
  formality text check (formality is null or formality in ('athletic','casual','smart_casual','business','formal')),
  season text, seasons text[] check (seasons is null or seasons <@ array['spring','summer','fall','winter']),
  warmth smallint check (warmth between 1 and 5),
  laundry_status text not null default 'clean' check (laundry_status in ('clean','worn','washing','drying')),
  wears_before_wash smallint default 1, wears_since_wash smallint default 0, last_worn_on date,
  favorite boolean not null default false, retired_reason text check (retired_reason is null or retired_reason in ('donated','sold','tossed','lost','gave_away','other')),
  store text, transaction_id bigint, retail_price_cents integer, est_value_on date, value_basis text,
  product_title text, product_url text, image_url text, stock_image_path text,
  image_choice text not null default 'stock' check (image_choice in ('stock','photo')),
  created_at timestamptz not null default now());
select pg_temp.private_owner_policy('public.asset_clothing');
comment on table public.asset_clothing is 'Clothing fields for assets of class Clothing (size, fit, laundry…). Moved from wardrobe_items on 2026-12-19.';

-- one function does the copy, used for the move now and by the bridge trigger after
create or replace function public.sync_wardrobe_item_to_asset(w public.wardrobe_items) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_asset bigint; v_type bigint; v_status text;
begin
  select id into v_type from asset_types where legacy_code = w.type_code;
  v_status := case when not coalesce(w.retired, false) then 'owned' when w.retired_reason = 'sold' then 'sold'
                   when w.retired_reason = 'lost' then 'lost' else 'disposed' end;
  select asset_id into v_asset from asset_clothing where wardrobe_item_id = w.id;
  if v_asset is null then
    insert into assets (item, category, sub_category, asset_type_id, brand, color, condition, status, notes,
                        purchase_price, estimated_value, acquired_date, created_at, domain_tag)
    values (w.name, 'Clothing', (select name from asset_types where id = v_type), v_type, w.brand, w.color, w.condition, v_status, w.notes,
            round(w.purchase_price_cents / 100.0, 2), round(w.est_value_cents / 100.0, 2), w.purchased_on, coalesce(w.created_at, now()), 'assets')
    returning id into v_asset;
  else
    update assets set item = w.name, sub_category = (select name from asset_types where id = v_type), asset_type_id = v_type,
      brand = w.brand, color = w.color, condition = w.condition, status = v_status, notes = w.notes,
      purchase_price = round(w.purchase_price_cents / 100.0, 2), estimated_value = round(w.est_value_cents / 100.0, 2), acquired_date = w.purchased_on
    where id = v_asset;
  end if;
  insert into asset_clothing (asset_id, wardrobe_item_id, size, fit, material, sleeve_length, neckline, pattern, secondary_color, care, formality,
    season, seasons, warmth, laundry_status, wears_before_wash, wears_since_wash, last_worn_on, favorite, retired_reason, store, transaction_id,
    retail_price_cents, est_value_on, value_basis, product_title, product_url, image_url, stock_image_path, image_choice, created_at)
  values (v_asset, w.id, w.size, w.fit, w.material, w.sleeve_length, w.neckline, w.pattern, w.secondary_color, w.care, w.formality,
    w.season, w.seasons, w.warmth, coalesce(w.laundry_status, 'clean'), w.wears_before_wash, w.wears_since_wash, w.last_worn_on, coalesce(w.favorite, false),
    w.retired_reason, w.store, w.transaction_id, w.retail_price_cents, w.est_value_on, w.value_basis, w.product_title, w.product_url,
    w.image_url, w.stock_image_path, coalesce(w.image_choice, 'stock'), coalesce(w.created_at, now()))
  on conflict (asset_id) do update set size = excluded.size, fit = excluded.fit, material = excluded.material, sleeve_length = excluded.sleeve_length,
    neckline = excluded.neckline, pattern = excluded.pattern, secondary_color = excluded.secondary_color, care = excluded.care, formality = excluded.formality,
    season = excluded.season, seasons = excluded.seasons, warmth = excluded.warmth, laundry_status = excluded.laundry_status,
    wears_before_wash = excluded.wears_before_wash, wears_since_wash = excluded.wears_since_wash, last_worn_on = excluded.last_worn_on,
    favorite = excluded.favorite, retired_reason = excluded.retired_reason, store = excluded.store, transaction_id = excluded.transaction_id,
    retail_price_cents = excluded.retail_price_cents, est_value_on = excluded.est_value_on, value_basis = excluded.value_basis,
    product_title = excluded.product_title, product_url = excluded.product_url, image_url = excluded.image_url,
    stock_image_path = excluded.stock_image_path, image_choice = excluded.image_choice;
  return v_asset;
end $$;
revoke all on function public.sync_wardrobe_item_to_asset(public.wardrobe_items) from public, anon, authenticated;

select public.sync_wardrobe_item_to_asset(w) from public.wardrobe_items w order by w.id;

-- ───────────── 3. vehicles folded into the Jetta asset ─────────────
-- asset_vehicles was marked deprecated (use vehicles) with a write-blocking trigger; it becomes the vehicle side table again.
-- The trigger is disabled, not dropped.
alter table public.asset_vehicles disable trigger block_writes;
update public.data_registry set status = 'canonical', use_instead = null,
  notes = concat_ws(' ', notes, '2026-12-19: canonical again; vehicle fields of an asset (vehicles folded into assets).')
where table_name = 'asset_vehicles';
alter table public.asset_vehicles
  add column if not exists plate text, add column if not exists purchased_on date, add column if not exists odometer_on date,
  add column if not exists specs jsonb, add column if not exists legacy_vehicle_id bigint unique;
create unique index if not exists asset_vehicles_asset_uq on public.asset_vehicles (asset_id);
comment on column public.asset_vehicles.mileage is 'Odometer (miles), as of odometer_on';
comment on column public.asset_vehicles.legacy_vehicle_id is 'vehicles.id this row came from (2026-12-19), kept until vehicles is dropped';

create or replace function public.sync_vehicle_to_asset(v public.vehicles) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_asset bigint;
begin
  select asset_id into v_asset from asset_vehicles where legacy_vehicle_id = v.id;
  if v_asset is null then   -- the same car already in assets (year + make/model in the name), else a new asset
    select a.id into v_asset from assets a
    where a.category = 'Vehicle' and a.item ilike '%' || coalesce(v.model, v.name) || '%' and (v.year is null or a.item like '%' || v.year || '%')
      and not exists (select 1 from asset_vehicles x where x.asset_id = a.id)
    order by a.id limit 1;
    if v_asset is null then
      insert into assets (item, category, asset_type_id, brand, notes)
      values (trim(concat_ws(' ', v.year, v.make, coalesce(v.model, v.name))), 'Vehicle',
              (select t.id from asset_types t join asset_groups g on g.id = t.group_id join asset_classes c on c.id = g.class_id
               where c.name = 'Vehicle' and t.name = 'Passenger car'), v.make, v.notes)
      returning id into v_asset;
    else
      update assets set brand = coalesce(brand, v.make),
        notes = case when v.notes is null or coalesce(notes, '') like '%' || v.notes || '%' then notes
                     else concat_ws(E'\n\n', nullif(notes, ''), v.notes) end
      where id = v_asset;
    end if;
  end if;
  insert into asset_vehicles (asset_id, legacy_vehicle_id, make, model, year, vin, mileage, plate, purchased_on, odometer_on, specs)
  values (v_asset, v.id, v.make, v.model, v.year, v.vin, v.odometer_miles, v.plate, v.purchased_on, v.odometer_on, v.specs)
  on conflict (asset_id) do update set legacy_vehicle_id = excluded.legacy_vehicle_id, make = excluded.make, model = excluded.model,
    year = excluded.year, vin = excluded.vin, mileage = excluded.mileage, plate = excluded.plate, purchased_on = excluded.purchased_on,
    odometer_on = excluded.odometer_on, specs = excluded.specs;
  return v_asset;
end $$;
revoke all on function public.sync_vehicle_to_asset(public.vehicles) from public, anon, authenticated;

select public.sync_vehicle_to_asset(v) from public.vehicles v order by v.id;

-- records that pointed at the vehicle now point at the asset (vehicle_maintenance already has asset_id)
alter table public.vehicle_services add column asset_id bigint references public.assets (id) on delete set null;
alter table public.fuel_logs add column asset_id bigint references public.assets (id) on delete set null;
alter table public.documents add column asset_id bigint references public.assets (id) on delete set null;
update public.vehicle_services s set asset_id = av.asset_id from public.asset_vehicles av where av.legacy_vehicle_id = s.vehicle_id;
update public.fuel_logs f set asset_id = av.asset_id from public.asset_vehicles av where av.legacy_vehicle_id = f.vehicle_id;
update public.documents d set asset_id = av.asset_id from public.asset_vehicles av where av.legacy_vehicle_id = d.vehicle_id;
create index vehicle_services_asset_idx on public.vehicle_services (asset_id);
create index fuel_logs_asset_idx on public.fuel_logs (asset_id);
create index documents_asset_idx on public.documents (asset_id);

-- clothing references: receipts, trip packing, wear log, saved outfits
alter table public.receipt_items add column asset_id bigint references public.assets (id) on delete set null;
alter table public.trip_items add column asset_id bigint references public.assets (id) on delete set null;
alter table public.wear_log add column asset_id bigint references public.assets (id) on delete set null;
alter table public.saved_outfit_items add column asset_id bigint references public.assets (id) on delete set null;
update public.receipt_items r set asset_id = c.asset_id from public.asset_clothing c where c.wardrobe_item_id = r.wardrobe_item_id;
update public.trip_items r set asset_id = c.asset_id from public.asset_clothing c where c.wardrobe_item_id = r.wardrobe_item_id;
update public.wear_log r set asset_id = c.asset_id from public.asset_clothing c where c.wardrobe_item_id = r.wardrobe_item_id;
update public.saved_outfit_items r set asset_id = c.asset_id from public.asset_clothing c where c.wardrobe_item_id = r.item_id;

-- ───────────── 4. bridge until the old tables are dropped ─────────────
-- Old screens, Otto chat and receipts still write wardrobe_items / vehicles / vehicle_id. These keep the inventory in step.
create or replace function public.bridge_wardrobe_items() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then   -- keep the asset: mark it disposed and unlink it (nothing is deleted)
    update assets set status = 'disposed' where id = (select asset_id from asset_clothing where wardrobe_item_id = old.id);
    update asset_clothing set wardrobe_item_id = null where wardrobe_item_id = old.id;
    return old;
  end if;
  perform sync_wardrobe_item_to_asset(new); return new;
end $$;
create trigger bridge_wardrobe_items after insert or update or delete on public.wardrobe_items for each row execute function public.bridge_wardrobe_items();

create or replace function public.bridge_vehicles() returns trigger language plpgsql security definer set search_path = public as $$
begin perform sync_vehicle_to_asset(new); return new; end $$;
create trigger bridge_vehicles after insert or update on public.vehicles for each row execute function public.bridge_vehicles();

-- a row written with only one of vehicle_id / asset_id gets the other
create or replace function public.bridge_vehicle_ref() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.asset_id is null and new.vehicle_id is not null then
    select asset_id into new.asset_id from asset_vehicles where legacy_vehicle_id = new.vehicle_id;
  elsif new.vehicle_id is null and new.asset_id is not null then
    select legacy_vehicle_id into new.vehicle_id from asset_vehicles where asset_id = new.asset_id;
  end if;
  return new;
end $$;
create trigger bridge_vehicle_ref before insert or update on public.vehicle_services for each row execute function public.bridge_vehicle_ref();
create trigger bridge_vehicle_ref before insert or update on public.fuel_logs for each row execute function public.bridge_vehicle_ref();
create trigger bridge_vehicle_ref before insert or update on public.documents for each row execute function public.bridge_vehicle_ref();

create or replace function public.bridge_wardrobe_ref() returns trigger language plpgsql security definer set search_path = public as $$
declare legacy bigint;
begin
  legacy := (to_jsonb(new) ->> case when tg_table_name = 'saved_outfit_items' then 'item_id' else 'wardrobe_item_id' end)::bigint;
  if new.asset_id is null and legacy is not null then
    select asset_id into new.asset_id from asset_clothing where wardrobe_item_id = legacy;
  end if;
  return new;
end $$;
create trigger bridge_wardrobe_ref before insert or update on public.receipt_items for each row execute function public.bridge_wardrobe_ref();
create trigger bridge_wardrobe_ref before insert or update on public.trip_items for each row execute function public.bridge_wardrobe_ref();
create trigger bridge_wardrobe_ref before insert or update on public.wear_log for each row execute function public.bridge_wardrobe_ref();
create trigger bridge_wardrobe_ref before insert or update on public.saved_outfit_items for each row execute function public.bridge_wardrobe_ref();

-- ───────────── 5. flattened views (one row per asset, all attributes; read like GIS layers) ─────────────
create view public.v_asset_inventory with (security_invoker = true) as
select a.id, a.code, a.item, p.name as portfolio, c.name as asset_class, g.name as asset_group, t.name as asset_type,
  a.asset_type_id, a.status, a.brand, a.model, a.color, a.condition, a.owner,
  a.purchase_price, a.estimated_value, a.acquired_date, a.notes,
  a.location_id, l.name as place, coalesce(a.location_lat, l.lat) as lat, coalesce(a.location_lng, l.lng) as lng,
  case when a.location_lat is not null then 'pinned' when l.lat is not null then 'place' end as location_basis,
  a.location_source, a.location_updated_at, a.created_at
from public.assets a
left join public.asset_types t on t.id = a.asset_type_id left join public.asset_groups g on g.id = t.group_id
left join public.asset_classes c on c.id = g.class_id left join public.asset_portfolios p on p.id = c.portfolio_id
left join public.locations l on l.id = a.location_id;

create view public.v_assets_clothing with (security_invoker = true) as
select i.*, x.size, x.fit, x.material, x.sleeve_length, x.neckline, x.pattern, x.secondary_color, x.care, x.formality,
  x.season, x.seasons, x.warmth, x.laundry_status, x.wears_before_wash, x.wears_since_wash, x.last_worn_on, x.favorite,
  x.retired_reason, x.store, x.transaction_id, x.retail_price_cents, x.est_value_on, x.value_basis, x.product_title,
  x.product_url, x.image_url, x.stock_image_path, x.image_choice, x.wardrobe_item_id
from public.v_asset_inventory i join public.asset_clothing x on x.asset_id = i.id;

create view public.v_assets_vehicles with (security_invoker = true) as
select i.*, x.make, x.model as vehicle_model, x.year, x.vin, x.plate, x.mileage as odometer_miles, x.odometer_on, x.purchased_on, x.specs,
  x.legacy_vehicle_id
from public.v_asset_inventory i join public.asset_vehicles x on x.asset_id = i.id;

create view public.v_assets_electronics with (security_invoker = true) as
select i.*, x.serial_number, x.model_number, x.storage_capacity, x.manufactured_year, x.warranty_expiration, x.express_service_code, x.specs
from public.v_asset_inventory i join public.asset_electronics x on x.asset_id = i.id;

create view public.v_assets_instruments with (security_invoker = true) as
select i.*, x.serial_number, x.body_wood_type
from public.v_asset_inventory i join public.asset_instruments x on x.asset_id = i.id;

grant select on public.v_asset_inventory, public.v_assets_clothing, public.v_assets_vehicles, public.v_assets_electronics, public.v_assets_instruments to authenticated;

-- ───────────── 6. registry ─────────────
insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('asset_portfolios', 'assets', 'Top level of the asset classification (Personal…)', 'canonical', 'Added 2026-12-19'),
  ('asset_classes', 'assets', 'Asset classes (Clothing, Electronics, Vehicle…) with their side table', 'canonical', 'Added 2026-12-19'),
  ('asset_groups', 'assets', 'Asset groups within a class (Tops, Laptop, Cars…)', 'canonical', 'Added 2026-12-19'),
  ('asset_types', 'assets', 'Asset types within a group (Long-sleeve tee, Passenger car…); clothing types carry their defaults', 'canonical', 'Added 2026-12-19'),
  ('asset_clothing', 'assets', 'Clothing fields of an asset (size, fit, laundry, wears…)', 'canonical', 'Moved from wardrobe_items 2026-12-19')
on conflict (table_name) do nothing;
update public.data_registry set status = 'deprecated', use_instead = 'assets + asset_clothing (v_assets_clothing)',
  notes = concat_ws(' ', notes, '2026-12-19: moved into assets; changes are copied over until Samuel approves dropping it.')
where table_name = 'wardrobe_items';
update public.data_registry set status = 'deprecated', use_instead = 'asset_types (class Clothing; legacy_code = clothing_types.code)',
  notes = concat_ws(' ', notes, '2026-12-19: every clothing type is an asset type now.')
where table_name = 'clothing_types';
update public.data_registry set status = 'deprecated', use_instead = 'assets + asset_vehicles (v_assets_vehicles)',
  notes = concat_ws(' ', notes, '2026-12-19: the Jetta is asset AS-00001; changes are copied over until Samuel approves dropping it.')
where table_name = 'vehicles';

-- (the helper lives in pg_temp and goes away with the session)
