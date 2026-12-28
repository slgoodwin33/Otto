-- Samuel's yes, Dec 28 ("Yes, add it": one permanent ID per map feature, set by the database; docs/proposals/layer-loading.md C3).
-- Additive only: nothing is dropped, renamed or deleted.
-- gis_features.global_id: Otto's own identity for a feature, set by the database, never by a file, never changed by the app.
-- id stays the row number; properties.gis_id stays the source file's own ID.

alter table public.gis_features add column if not exists global_id uuid not null default gen_random_uuid();
create unique index if not exists gis_features_global_id_key on public.gis_features (global_id);
comment on column public.gis_features.global_id is 'Permanent ID of the feature (UUID, set by the database, never changed). id is the row number; properties.gis_id is the source file''s own ID.';
