-- OTTO is Samuel's calendar (Dec 31, TD-00161: "work just like Google or Apple Calendar, with events created and edited in OTTO").
-- Additions only: a calendars table (name, colour, order, shown) and, on calendar_events, a calendar link, a repeat rule, an
-- updated time and write access for the owner. Events made in OTTO have source 'otto'; calendar_ingest only replaces rows of its
-- own source ('icloud'), so it never touches them. Nothing is dropped or deleted.

create sequence if not exists public.calendars_code_seq;
create table if not exists public.calendars (
  id bigint generated always as identity primary key,
  code text not null unique default ('CA-' || lpad(nextval('public.calendars_code_seq')::text, 5, '0')),
  name text not null,
  color text not null default 'blue',          -- an accent name from tokens.css (blue, red, teal…), never a hex value
  sort int not null default 0,
  visible boolean not null default true,
  source text not null default 'otto',         -- 'otto', or 'icloud' for one read from Apple later (TD-00176)
  external_name text,                          -- the Apple calendar's name when source = 'icloud'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists calendars_name_key on public.calendars (lower(name));

alter table public.calendar_events
  add column if not exists calendar_id bigint references public.calendars (id) on delete set null,
  add column if not exists recurrence text,    -- an iCalendar RRULE, e.g. FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR (expanded in the app)
  add column if not exists recurrence_exceptions date[] not null default '{}',   -- dates skipped ("delete this one")
  add column if not exists updated_at timestamptz not null default now();
alter table public.calendar_events alter column external_uid set default gen_random_uuid()::text;
create index if not exists calendar_events_starts_idx on public.calendar_events (starts_at);
create index if not exists calendar_events_calendar_idx on public.calendar_events (calendar_id);

-- owner access: copy the owner condition from an existing policy, so the email isn't written here (the repo is public)
do $$
declare q text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.calendar_events'::regclass and polcmd in ('*', 'r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  execute 'alter table public.calendars enable row level security';
  if not exists (select 1 from pg_policy where polrelid = 'public.calendars'::regclass and polname = 'calendars_owner_all') then
    execute format('create policy calendars_owner_all on public.calendars for all to authenticated using (%s) with check (%s)', q, q);
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.calendar_events'::regclass and polname = 'calendar_owner_write') then
    execute format('create policy calendar_owner_write on public.calendar_events for insert to authenticated with check (%s)', q);
    execute format('create policy calendar_owner_update on public.calendar_events for update to authenticated using (%s) with check (%s)', q, q);
    execute format('create policy calendar_owner_delete on public.calendar_events for delete to authenticated using ((%s) and source = ''otto'')', q);
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'calendars_log_change') and exists (select 1 from pg_proc where proname = 'log_change') then
    execute 'create trigger calendars_log_change after insert or update on public.calendars for each row execute function public.log_change()';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'calendar_events_log_change') and exists (select 1 from pg_proc where proname = 'log_change') then
    execute 'create trigger calendar_events_log_change after insert or update on public.calendar_events for each row execute function public.log_change()';
  end if;
end $$;

grant select, insert, update, delete on public.calendars to authenticated;
grant insert, update, delete on public.calendar_events to authenticated;

-- his calendars from the Dec 6 spec, as OTTO calendars (he can rename, recolour or add more)
insert into public.calendars (name, color, sort) values
  ('Work', 'blue', 10), ('School', 'orange', 20), ('Exercise', 'green', 30), ('Samuel Goodwin', 'violet', 40),
  ('Peanut n Pookie', 'rose', 50), ('Birthdays', 'red', 60), ('Holidays', 'teal', 70)
on conflict do nothing;
