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
