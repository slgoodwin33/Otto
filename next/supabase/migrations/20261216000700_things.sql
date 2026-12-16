-- Otto (new database) · 0007 things (belongings, vehicles, closet)
-- One supertype `things` for everything owned; category-specific columns live in 1:1 detail
-- tables only where they are queried (vehicles, garments), the rest in `attributes` jsonb.
-- Every thing is on the map: its own lat/lng (tracker or set by hand) else its place's.
-- Borrowed: Snipe-IT / HomeBox (assets with location, serial, warranty, custom fields),
-- Fuelly / LubeLogger (one vehicle log for fuel + service), Stylebook / Indyx (closet, wears,
-- laundry), Traccar (device positions, see devices + location_points in 0002).

create sequence public.things_code_seq;
create table public.things (
  id bigint generated always as identity primary key,
  code text not null default ('TH-' || lpad(nextval('public.things_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  category text not null default 'other' check (category in (
    'electronics', 'instrument', 'furniture', 'sporting', 'clothing', 'vehicle', 'tool',
    'appliance', 'jewelry', 'book', 'collectible', 'other')),
  subcategory text,
  brand text,
  model text,
  serial_number text,
  color text,
  condition text check (condition in ('new', 'excellent', 'good', 'fair', 'poor', 'broken')),
  status text not null default 'owned' check (status in ('owned', 'lent', 'stored', 'for_sale', 'sold', 'lost', 'gone')),
  belongs_to text,                        -- whose it is, if not Samuel's
  acquired_on date,
  purchase_price_cents bigint,
  estimated_value_cents bigint,
  value_as_of date,
  warranty_until date,
  place_id bigint references public.places (id) on delete set null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  location_note text,                     -- "top shelf, music room closet"
  location_source text check (location_source in ('manual', 'tracker', 'place', 'photo')),
  location_updated_at timestamptz,
  transaction_id bigint references public.transactions (id) on delete set null,
  image_path text,
  attributes jsonb not null default '{}'::jsonb,   -- {"storage": "512 GB", "body_wood": "alder"}
  tags text[] not null default '{}',
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
create index things_category_idx on public.things (owner_id, category);
create index things_place_idx on public.things (place_id);
create index things_geom_idx on public.things using gist (geom);
select private.own_table('public.things');

alter table public.devices
  add constraint devices_thing_fk foreign key (thing_id) references public.things (id) on delete set null;
alter table public.receipt_lines
  add constraint receipt_lines_thing_fk foreign key (thing_id) references public.things (id) on delete set null;
alter table public.tasks
  add constraint tasks_thing_fk foreign key (thing_id) references public.things (id) on delete set null;

create table public.vehicles (
  thing_id bigint primary key references public.things (id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  vin text,
  make text,
  model text,
  year smallint,
  plate text,
  odometer_mi integer,
  odometer_on date,
  specs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.vehicles');

create sequence public.vehicle_logs_code_seq;
create table public.vehicle_logs (
  id bigint generated always as identity primary key,
  code text not null default ('VL-' || lpad(nextval('public.vehicle_logs_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  thing_id bigint not null references public.things (id) on delete cascade,
  kind text not null check (kind in ('fuel', 'service', 'repair', 'inspection', 'registration', 'other')),
  on_date date not null,
  odometer_mi integer,
  description text,
  gallons numeric(6,3),
  price_per_gal_cents integer,
  full_tank boolean,
  cost_cents bigint,
  shop text,
  place_id bigint references public.places (id) on delete set null,
  next_due_on date,
  next_due_mi integer,
  transaction_id bigint references public.transactions (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
create index vehicle_logs_thing_idx on public.vehicle_logs (thing_id, on_date desc);
select private.own_table('public.vehicle_logs');

-- Garment type list (shared reference data; rows come over with the data migration).
create table public.garment_types (
  code text primary key,
  label text not null,
  category text not null,                 -- top, bottom, outerwear, shoes, accessory…
  default_warmth smallint,
  default_wears_before_wash smallint,
  sort smallint not null default 0
);
select private.reference_table('public.garment_types');

create table public.garments (
  thing_id bigint primary key references public.things (id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type_code text references public.garment_types (code),
  size text,
  fit text,
  material text,
  pattern text,
  secondary_color text,
  sleeve_length text,
  neckline text,
  care text,
  formality text,
  seasons text[] not null default '{}',
  warmth smallint check (warmth between 1 and 5),
  wears_before_wash smallint,
  wears_since_wash smallint not null default 0,
  laundry_status text not null default 'clean' check (laundry_status in ('clean', 'worn', 'dirty', 'washing')),
  last_worn_on date,
  favorite boolean not null default false,
  store text,
  retail_price_cents bigint,
  product_title text,
  product_url text,
  stock_image_path text,
  image_choice text check (image_choice in ('photo', 'stock', 'cutout')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.garments');

create table public.outfits (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  occasion text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.outfits');

create table public.outfit_items (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  outfit_id bigint not null references public.outfits (id) on delete cascade,
  thing_id bigint not null references public.things (id) on delete cascade,
  primary key (outfit_id, thing_id)
);
select private.own_table('public.outfit_items');

create table public.wear_log (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  worn_on date not null,
  thing_id bigint not null references public.things (id) on delete cascade,
  outfit_id bigint references public.outfits (id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);
create index wear_log_thing_idx on public.wear_log (thing_id, worn_on desc);
select private.own_table('public.wear_log');

create table public.laundry_loads (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  washed_on date not null,
  notes text,
  created_at timestamptz not null default now()
);
select private.own_table('public.laundry_loads');

create table public.laundry_load_items (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  load_id bigint not null references public.laundry_loads (id) on delete cascade,
  thing_id bigint not null references public.things (id) on delete cascade,
  primary key (load_id, thing_id)
);
select private.own_table('public.laundry_load_items');
