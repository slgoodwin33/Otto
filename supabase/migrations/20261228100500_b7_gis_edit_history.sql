-- Samuel's yes, Dec 28 ("yes, add all six, as designed in docs/proposals/layers-libraries-editing.md … Delete and drop nothing").
-- Additive only: nothing is dropped, renamed or deleted.
-- B7. Editing shapes in the app: every edit or delete of an imported feature goes into change_log, so it can be undone.
-- Inserts aren't logged (an imported town would copy 10,000 rows). A delete of more than 50 features at once (Import › Undo of
-- a whole file) is logged as one summary row instead of one per feature; the original file stays in the gis bucket.

create or replace function public.log_gis_feature_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare diff jsonb := '{}'::jsonb;
begin
  if old.geojson is distinct from new.geojson then diff := diff || jsonb_build_object('geojson', jsonb_build_array(old.geojson, new.geojson)); end if;
  if old.properties is distinct from new.properties then diff := diff || jsonb_build_object('properties', jsonb_build_array(old.properties, new.properties)); end if;
  if old.layer_key is distinct from new.layer_key then diff := diff || jsonb_build_object('layer_key', jsonb_build_array(old.layer_key, new.layer_key)); end if;
  if diff <> '{}'::jsonb then
    insert into public.change_log (table_name, row_id, action, changes) values ('gis_features', new.id, 'update', diff);
  end if;
  return new;
end $$;

create or replace function public.log_gis_feature_delete() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from gone;
  if n > 50 then
    insert into public.change_log (table_name, row_id, action, changes)
    select 'gis_features', min(id), 'delete', jsonb_build_object('bulk', true, 'count', count(*), 'layers', jsonb_agg(distinct layer_key),
           'import_batches', coalesce(jsonb_agg(distinct import_batch_id) filter (where import_batch_id is not null), '[]'::jsonb))
    from gone;
  elsif n > 0 then
    insert into public.change_log (table_name, row_id, action, changes)
    select 'gis_features', id, 'delete', jsonb_build_object('layer_key', layer_key, 'geojson', geojson, 'properties', properties,
           'import_batch_id', import_batch_id, 'created_at', created_at)
    from gone;
  end if;
  return null;
end $$;
revoke all on function public.log_gis_feature_update(), public.log_gis_feature_delete() from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'gis_features_log_update') then
    create trigger gis_features_log_update after update on public.gis_features for each row execute function public.log_gis_feature_update();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'gis_features_log_delete') then
    create trigger gis_features_log_delete after delete on public.gis_features referencing old table as gone
      for each statement execute function public.log_gis_feature_delete();
  end if;
end $$;
