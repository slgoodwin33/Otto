-- Otto (new database) · 0008 people, documents, travel, school, drone, apartments
-- Borrowed: Monica CRM (people, important dates, interactions, gifts), Paperless-ngx
-- (documents with OCR content, full-text search, tags, expiry), TripIt (trip + typed items),
-- Canvas LMS (courses + assignments), FAA Part 107 logbooks (flight with location + airspace).

create sequence public.people_code_seq;
create table public.people (
  id bigint generated always as identity primary key,
  code text not null default ('PE-' || lpad(nextval('public.people_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  aliases text[] not null default '{}',
  relationship text,                      -- partner, dad, friend, coworker, client…
  circle text not null default 'friend' check (circle in ('family', 'partner', 'friend', 'work', 'client', 'other')),
  organization text,
  phone text,
  email text,
  birthday date,
  how_met text,
  keep_in_touch_days integer check (keep_in_touch_days > 0),
  last_seen_on date,
  place_id bigint references public.places (id) on delete set null,  -- where they live / work
  preferences text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.people');

create table public.person_dates (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id bigint not null references public.people (id) on delete cascade,
  kind text not null,                     -- birthday, anniversary, memorial…
  on_date date not null,
  yearly boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);
select private.own_table('public.person_dates');

create table public.interactions (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id bigint not null references public.people (id) on delete cascade,
  happened_on date not null,
  kind text not null check (kind in ('saw', 'call', 'text', 'video', 'email', 'other')),
  place_id bigint references public.places (id) on delete set null,
  visit_id bigint references public.visits (id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);
create index interactions_person_idx on public.interactions (person_id, happened_on desc);
select private.own_table('public.interactions');

create sequence public.gifts_code_seq;
create table public.gifts (
  id bigint generated always as identity primary key,
  code text not null default ('GF-' || lpad(nextval('public.gifts_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  direction text not null check (direction in ('give', 'receive', 'wishlist')),
  person_id bigint references public.people (id) on delete set null,
  title text not null,
  occasion text,
  occasion_on date,
  store text,
  url text,
  price_cents bigint,
  priority smallint check (priority between 1 and 4),
  status text not null default 'idea' check (status in ('idea', 'bought', 'given', 'received', 'dropped')),
  transaction_id bigint references public.transactions (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.gifts');

create sequence public.documents_code_seq;
create table public.documents (
  id bigint generated always as identity primary key,
  code text not null default ('DC-' || lpad(nextval('public.documents_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  kind text not null default 'other',     -- license, registration, title, insurance, lease, resume, tax, medical…
  issuer text,
  number_last4 text check (number_last4 ~ '^[A-Za-z0-9]{1,4}$'),  -- never the full number
  issued_on date,
  expires_on date,
  renew_reminder_days integer,
  area_id bigint references public.life_areas (id) on delete set null,
  file_path text,                         -- storage: documents/<owner>/…
  mime_type text,
  file_size integer,
  content text,                           -- OCR text
  tags text[] not null default '{}',
  search tsvector generated always as (
    setweight(to_tsvector('english', coalesce(name, '') || ' ' || coalesce(issuer, '') || ' ' || coalesce(kind, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(content, '')), 'C')) stored,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
create index documents_search_idx on public.documents using gin (search);
create index documents_expiry_idx on public.documents (owner_id, expires_on) where expires_on is not null;
select private.own_table('public.documents');

create sequence public.trips_code_seq;
create table public.trips (
  id bigint generated always as identity primary key,
  code text not null default ('TR-' || lpad(nextval('public.trips_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  destination text,
  starts_on date,
  ends_on date,
  status text not null default 'idea' check (status in ('idea', 'planned', 'booked', 'active', 'done', 'cancelled')),
  budget_cents bigint,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index trips_geom_idx on public.trips using gist (geom);
select private.own_table('public.trips');

create table public.trip_items (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  trip_id bigint not null references public.trips (id) on delete cascade,
  kind text not null check (kind in ('flight', 'train', 'drive', 'lodging', 'reservation', 'activity', 'packing', 'note')),
  title text not null,
  starts_at timestamptz,
  ends_at timestamptz,
  place_id bigint references public.places (id) on delete set null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  confirmation text,
  cost_cents bigint,
  url text,
  thing_id bigint references public.things (id) on delete set null,   -- packing list item
  done boolean not null default false,
  sort integer not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index trip_items_trip_idx on public.trip_items (trip_id, starts_at);
select private.own_table('public.trip_items');

create sequence public.courses_code_seq;
create table public.courses (
  id bigint generated always as identity primary key,
  code text not null default ('CO-' || lpad(nextval('public.courses_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  school text not null,
  course_number text,                     -- e.g. GEOG 210
  title text not null,
  term text,
  credits numeric(4,1),
  status text not null default 'planned' check (status in ('planned', 'enrolled', 'completed', 'transferred', 'dropped')),
  grade text,
  schedule text,
  instructor text,
  place_id bigint references public.places (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.courses');

create table public.assignments (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  course_id bigint not null references public.courses (id) on delete cascade,
  title text not null,
  kind text not null default 'assignment' check (kind in ('assignment', 'exam', 'quiz', 'project', 'reading')),
  due_at timestamptz,
  done boolean not null default false,
  grade text,
  task_id bigint references public.tasks (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.assignments');

create sequence public.flights_code_seq;
create table public.flights (
  id bigint generated always as identity primary key,
  code text not null default ('DF-' || lpad(nextval('public.flights_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  flown_on date not null,
  client_id bigint references public.people (id) on delete set null,
  aircraft_id bigint references public.things (id) on delete set null,
  location_name text,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  flight_area extensions.geometry(MultiPolygon, 4326),
  duration_min integer,
  purpose text,
  airspace_auth text,                     -- LAANC id / class
  deliverables text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
create index flights_geom_idx on public.flights using gist (geom);
select private.own_table('public.flights');

create sequence public.invoices_code_seq;
create table public.invoices (
  id bigint generated always as identity primary key,
  code text not null default ('IN-' || lpad(nextval('public.invoices_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id bigint references public.people (id) on delete set null,
  number text,
  issued_on date not null,
  due_on date,
  amount_cents bigint not null,
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'void')),
  paid_on date,
  transaction_id bigint references public.transactions (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.invoices');

create sequence public.listings_code_seq;
create table public.listings (
  id bigint generated always as identity primary key,
  code text not null default ('LS-' || lpad(nextval('public.listings_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  address text,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  rent_cents bigint,
  deposit_cents bigint,
  beds numeric(3,1),
  baths numeric(3,1),
  sqft integer,
  available_on date,
  pet_friendly boolean,
  laundry text,
  utilities_included text,
  url text,
  source text,
  status text not null default 'new' check (status in ('new', 'interested', 'viewing', 'applied', 'rejected', 'passed', 'signed')),
  viewing_at timestamptz,
  pros text,
  cons text,
  commute_work_min integer,
  commute_partner_min integer,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
create index listings_geom_idx on public.listings using gist (geom);
select private.own_table('public.listings');
