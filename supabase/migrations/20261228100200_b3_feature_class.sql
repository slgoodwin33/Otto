-- Samuel's yes, Dec 28 ("yes, add all six, as designed in docs/proposals/layers-libraries-editing.md … Delete and drop nothing").
-- Additive only: nothing is dropped, renamed or deleted.
-- B3. Every asset and every layer has a type. Layers store a Feature classes code (library_values.code of feature_classes);
-- the Layers panel, Admin › Layers and the Legend group by it. Every asset has an asset type (AS-00052 got one Dec 27; 0 left without).

alter table public.layer_sources add column if not exists feature_class text;
alter table public.map_sets add column if not exists feature_class text;

-- filled from what's known: a layer of one asset class gets that class
update public.map_sets m set feature_class = v.code
from public.library_values v join public.libraries l on l.id = v.library_id and l.key = 'feature_classes'
join public.asset_classes c on c.id = v.asset_class_id
where m.feature_class is null and m.definition ->> 'source' = 'assets'
  and exists (select 1 from jsonb_array_elements(coalesce(m.definition -> 'where', '[]')) w
              where w ->> 'field' = 'asset_class' and w ->> 'op' = 'eq' and w ->> 'value' = c.name);
update public.layer_sources set feature_class = 'imported' where kind = 'gis' and feature_class is null;

do $$ begin
  if exists (select 1 from public.assets where asset_type_id is null) then raise exception 'an asset has no type'; end if;
end $$;
alter table public.assets alter column asset_type_id set not null;
