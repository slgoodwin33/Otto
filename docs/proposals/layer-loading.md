# Loading a layer: check, load log, global key (design C)

**Status (Dec 28):** C3 applied on Samuel's yes ("Yes, add it"; migration `20261228110000_c3_gis_global_id`, app in build next-2026-12-28.3). C1 and C2 are a design only and wait for his yes. Every step adds: nothing is dropped, renamed or deleted.

What he asked for (Dec 28): "every layer should get an ID field and maybe a global key for the database too", and "Maybe that's a step in administration when loading a layer, like making sure a layer is good to be uploaded. Open gov has like load logs you can look at from each import."

Already live (build next-2026-12-28.2, app only): every uploaded feature gets a `gis_id`. A file's own ID is kept. A feature without one gets a UUID, and a replaced feature keeps its old ID.

What's there now (read from the database, Dec 28):
- 117 tables: 104 have a bigint `id`, none has a UUID `id`, and 55 have a code (TD-00012, AS-00052…).
- `change_log` points at rows by `table_name` plus `row_id` (bigint).
- `import_batches`: `id`, `code` (IB-00001), `kind` (only `'assets'` is allowed), `file_name`, `asset_type_id`, `mapping`, `row_count`, `created_at`, `undone_at`.
- `gis_features.import_batch_id` references `import_batches` but is never filled. A GIS upload is recorded only by its `layer_sources` row, so adding a file to an existing layer leaves no record of its own.

Borrowed from:
- **ArcGIS:** ObjectID (the local row number), GlobalID (a UUID per row, never changed, used for relationships and sync) and the source's own key field. Also its Data Reviewer / Check Geometry ideas.
- **OpenGov and Socrata data loads:** every import run is a record you can open later, with rows read, loaded, skipped and failed, each failure's reason, and the file.
- **ogr2ogr:** a skip-failures load that reports what was skipped instead of stopping.

## C1. Check before saving (app only)

Each file in Admin › Layers › Upload gets a **Check** list before Upload is allowed. Each line is **Pass**, **Warning** (can still upload) or **Stop** (can't upload until fixed), in plain words:

| Check | Pass | Warning | Stop |
|---|---|---|---|
| ID field | `gis_id` (or the field picked as the ID) present on every feature, no repeats | some blank: "12 features have no ID; Otto will give them one" | repeated IDs: "ID 104-22 is on 3 features" (with a "Use a new ID for every feature" button) |
| Shapes | every geometry valid | self-crossing rings, empty parts: "4 shapes cross themselves (they'll draw, but areas may be off)" | no geometry at all, or a type Otto can't draw |
| Where they are | all inside the expected area (New England by default; a layer's own extent when adding to it) | some far away: "3 features are in the Atlantic: the file may be in another coordinate system" | all outside the world (State Plane numbers as degrees) |
| Fields | types read the same on every feature | mixed: "acres is a number on 900, text on 4" | none |
| Blanks | | a field empty on every feature: "owner is always empty" | none |
| Matches (adding to a layer) | "1,204 will be replaced, 38 added" | none of them match: "nothing matches on parcel_id: check the field" | none |
| Feature class | set | not set: "it will go under Imported" | none |
| Size | | over 20,000 features: "it will load by view from zoom 13" | over 250,000 |

Checks run in the browser on the file (nothing is saved). Geometry validity is checked by a small ring test in JS. If he wants PostGIS's exact answer too, a later step can add a read-only RPC.

## C2. Load log (database: one additive migration)

One log for every import, assets and GIS alike, kept in the table that's already there:
- `import_batches.kind` check widened to allow `'gis'`.
  - This was not approved before (Dec 27). It's part of this yes.
- New columns on `import_batches`, all nullable or with defaults:
  - `layer_key` text (references `layer_sources.key`);
  - `mode` text: `new` | `append`;
  - `match_field` text;
  - `rows_read`, `rows_added`, `rows_replaced`, `rows_skipped`, `rows_failed` int default 0;
  - `checks` jsonb: the C1 results as shown;
  - `failures` jsonb: up to 500 `{row, id, reason}`;
  - `file_path` text: the original in bucket `gis`;
  - `finished_at` timestamptz;
  - `status` text: `running` | `done` | `stopped` | `undone`.
- The importer makes the batch row first. Every feature it inserts or replaces carries `import_batch_id`, the row is updated as it goes, and it's finished at the end. A stopped upload says where it stopped.
- **Admin › Import history** lists every batch, newest first, and each opens to the log: file, layer, when, new layer or added to, the counts, the checks, each failed row with its reason, and **Undo**.
  - Undo for an added batch removes only that batch's new features.
  - Undo for a replaced feature puts its previous shape and fields back from `change_log`. The B7 trigger already keeps them.
  - Undo never deletes the file.
- Existing GIS layers get no backfilled batch. Their `layer_sources` row stays their record, as now.

## C3. Global key (database: one additive migration)

- **`gis_features.global_id uuid not null default gen_random_uuid()`, unique.** It's set by the database, never by a file, and never changed: the same feature keeps it through edits and replacements.
  - `id` stays the row number. Nothing that uses it changes.
  - `properties.gis_id` is the source's own ID: what the file says, which may be a parcel number.
  - `global_id` is Otto's identity for the feature.
  - These are three different facts, so nothing is stored twice.
- With `global_id` in place, the app stops making UUIDs for files with no ID and shows `global_id` as the ID instead. A file's own `gis_id` is still kept.
- **Record tables** (tasks, assets, places…) get no UUID. Their code is already the human-readable global key: one prefix per table plus a number. Before relying on that, a read-only query checks that no prefix is used by two tables.
- **Lookup, junction and log tables** (the 62 without a code) get nothing.
- Adding the column fills the existing rows (about 34,900 today) in a few seconds, but it briefly locks `gis_features`. Apply it when no upload is running.

## Order

1. C1 (app only) can ship without a database change.
2. C2 and C3 are one migration each, applied on his yes, with their app parts in the same build.

To approve, the words could be: "yes, add C2 (load log) and C3 (global_id on gis_features) as designed in docs/proposals/layer-loading.md". C1 alone needs only "go ahead with the check step".

## C4. One list of classes (recommendation only; needs its own yes)

**Today** the 9 classes you own things in are stored twice:
- `asset_classes` holds name, code CL-, portfolio, side table, layout and sort. `asset_groups.class_id`, `fields.asset_class_id` and `activity_asset_classes` point at it, and assets, 7 saved layers and code find a class by its **name**.
- The Feature classes library (`library_values`) has the same 9 as values linked by `asset_class_id`, plus the GIS-only classes (Land › Parcels / Boundaries, Landmarks, Historic, Trails and roads, Water, Imported).

Since build next-2026-12-28.4, a class made while importing assets is written to both, linked. Renaming one copy still leaves the other behind.

**Recommendation:** the Feature classes library becomes the one list of class names. `asset_classes` stays as the details of the classes you can own things in.
1. `library_values.label` is the name, edited only in Admin › Libraries. A trigger copies a renamed label one way into `asset_classes.name`, and into the saved layers and assets that use it by name, in the same transaction. Nobody edits `asset_classes.name` directly any more. This is the pattern already used for a car's make and model (`asset_vehicles_name_to_asset`).
2. Every `asset_classes` row has exactly one Feature classes value (a unique `asset_class_id`). A new asset class is always made through the library, as the import form now does.
3. Nothing is dropped or renamed. The table names (`asset_classes`) and field keys (`asset_class`) stay as they are, and only the screen says "Feature class".
4. Later, if wanted: give assets and saved layers the class **code** instead of the name, so a rename touches nothing else. That is a bigger change, with its own design.

Borrowed from ArcGIS (one coded-value domain, with subtypes holding per-type details) and Paperless-ngx (document types as one managed list referenced everywhere).

## D. Asset layers: one record per feature (design only; needs its own yes)

Samuel, Dec 28: "I should also be able to define the layer type like if it's an asset", "I'll re upload all my assets as layers".

Since build next-2026-12-28.6, GIS integration records a **layer type** on each upload (`layer_sources.definition.layer_type`: `reference`, the default, or `asset`), but nothing else changes yet. This design is what `asset` would do.

- **Reference layer:** map only, as now. Features in `gis_features`, a pop-up, attribute table, edit vertices.
- **Asset layer:** each feature is also something he owns or looks after, with Work (tasks), History, value and status. It is still **one record per feature, loaded once**:
  - the shape and the file's fields stay in `gis_features` (geometry, properties, GlobalID);
  - one new link column, `assets.gis_feature_id bigint unique references gis_features(id)`, holds the asset-only facts (status, value, tasks…) on the `assets` row. The file's fields are not copied into `assets.attributes`;
  - the asset's location comes from its feature (a point, or the centroid of a polygon) in `v_asset_inventory`, instead of a second copy in `location_lat` / `location_lng`;
  - the asset's feature class, group and type come from the upload (feature class, then a group and type named after the layer, made as the asset import does now);
  - the pop-up and record show one thing, the feature's fields and the asset's tabs.
- **Today's two copies of the parcels:** IB-00001 (34,442 assets, points only) and layer `gis_my7lv02c6op` (34,442 features with shapes) match one to one on `gis_id`. With D they can be **linked, not loaded again**: set each asset's `gis_feature_id` by `gis_id`, and the asset points are drawn from the shapes. Nothing is deleted. Whether he keeps both is his call.
- **Migration:** one additive migration (the column, a unique index, and the view reading the feature's location). Nothing is dropped.

## Doubled feature classes found Dec 28 (fixed in the app in build next-2026-12-28.6; data not touched yet)

- `land_2` (id 27) was made when the asset import's "New class" named a class Land. The form compared only with asset classes, not the Feature classes list. It is linked to the new asset class Land (asset_classes id 10, the 34,442 parcel assets).
- `parcels_2` (id 26, under Land) was most likely added on Admin › Libraries, which had no duplicate check. Nothing uses it.
- The fix: every path now refuses a name that is already a class under the same parent. A new asset class named like an existing feature class links to that value instead of making a second one.
- **Merge proposal (waits for his OK; nothing deleted):**
  1. Set `land` (id 10) `asset_class_id = 10` and retire `land_2` (active false).
  2. Retire `parcels_2`.

  No layer or map uses either code (checked: `layer_sources` and `map_sets` use `land` and `parcels`). Retired values keep their rows and leave the pickers.

## E. Layers at any zoom (Dec 28; E1 shipped in build next-2026-12-28.8, E2 is a design waiting for his yes)

Samuel, Dec 28, 8:56 PM: "I want layers to load well at any zoom by default. It should be able to load a ton of features and layers at once and zoom quickly."

**Measured** (`next/tests/perf_layers.mjs`, iPhone size 390×844). The test uses 34,442 lots like the real Parcels (9 points each, about 280 bytes of fields), 18.8 MB as JSON, plus 20 more layers (3,700 features), all on at once. The test browser draws with its software renderer, so a phone's GPU should be faster. The fake API answers locally, so download time over the phone network is not included.

| | Before: by view (B5) | E1: whole, kept on the phone |
|---|---|---|
| Lots drawn at zoom 10 | 0 (nothing below zoom 13) | all 34,442 |
| Jump to zoom 10 / 13 / 16 / 18 | ~1.0 / 1.5 / 0.3 / 0.3 s, plus a server call after each move | ~1.0 / 1.2 / 0.3 / 0.2 s, no server call |
| Second visit (from the phone's cache) | a server call per move | the lots back in ~0.2 s (IndexedDB read 130 ms + 40 ms to build) |
| First download | about 1 MB per view | 18.8 MB once, in 35 pages, 6 at a time, drawn as they arrive |

**E1 (shipped, no database change):**
- every imported layer is read whole, kept on the phone and drawn at every zoom by the map's own tiling;
- reading by view is now only for a layer that asks for it (`definition.by_view`) or one over 250,000 features;
- new uploads get no minimum zoom;
- a big layer's map tiles are cut to zoom 16 with less overlap;
- the map draws pages as they arrive (every 0.7 s);
- Parcels' `min_zoom` 13 was cleared (one `layer_sources` field, can be put back).

**What E1 doesn't fix:** the first download of a big layer on a phone network (18.8 MB for Parcels: roughly 8 to 15 s on LTE, once per change), and memory on the phone (about 90 to 240 MB in the test with everything on).

**E2: vector tiles from the database (design only, needs his yes):**
- one function `gis_layer_tile(p_layer text, z int, x int, y int) returns bytea`, `security invoker` so RLS still applies;
- it uses `ST_AsMVT` / `ST_AsMVTGeom` over `gis_features` (geometry already in `geom`, indexed), with `ST_Simplify` for the zoom and only the display and style fields in the tile;
- the map asks for tiles through a MapLibre `addProtocol` handler that calls it with his sign-in, and keeps tiles in IndexedDB;
- **effect:** the first view of any layer is a few small tiles instead of the whole file, any size of layer works, and memory stays low;
- **trade-offs:** each new area needs a call to the database (cached afterwards); tapping a feature reads its full fields by `id`.
- **database change:** one function. The GIST index it needs is already there (`gis_features_geom_idx`, checked Dec 28). No table or column changes, and nothing dropped.
