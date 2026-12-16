-- Otto (new database) · 0001 foundation
-- Conventions for every table in this database (see next/docs/DATABASE.md):
--   id bigint identity · code text (DB-assigned, e.g. T-00001) · owner_id uuid = auth.uid()
--   created_at / updated_at (trigger) · archived_at for soft removal on user-facing records
--   money in integer cents (negative = money out) · points as lat/lng + generated PostGIS geom
--   RLS on every table: owner_id = auth.uid(). No email addresses in policies.

create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- updated_at trigger
create or replace function private.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- One call per owned table: RLS + owner policy + owner index + updated_at trigger, no anon access.
create or replace function private.own_table(t regclass) returns void
language plpgsql set search_path = '' as $$
declare
  rel text := t::text;
  short text := split_part(t::text, '.', 2);
begin
  if short = '' then short := rel; end if;
  execute format('alter table %s enable row level security', rel);
  execute format('revoke all on %s from anon', rel);
  execute format('create policy %I on %s for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', short || '_owner', rel);
  execute format('create index if not exists %I on %s (owner_id)', short || '_owner_idx', rel);
  if exists (select 1 from pg_attribute where attrelid = t and attname = 'updated_at' and not attisdropped) then
    execute format('create trigger %I before update on %s for each row execute function private.set_updated_at()', short || '_updated_at', rel);
  end if;
end $$;

-- Reference tables shared by everyone (read-only to signed-in users; written only by migrations).
create or replace function private.reference_table(t regclass) returns void
language plpgsql set search_path = '' as $$
declare
  rel text := t::text;
  short text := split_part(t::text, '.', 2);
begin
  execute format('alter table %s enable row level security', rel);
  execute format('revoke all on %s from anon', rel);
  execute format('revoke insert, update, delete, truncate on %s from authenticated', rel);
  execute format('create policy %I on %s for select to authenticated using (true)', short || '_read', rel);
end $$;

-- Every kind of record Otto knows. Used by links (the "Linked" strip), search and map layers.
create type public.entity_type as enum (
  'place', 'zone', 'visit', 'device',
  'account', 'transaction', 'recurring', 'receipt', 'budget_period', 'goal', 'invoice',
  'project', 'task', 'event', 'idea', 'next_step',
  'workout', 'checkin',
  'food', 'recipe', 'meal', 'meal_plan',
  'thing', 'vehicle_log', 'outfit',
  'person', 'interaction', 'gift',
  'document', 'trip', 'trip_item', 'course', 'assignment', 'flight', 'listing'
);

-- Profile + per-user settings (one row per auth user).
create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name text,
  time_zone text not null default 'America/New_York',
  distance_unit text not null default 'mi' check (distance_unit in ('mi', 'km')),
  home_place_id bigint,               -- FK added in 0002 (places)
  map_center_lat double precision,
  map_center_lng double precision,
  map_zoom real,
  basemap text not null default 'dark' check (basemap in ('dark', 'light', 'satellite')),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from anon;
create policy profiles_self on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

-- Local date for the signed-in user (profile time zone, default New York).
create or replace function public.local_today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone coalesce(
    (select p.time_zone from public.profiles p where p.user_id = (select auth.uid())),
    'America/New_York'))::date
$$;

-- New auth user → profile row.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Life areas (PARA): Health, Money, Home, Work, School, Relationships…
create sequence public.life_areas_code_seq;
create table public.life_areas (
  id bigint generated always as identity primary key,
  code text not null default ('AR-' || lpad(nextval('public.life_areas_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  name text not null check (length(trim(name)) between 1 and 80),
  description text,
  color text,
  sort integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, key)
);
select private.own_table('public.life_areas');
