-- Otto (new database) · 0010 migration readiness
-- Checked every constrained column against the real data in the old database (read-only,
-- 2026-12-16) and fixed the design where real values did not fit, instead of bending the data:
--   * things.category: 2 assets are "Accessory" → add 'accessory'.
--   * pantry_items.storage: 2 items are on the "counter" → add 'counter'.
--   * tasks: 5 cancelled tasks carry the date they were closed. "completed_at" is the wrong name
--     for that, so the column becomes closed_at: open → none, done → required, cancelled → optional.
--   * tasks.priority: 1 high · 2 medium · 3 low · 4 none (Todoist's p1–p4). Old 39 tasks without a
--     priority map to 4, so the default for new tasks is 4 as well.
-- Adds private.legacy_ids, the old→new crosswalk the data migration fills, so references between
-- records (task → asset, transaction → account …) can be rebuilt and old codes stay findable.

alter table public.things drop constraint things_category_check;
alter table public.things add constraint things_category_check check (category in (
  'electronics', 'instrument', 'furniture', 'sporting', 'clothing', 'accessory', 'vehicle', 'tool',
  'appliance', 'jewelry', 'book', 'collectible', 'other'));

alter table public.pantry_items drop constraint pantry_items_storage_check;
alter table public.pantry_items add constraint pantry_items_storage_check
  check (storage in ('pantry', 'fridge', 'freezer', 'counter', 'other'));

alter table public.tasks rename column completed_at to closed_at;
alter table public.tasks drop constraint tasks_check1;
alter table public.tasks add constraint tasks_closed_at_matches_status check (
  (status <> 'open' or closed_at is null) and (status <> 'done' or closed_at is not null));
alter table public.tasks alter column priority set default 4;
comment on column public.tasks.priority is '1 high, 2 medium, 3 low, 4 none';
comment on column public.tasks.closed_at is 'When the task was done or cancelled; null while open';
comment on column public.tasks.code is 'DB-assigned T-00001… ; tasks migrated from the old database may keep their TD- code';

-- Old → new crosswalk (filled by the data migration; not exposed through the API).
create table private.legacy_ids (
  old_table text not null,
  old_id bigint not null,
  old_code text,
  new_table text not null,
  new_id bigint not null,
  migrated_at timestamptz not null default now(),
  primary key (old_table, old_id)
);
create index legacy_ids_new_idx on private.legacy_ids (new_table, new_id);
create index legacy_ids_code_idx on private.legacy_ids (old_code) where old_code is not null;
revoke all on private.legacy_ids from public, anon, authenticated;
