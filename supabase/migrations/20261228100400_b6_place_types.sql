-- Samuel's yes, Dec 28 ("yes, add all six, as designed in docs/proposals/layers-libraries-editing.md … Delete and drop nothing").
-- Additive only: nothing is dropped, renamed or deleted.
-- B6. Landmarks: a place type on each place (a Place types code) and an optional footprint (GeoJSON geometry: a house lot, a trail).
-- "Landmarks" is My places of those types; no new table, a place is never stored twice.

alter table public.locations add column if not exists place_type text;
alter table public.locations add column if not exists geojson jsonb;
-- added only when it isn't there yet (as applied: no drop statement)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'locations_geojson_geometry' and conrelid = 'public.locations'::regclass) then
    alter table public.locations add constraint locations_geojson_geometry
      check (geojson is null or (jsonb_typeof(geojson) = 'object' and geojson ? 'type' and geojson ? 'coordinates'));
  end if;
end $$;
