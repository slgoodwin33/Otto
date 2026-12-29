# Review: layer and asset tables (Dec 29)

Samuel, Dec 28: "Make sure the database is staying organized like tables especially now with layers and assets."

**This is a review only. No table, column or row was changed for it, and nothing is dropped or changed until he says yes to a named item below.**
Counts were read from Personal Database on Dec 29.

## 1. What each fact is and where it lives now

| Fact | Lives in | Also copied to | Verdict |
|---|---|---|---|
| A thing he owns | `assets` (53) | the side tables `asset_vehicles` (2), `asset_clothing` (2), `asset_electronics`, `asset_instruments` add per-class details | OK: one row per thing; the side tables hold only extra columns |
| Its class › group › type | `asset_types` → `asset_groups` → `asset_classes` (10) | `v_asset_inventory` joins them (a view, not a copy) | OK |
| A feature class (the Layers panel headings) | the Feature classes library, `library_values` (23 values) | **`asset_classes` (10)**: each of the 10 is also a Feature classes value, linked by `library_values.asset_class_id` (all 10 linked) | **Kept twice** (C4 below) |
| Where a thing is | `assets.location_lat / location_lng` (a pin: 2 things) **or** `assets.location_id` → `locations` (a place: 35 things linked) | `v_asset_inventory.lat / lng` picks the pin first, else the place (`location_basis` says which) | OK, one rule; 35 things have a location, 18 have none (shown in the table as "No location" since this build) |
| A map layer (what the panel lists) | `map_sets` kind `layer` | — | OK |
| Where a layer's data comes from | `layer_sources` (55: tables, uploads, outside services) | `map_sets.source_key` and `map_sets.definition.source` both name it | **Small duplicate**: two fields hold the same key (L1) |
| A layer's feature class | `map_sets.feature_class` (what the panel uses) | `layer_sources.feature_class` (the upload's class); they match on every uploaded layer today (0 differ) | **Kept twice** (L2) |
| A layer's type (Asset / Reference) | an assets layer is always Asset; an uploaded layer: `layer_sources.definition.layer_type` (44 rows) | `map_sets.definition.layer_type` on the 9 asset layers (written Dec 28) | **Kept twice**: the app now reads only the first; the 9 copies are harmless but unneeded (L3) |
| Uploaded features | `gis_features` (34,442 Parcels + 17 Acworth layers), shape in `geojson` and generated `geom` | — | OK (`geom` is generated, so it can't disagree) |
| An import of assets | `import_batches` (1: IB-00001, undone Dec 29 02:13) | — | OK |
| Field definitions | `fields` (138) | stored layouts hold only paths | OK |

## 2. Recommendations (each needs his yes by its name)

- **C4: one list of feature classes.** Make the Feature classes library the only list of names. `asset_classes` would keep its own columns (layout, side table, colour, order), but take its name from the linked library value. Nothing is deleted. Today a rename has to happen in two places, and the doubled land_2 / parcels_2 values on Dec 28 show how easily two lists drift apart. **Database change:** a trigger that keeps `asset_classes.name` equal to its library value's label, or a view; no column dropped.
- **L1: one field for a layer's source.** Keep `map_sets.source_key` as the one, filled from `definition.source` where it's empty, and have the app write only it. **Change:** an update of existing rows (no column dropped), then app code.
- **L2: one home for a layer's feature class.** An uploaded layer's class lives on `layer_sources`; `map_sets.feature_class` would only override it when set by hand in Admin › Layers. **Change:** app code only.
- **L3: the 9 `map_sets.definition.layer_type` copies.** Leave them (harmless) or clear that one key. **Change:** a data update of 9 rows, reversible.

## 3. Old tables: still read, so not safe to retire yet

He asked about tables that "nothing reads". These three are each still read or linked:

| Table | Rows | Still read by | Linked from |
|---|---|---|---|
| `wardrobe_items` | 2 | Ask Otto (`otto-chat`: the closet snapshot and its "add a record" tool) | `receipt_items` (2 rows), `wear_log`, `saved_outfit_items`, `trip_items` (0 rows each) |
| `clothing_types` | 67 | `otto-tools` (garment ID uses its list of types) | `wardrobe_items.type_code` |
| `vehicles` | 1 | Vehicle › Add a car writes a row here first (`vehicle.js`), and `v_assets_vehicles.legacy_vehicle_id` | `vehicle_services` (1 row), `documents` (1 row), `fuel_logs` (0) |

Retiring them is several steps, and each needs his OK:
1. Move the clothing and the car to assets (the 2 wardrobe items → `asset_clothing`, the receipt links → assets).
2. Change `otto-chat` and `otto-tools` to read assets. That is an Edge Function deploy, which needs his OK.
3. Stop Vehicle writing `vehicles`, which needs the `asset_vehicles` insert block lifted (already waiting on him).
4. Only then rename the old tables (e.g. `old_wardrobe_items`) for a month before anything is dropped.

## 4. Not done here

- Design D (`assets.gis_feature_id`, an upload of type Asset making each feature an asset) waits for his own yes.
- The land_2 / parcels_2 library values were set inactive by the other session on Dec 28, not deleted; whether to delete them is still his call.
