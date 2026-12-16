-- Otto (new database) · 0005 body
-- Borrowed: Apple HealthKit (daily quantities, sleep stages, workouts with a route), Strong /
-- Hevy (exercises, sets with RPE), Daylio (mood + energy check-ins).
-- Distances in metres; weights in pounds (what Samuel lifts and weighs in).

create table public.daily_metrics (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  on_date date not null,
  steps integer,
  active_kcal numeric(8,1),
  distance_m numeric(10,1),
  flights_climbed integer,
  resting_hr_bpm numeric(5,1),
  hrv_ms numeric(6,1),
  source text not null default 'apple_health',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, on_date)
);
select private.own_table('public.daily_metrics');

create table public.sleep_nights (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  night_of date not null,                 -- the date the night started
  bedtime timestamptz,
  wake_at timestamptz,
  in_bed_min numeric(6,1),
  asleep_min numeric(6,1),
  deep_min numeric(6,1),
  rem_min numeric(6,1),
  core_min numeric(6,1),
  awake_min numeric(6,1),
  source text not null default 'apple_health',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, night_of)
);
select private.own_table('public.sleep_nights');

create sequence public.workouts_code_seq;
create table public.workouts (
  id bigint generated always as identity primary key,
  code text not null default ('WO-' || lpad(nextval('public.workouts_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  activity_type text not null,            -- strength, walk, run, ride, hike…
  started_at timestamptz not null,
  ended_at timestamptz,
  duration_s integer,
  active_kcal numeric(8,1),
  total_kcal numeric(8,1),
  distance_m numeric(10,1),
  avg_hr_bpm numeric(5,1),
  max_hr_bpm numeric(5,1),
  place_id bigint references public.places (id) on delete set null,
  route extensions.geometry(LineString, 4326),   -- GPS track for outdoor workouts
  source text not null default 'apple_health',
  external_id text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, source, external_id)
);
create index workouts_time_idx on public.workouts (owner_id, started_at desc);
create index workouts_route_idx on public.workouts using gist (route);
select private.own_table('public.workouts');

create sequence public.exercises_code_seq;
create table public.exercises (
  id bigint generated always as identity primary key,
  code text not null default ('EX-' || lpad(nextval('public.exercises_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  primary_muscle text not null check (primary_muscle in (
    'chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'core',
    'glutes', 'quads', 'hamstrings', 'calves', 'traps', 'lower_back')),
  secondary_muscles text[] not null default '{}',
  equipment text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, name)
);
select private.own_table('public.exercises');

create table public.workout_sets (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  workout_id bigint references public.workouts (id) on delete cascade,
  exercise_id bigint not null references public.exercises (id) on delete restrict,
  performed_on date not null,
  set_number smallint not null default 1,
  reps smallint,
  weight_lb numeric(6,1),
  duration_s integer,
  rpe numeric(3,1) check (rpe between 1 and 10),
  side text check (side in ('left', 'right', 'both')),
  is_warmup boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workout_sets_workout_idx on public.workout_sets (workout_id);
create index workout_sets_exercise_idx on public.workout_sets (exercise_id, performed_on desc);
select private.own_table('public.workout_sets');

create table public.body_measurements (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  measured_at timestamptz not null,
  weight_lb numeric(5,1),
  body_fat_pct numeric(4,1),
  waist_in numeric(4,1),
  source text not null default 'manual',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.body_measurements');

create table public.checkins (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  on_date date not null,
  mood smallint check (mood between 1 and 5),
  energy smallint check (energy between 1 and 5),
  highlight text,
  journal text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, on_date)
);
select private.own_table('public.checkins');
