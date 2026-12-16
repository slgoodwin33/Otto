-- Otto (new database) · 0004 plan
-- Borrowed: Things 3 / Todoist (projects, areas, someday, priorities 1–4), OmniFocus
-- (dependencies, location-based tasks), iCalendar RFC 5545 (events, RRULE), Apple Calendar
-- (calendars with colors are the plan categories).
-- Tasks use the T- prefix (Samuel's request in TD-00095); codes are assigned by the database.

create sequence public.projects_code_seq;
create table public.projects (
  id bigint generated always as identity primary key,
  code text not null default ('PR-' || lpad(nextval('public.projects_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  kind text not null default 'project' check (kind in ('project', 'ongoing')),
  status text not null default 'active' check (status in ('active', 'paused', 'done', 'dropped')),
  area_id bigint references public.life_areas (id) on delete set null,
  parent_id bigint references public.projects (id) on delete set null,
  place_id bigint references public.places (id) on delete set null,
  started_on date,
  target_date date,
  completed_at timestamptz,
  details text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  check (parent_id is null or parent_id <> id)
);
select private.own_table('public.projects');

alter table public.goals
  add constraint goals_project_fk foreign key (project_id) references public.projects (id) on delete set null;

-- Calendars (Apple Calendar's list + Otto's own). Color = the plan category color.
create table public.calendars (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  color text not null default '#D7FF3D',
  source text not null default 'otto' check (source in ('otto', 'icloud', 'google', 'ics')),
  external_id text,
  visible boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, source, name)
);
select private.own_table('public.calendars');

create sequence public.tasks_code_seq;
create table public.tasks (
  id bigint generated always as identity primary key,
  code text not null default ('T-' || lpad(nextval('public.tasks_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  notes text,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  priority smallint not null default 3 check (priority between 1 and 4),  -- 1 = highest
  due_on date,
  hard_deadline boolean not null default false,
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  effort_minutes integer check (effort_minutes > 0),
  someday boolean not null default false,
  recurrence text,                        -- RRULE, e.g. FREQ=WEEKLY;BYDAY=MO
  project_id bigint references public.projects (id) on delete set null,
  area_id bigint references public.life_areas (id) on delete set null,
  calendar_id bigint references public.calendars (id) on delete set null,
  place_id bigint references public.places (id) on delete set null,   -- "do this when at…"
  thing_id bigint,                        -- FK added in 0007 (things)
  claimed_by text,                        -- code-session lane claims (docs/AGENTS.md)
  claimed_at timestamptz,
  completed_at timestamptz,
  reviewed_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  check (scheduled_end is null or scheduled_start is null or scheduled_end > scheduled_start),
  check ((status = 'done') = (completed_at is not null) or status = 'cancelled')
);
create index tasks_open_idx on public.tasks (owner_id, status, due_on);
create index tasks_project_idx on public.tasks (project_id);
create index tasks_scheduled_idx on public.tasks (owner_id, scheduled_start) where scheduled_start is not null;
select private.own_table('public.tasks');

create table public.task_dependencies (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  blocker_id bigint not null references public.tasks (id) on delete cascade,
  blocked_id bigint not null references public.tasks (id) on delete cascade,
  note text,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
select private.own_table('public.task_dependencies');

-- Researched next steps Claude suggests per project or task.
create sequence public.next_steps_code_seq;
create table public.next_steps (
  id bigint generated always as identity primary key,
  code text not null default ('NS-' || lpad(nextval('public.next_steps_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id bigint references public.tasks (id) on delete cascade,
  project_id bigint references public.projects (id) on delete cascade,
  step text not null,
  why text,
  source text not null default 'otto',
  status text not null default 'open' check (status in ('open', 'done', 'dismissed', 'later')),
  rank integer not null default 100,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.next_steps');

create sequence public.events_code_seq;
create table public.events (
  id bigint generated always as identity primary key,
  code text not null default ('EV-' || lpad(nextval('public.events_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  calendar_id bigint references public.calendars (id) on delete set null,
  external_uid text,                      -- iCloud UID (+ recurrence id for instances)
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  all_day boolean not null default false,
  location_text text,
  place_id bigint references public.places (id) on delete set null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  recurrence text,
  status text not null default 'confirmed' check (status in ('confirmed', 'tentative', 'cancelled')),
  url text,
  notes text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, calendar_id, external_uid),
  check (ends_at is null or ends_at >= starts_at)
);
create index events_time_idx on public.events (owner_id, starts_at);
create index events_geom_idx on public.events using gist (geom);
select private.own_table('public.events');

-- Ideas before they become projects (scored 1–5).
create sequence public.ideas_code_seq;
create table public.ideas (
  id bigint generated always as identity primary key,
  code text not null default ('ID-' || lpad(nextval('public.ideas_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  pitch text,
  origin text,
  had_on date,
  area_id bigint references public.life_areas (id) on delete set null,
  score_demand smallint check (score_demand between 1 and 5),
  score_feasibility smallint check (score_feasibility between 1 and 5),
  score_money smallint check (score_money between 1 and 5),
  score_fit smallint check (score_fit between 1 and 5),
  biggest_unknown text,
  next_test text,
  status text not null default 'new' check (status in ('new', 'testing', 'promoted', 'parked', 'dropped')),
  project_id bigint references public.projects (id) on delete set null,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.ideas');
