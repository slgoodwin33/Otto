# Layers by type, libraries, field types, shape editing, landmarks, big layers (design for Samuel's yes)

Samuel, Dec 27 (relayed from his chat, his words):
- "Every Layer/asset should be organized by it's asset type or layer type."
- "my layer administration page should be a table of every layer I've uploaded … upload a GEOJSON or a CSV … a dropdown of every feature class."
- "a library manager in administration where I manage libraries/domains for fields … field types … like OpenGov or arc pro, … decimal number date date and time or if it's a lookup field that would be tied to a library."
- "I should have a way to update the geometry in app."
- "For dad's house, this should be a layer of my landmarks or something like that."
- "The parcels layer should be all the parcels of the towns I care about … we'll practice uploading with that layer."

**Status (Dec 28):** all six database steps applied on Samuel's yes (migrations `20261228100000`–`100500`; B4 bulk upload needed none) and the app parts shipped in build next-2026-12-28.1. Not done yet: drawing a place's footprint on the map layer (it can be drawn and saved; the Landmarks layer still draws points). Was: a design only; nothing here was applied. Every step adds; nothing is dropped, renamed or deleted. Each step is its own migration and its own build, so he can say yes to some and not others.

## Already shipped without a database change (build next-2026-12-27.4)
- Big layers load whole. The API gives at most 1,000 rows per request, so the map reads them in pages. An imported layer is kept on the phone (IndexedDB) and downloaded again only when its row count or highest id changes. An import over 5,000 features draws from zoom 12, and a failed batch is retried.
- The Layers panel lists every base layer: one per asset class with assets, and one per layer type. A layer he hasn't made yet shows unticked, and ticking it makes the layer. Groups are by asset class / layer type, each with an icon.
- Small map buttons for base maps, location, legend and compass. The Legend lists the layers that are on and how each is drawn; the panel no longer shows legends under its rows.
- A count bubble on stacked points. The tapped feature is highlighted in his accent colour, grows on the tap and fades when closed. Paging the popup changes the highlighted symbol.

## What I looked at in his data (Dec 27)
- `fields`: 138 fields: text 65, num 24, int 14, date 12, **choice 7** (their values live inside each field), list 4, bool 4, cents 3, usd 2, year 2, records 1.
- `asset_classes`: 9 classes, all with assets: Vehicle, Electronics, Musical Instrument, Clothing, Accessory, Jewelry, Furniture, Sporting Goods, Appliance. There is no "feature class" apart from these.
- Assets: 53 assets; **1 has no type** (AS-00052, already waiting on him).
- `locations`: 7 places (name, address, lat/lng, radius, parent). There is no kind column, so "Dad's house" can't be marked as anything yet.
- `layer_sources`: 16 columns. They include a `folder` (free text), which is what groups imported layers today; there is no type.

## Borrowed from
- **ArcGIS Pro geodatabase domains.** A *coded value domain* is a list of code + description, shared by many fields; a *range domain* is a min/max. Fields keep the code; renaming a description renames it everywhere. Also its field types: Short/Long Integer, Float/Double, Date, Date only, Time only, Text, plus subtypes. The library and field-type parts follow this.
- **OpenGov (Cartegraph) asset classes.** Every asset belongs to exactly one class and type, and lookups are managed lists in admin. "Every asset has a type" and the library manager follow this.
- **QGIS value maps and relation references.** A field shows the label and stores the code, or stores a link to another record. Otto's linked-record field already works this way.
- **terra-draw** (MIT, MapLibre adapter) for drawing and reshaping shapes on a phone (touch, snapping, undo). I'd bundle it like shpjs.

## The steps

### B1. Libraries (domains) and the Library manager (Admin › Libraries)
- Adds a table **`libraries`**: key, name, kind `coded` | `range`, min / max for ranges, description, sort.
- Adds a table **`library_values`**: library, code, label, sort, active, colour, icon, optional parent value for sub-lists.
- Owner-only RLS and `change_log` on both.
- Values are never deleted, only retired (`active = false`), so old records keep a label.
- The app gets an Admin › Libraries page: list the libraries; add, rename, reorder and retire values; see how many records use a value.
- Seeded with:
  - **Feature classes**: the 9 asset classes, each value linked to its `asset_classes` row; plus layer types for what isn't an asset: Parcels, Landmarks, Boundaries, Historic, Trails and roads, Water, Imported (he renames or adds his own).
  - **Place types** for B6.
- The 7 choice fields stay as they are. Each gets a "Make this a library" button: it copies the field's values into a new library and points the field at it. One field at a time, only on his tap.

### B2. Field types like ArcGIS Pro / OpenGov
- Widens `fields.type` with **`datetime`** (date and time) and **`lookup`** (tied to a library), and adds **`fields.library_id`**. A range library can also check a number field (e.g. 0 to 100).
- The Structure type list becomes: Text, Long text, Whole number, Decimal (with places), Money, Date, Date and time, Yes / no, Lookup (library), Linked record, Calculated, Photo, Location, List, Rows.
- "Choice" is kept for the 7 fields until each is turned into a library.
- A lookup shows the label and stores the code. Its picker lists only active values.

### B3. Every asset and every layer has a type
- **Layers:** adds **`layer_sources.feature_class`** (a Feature classes value) and **`map_sets.feature_class`**, so his own layers can be filed too.
  - Filled in from what's known: an asset-class layer gets its class; parcels files get Parcels.
  - Panel, Admin › Layers and Legend all group by it, from the same column.
- **Assets:** `asset_type_id` becomes required once AS-00052 has a type. That is a `not null` check, nothing removed; it needs his pick for AS-00052 first.
  - The asset form and CSV import already ask for a type; an import row without one is refused with the row number.

### B4. Admin › Layers as a table, with upload there (bulk too)
- Code only, plus B3's column.
- One row per layer: name, feature class (dropdown from the library), kind (uploaded / outside service / built in), features, geometry, from zoom, folder, uploaded on, hidden.
- Each row has: export GeoJSON / CSV, replace the file, undo the upload, and the layer's own fields.
- Upload moves here from Import:
  - **GeoJSON**, zipped shapefile or KML becomes a layer.
  - **CSV** with lat / lng (or WKT) columns becomes a point layer, or **assets of a chosen type** (the existing asset CSV import, offered from the same button).
  - The feature class is picked before the upload.
- **Bulk upload** (Samuel, Dec 27):
  1. Pick several files at once.
  2. Each shows as a row before anything is saved: file, layer name (editable), geometry, feature count, fields, feature class (dropdown), name-by field, or the reason it can't be read.
  3. "Upload all" loads them one after another, each with its own progress. One bad file is marked and skipped, and the rest carry on. A file that fails part-way can be undone from Import history, as today.
  4. An option "Add to an existing layer" appends a file to a layer already there, matching on a key field such as `parcel_id`, so a town can be added or replaced later without duplicates.

### B5. Big layers drawn by view (for the parcels towns and the Acworth map)
- **What works today (after build .4):** a full town (Beverly, 11,580 lots, 6.4 MB) draws completely.
  - The first time it's about 12 reads (a few seconds on LTE); after that it comes from the phone's copy.
  - All four towns on at once (34,442 lots, about 19 MB) also works, but the phone holds every lot in memory.
- **Proposed:** a function **`gis_features_in_view(layer, west, south, east, north, zoom)`**.
  - It runs as the caller (owner-only RLS still applies) and uses the existing spatial index on `gis_features.geom`.
  - It returns the features in the box, simplified for the zoom (`ST_SimplifyPreserveTopology`) and capped at 8,000.
  - Layers over 20,000 features (or set to "by view" in Admin › Layers) then load the view only, from zoom 13, and refresh as the map moves. The others keep the whole-layer phone copy.
- **Files that suit the upload best:**
  - **Format:** GeoJSON, WGS 84 (EPSG:4326), Polygon / MultiPolygon, **coordinates rounded to 6 decimals** (about 10 cm, roughly 30% smaller).
  - **Size:** **one file per town, up to about 15 MB.** The `gis` bucket takes 100 MB, but the iPhone reads the whole file into memory before saving it in batches of 400.
  - **Fields** (flat strings and numbers, no nested objects):
    - `parcel_id` (unique per town; used to replace a town later without duplicates);
    - `address`, `town`, `state`, `use`, `lot_acres`, `year_built`, `assessed_value`, `source`, `source_date`;
    - no owner names.
  - **How to name the features:** pick `address` under "Name features by".
  - **Practice file:** a 900-lot file goes through Import (or Admin › Layers after B4) today in 3 batches.
- **Combined parcels (Samuel, Dec 27: one layer with a town field, not one per town):** Brighton, Marblehead, Salem, Beverly, Acworth, Norwich, Lebanon and Mascoma (NH) as **one layer**, with `town` and `state` fields.
  - That is about 45,000 to 50,000 polygons in a file of about 25 MB.
  - Limits checked: the per-layer limit is now 250,000 (it was 20,000), and the 1,000-row cap is handled by paging (build .4).
  - The upload is about 125 batches of 400, a few minutes on Wi-Fi; keep Otto open while it runs.
  - **Filter and colour by town** work as for any field: a condition `town is Beverly`, and Colour by › Town, unique values.
- **Without B5,** the whole layer is downloaded once (about 50 reads, ~30 MB) and kept on the phone. That works on a recent iPhone, but it holds every lot in memory and the first load takes a while.
  - **With B5,** the phone asks only for the lots in view.
  - **I'd apply B5 before the combined file goes up**, or upload it and turn it on only once B5 is in.
- **Which feature class:** I agree with the other chat's suggestion: a layer type **Land**, with **Parcels** under it (a child value in the Feature classes library). Parcels aren't things he owns, so they aren't an asset class. Boundaries (town lines, wards) and zoning would go under Land too.

### B6. Landmarks (Dad's house)
- The suggestion from the other chat, which I'd follow: build on **`locations`** (his places, "My places"), so a place is never stored twice.
- Adds **`locations.place_type`** (a Place types value: Home, Family, Friends, Work, Landmark, Historic site, Trailhead, Favourite) and an optional **`locations.geojson`** for a footprint (a house lot, a trail).
- "Landmarks" is then a ready-made layer: My places where the type is one of the landmark types, coloured by type.
- Dad's house is a place with type Family.
- No new table.

### B7. Editing a feature's shape in the app
- Edits:
  - **Points** (assets, places): drag the dot, or "Move here" to the phone's position.
  - **Shapes** (imported GIS features, place footprints, zones): reshape vertices, add / delete a vertex, move, draw a new one.
- **Undo** while editing (steps) and after saving (the history).
- Phone-first: a full-screen edit bar (Save / Cancel / Undo / Redo), with a magnifier under the finger while dragging a vertex.
- The database part: a **`log_change` trigger on `gis_features` for UPDATE and DELETE only**, so an imported town doesn't copy 10,000 rows into `change_log`, but every edit can be undone.
- Assets, places and zones already log their changes.

## Live layers (code, no database change unless noted)
- **Live flights** loads once `flights-live` is deployed. That needs his **OpenSky client ID and secret** (saved as Edge Function secrets in Supabase, never in chat) and his **yes to deploy**. Nothing else is missing in the app.
- Free, no-key candidates he can add himself today as outside layers (Admin › Layers › Add an outside layer):
  - **RainViewer** weather radar (XYZ tiles, updated every 10 min).
  - **NOAA nowCOAST** radar and satellite (WMS).
- Candidates needing a small code layer (GeoJSON feeds, no key):
  - **NWS weather alerts** (api.weather.gov);
  - **USGS earthquakes** (last day);
  - **NOAA tide stations** (Beverly / Salem harbour).
- Needs a free key:
  - **MBTA vehicles** (Commuter Rail to Beverly, buses), live positions every 10 s.

## The question
Which of B1 (libraries), B2 (field types), B3 (a type on every layer, and required on assets once AS-00052 has one), B5 (the by-view function, best before the combined parcels file), B6 (place type + footprint on places) and B7 (an edit-history trigger on imported features) should Lead add? B4 (layers table + bulk upload) is code once B3 is in.
