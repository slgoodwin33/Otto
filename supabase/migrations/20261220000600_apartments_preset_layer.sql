-- Tabs review (Dec 20): apartment listings leave the More tab and become a map layer.
-- One ready-made layer in map_sets (preset: starts off; he turns it on in Layers). No table is changed.
insert into public.map_sets (kind, name, sort, definition)
select 'layer', 'Apartment listings', 16,
  '{"group": "Places", "source": "apartments", "preset": true, "where": [],
    "style": {"size": 1, "color": "#D6409F", "symbol": "circle"}}'::jsonb
where not exists (select 1 from public.map_sets where kind = 'layer' and definition->>'source' = 'apartments');
