-- Otto (new database) · 0015 enrollments (his school history)
-- Samuel (Dec 18): bring the old `education` records over. Each is one stay at a school: Keene State,
-- River Valley CC, UNH, and the planned Salem State transfer. Courses keep their own rows (`courses`).
-- Borrowed: LinkedIn / Common App education entries (school, dates, status, credits).

create sequence public.enrollments_code_seq;
create table public.enrollments (
  id bigint generated always as identity primary key,
  code text not null default ('EN-' || lpad(nextval('public.enrollments_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  school text not null check (length(trim(school)) between 1 and 120),
  status text not null default 'planned' check (status in ('planned', 'applied', 'enrolled', 'attended', 'graduated', 'transferred', 'withdrawn')),
  starts_on date,
  ends_on date,
  credits_earned numeric(6, 2) check (credits_earned >= 0),
  place_id bigint references public.places (id) on delete set null,
  project_id bigint references public.projects (id) on delete set null,   -- e.g. the transfer project
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index enrollments_time_idx on public.enrollments (owner_id, starts_on desc nulls first);
select private.own_table('public.enrollments');
