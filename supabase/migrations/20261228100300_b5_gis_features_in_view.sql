-- Samuel's yes, Dec 28 ("yes, add all six, as designed in docs/proposals/layers-libraries-editing.md … Delete and drop nothing").
-- Additive only: nothing is dropped, renamed or deleted.
-- B5. Big layers drawn by view: the features of one imported layer inside the map's box, simplified for the zoom
-- (half a screen pixel), at most 8,000. Runs as the caller, so the owner-only RLS on gis_features still applies.

create or replace function public.gis_features_in_view(p_layer text, p_west float8, p_south float8, p_east float8, p_north float8,
  p_zoom float8 default 14, p_limit int default 8000)
returns table (id bigint, geojson jsonb, properties jsonb)
language sql stable security invoker set search_path = public, extensions as $$
  select f.id,
         st_asgeojson(case when tol > 0 then st_simplifypreservetopology(f.geom, tol) else f.geom end, 6)::jsonb,
         f.properties
  from public.gis_features f,
       (select 180.0 / (256 * power(2, greatest(least(coalesce(p_zoom, 14), 22), 0))) as tol) t
  where f.layer_key = p_layer
    and f.geom && st_makeenvelope(p_west, p_south, p_east, p_north, 4326)
  order by f.id
  limit least(greatest(coalesce(p_limit, 8000), 1), 8000)
$$;
revoke all on function public.gis_features_in_view(text, float8, float8, float8, float8, float8, int) from public, anon;
grant execute on function public.gis_features_in_view(text, float8, float8, float8, float8, float8, int) to authenticated;
