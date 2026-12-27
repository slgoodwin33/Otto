# Edit in place, field types, Admin, layers, 3D base maps (plan, Dec 26)

Samuel, Dec 26: "I want to be able to edit fields directly from the side panel, I should have field types, and a more built out
administration page for the app. Import/export, structure manager, layout manager, layer manager, and I want to load in all the
layers the right way. I also want … how every base map you choose in Apple Maps starts off in 2d but you can pan with your fingers
into 3d and see accurate vegetation and 3d and buildings … and it looks so damn crisp too."
To-dos: **TD-00190** (edit in place, field types), **TD-00191** (Admin), **TD-00192** (3D base maps).

**Status:** Steps 1 and 3 are live in next-2026-12-26.3: edit in place, and the map tilting into 3D with OSM buildings and a compass. Step 2 is partly done (note, url, email, phone; still to do: record, photo / file, location, calc). K–O: Samuel said yes Dec 26 ("Yes, all five"); applied the same day (migration `20261226200000_fields_layers_settings`). Step 4 (Admin: Structure, Layouts drag + preview, Layers, GIS import as a layer, export per layer, Settings › Google Maps key) is live in next-2026-12-26.5. next-2026-12-27.1 adds: outside services (ArcGIS REST, XYZ, WMS) as layers, shapefile (zipped, State Plane converted) and KML import, Export everything (one zip), classes / groups / types in Structure, photo and location field types. Not yet: linked-record and calculated field types, the heading cone. Step 5 waits for his Google key.

## What the code shows today
- Layouts (TD-00188) are data: 8 classes and 11 activities in the database. Sections are edited with a form per section, not in place.
- `asset_types.field_defs` is empty on all 87 types. A type's own fields come only from an import.
- Layers are in two halves. What a layer *is* (table, geometry, fields, popup) is code: 17 sources in `js/sources.js`. How it is *shown*
  (style, filter, colour by) is `map_sets` rows: 24 layers, 16 work layers, 18 views and 10 workspaces. So "load in all the layers the
  right way" reads as moving the code half into the database and giving both halves one manager, and that is what the code suggests too.
- Import makes new asset types only (`import_batches`: none so far). There is no export.
- **The map already allows 3D, but only after tapping 3D.** In 2D, `map.js` turns off two-finger tilt and rotate
  (`dragRotate: false`, `disableRotation()`). That is why it doesn't feel like Apple Maps. There are no 3D buildings yet.

## Order of work
1. **Edit in place (no database change).** Tap a value in the side panel → the input its type calls for, right there; Enter or
   tap away saves, Esc cancels. A failed save puts the old value back and says why. History keeps working (the change log is a trigger).
   This covers layout fields and every record's general fields: tasks (title, status, priority, due), people, places, money. Section
   Edit stays for typing many fields at once.
2. **Field types (no database change; they live in the layout format).** On top of text · int · num · year · date · bool · choice ·
   usd · cents · list · records, add: **url**, **email**, **phone** (tap to call), **record** (a link to another record, with a
   picker), **photo / file** (Storage, like the asset photo), **location** (a point picked on the map), and **calc** (read-only, a
   formula over other fields, using the `eval_formula` the automations already use).
3. **Map gestures and 3D buildings (no database change, no key).** Every base map starts flat. Two fingers tilt into 3D and rotate
   at any time. A compass shows the heading (tap → north up) and a 2D button flattens. **3D buildings** come from the OpenFreeMap
   tiles Otto already uses (OSM building heights, `fill-extrusion`), coloured by tokens. They appear as you tilt, and Otto's own layers stay on top.
   Terrain stays as now. Street labels already lie on the roads in MapLibre. The location dot gets a heading cone.
4. **Admin, in this order:**
   - **Structure:** classes › groups › types › fields. Add, rename, reorder, hide. It warns, with a count, when a field already holds data, and never deletes a field that does.
   - **Layouts:** the JSON editor (live now) becomes drag-to-arrange sections and fields, with a live preview on a real record of that class or activity.
   - **Layers:** one list of every layer, with source, geometry, symbols, labels, popup, zoom range, folder, order and on/off by default.
   - **Import / Export:** keep the present import with Undo. Add import of a GIS file as a plain layer (not only as a new asset type). Add export as CSV / GeoJSON per layer or for everything (a zip).
5. **Google photorealistic 3D, as a prototype behind a switch** (needs Samuel's key, below). The current map keeps working. I'd try
   Photorealistic 3D Tiles drawn by deck.gl inside MapLibre first, because Otto's layers, popups and the car stay as they are, then compare it with
   CesiumJS and Google's own 3D map element on: the feel of the tilt, sharpness, speed on his iPhone, and how Otto's layers sit on it.
   Places Google hasn't photographed in 3D fall back to step 3's terrain, imagery and OSM buildings.
6. **Trees and vegetation outside Google's coverage:** public lidar (MassGIS has statewide lidar and tree canopy) as an extra layer.
   That's research first: I haven't checked what MassGIS serves today or in what form.

## Database changes to approve (additive only: nothing dropped, renamed or deleted)
| # | Change | Why |
|---|---|---|
| K | `fields`: one row per field: scope (asset class / asset type / activity / record type), key, label, type, where it is stored, unit, options, required, hidden, sort | One place for every field. The side panel, table, filters, import mapping and export all read it. Layouts then name fields by key. Today's `field_defs` are all empty, so nothing moves |
| L | `layer_sources`: what a layer is: kind (Otto table / imported file / outside service: XYZ, WMS, ArcGIS REST, GeoJSON URL), table or URL, geometry, fields, popup, labels, zoom range, folder | The code half of the layers moves into the database. Seeded from the 17 sources in `js/sources.js`, which stay as the fallback, like `layouts.js` |
| M | `map_sets` (kind layer) gets `source_key` and `sort` | Each of the 24 layers points at its source and has an order. The `definition` already holds style, filter and folder |
| O | `app_settings` (key, value jsonb), owner-only | Settings that follow him between devices, first the Google Maps key, so it never goes into the public repo |
| N | `gis_features` (layer, geometry, properties jsonb, import batch) and a private Storage bucket `gis` for the original files | An imported GIS file becomes a layer without inventing an asset type. Import Undo removes only that batch's rows, as today |

RLS on every new table, owner-only, copied from an existing policy. Each will be planned and tested on a throwaway Postgres
before it touches the real database.

## What I need from Samuel
1. **Yes / no on K–O** (or on some of them).
2. **For step 5, a Google Maps Platform key.** I can't create it, and it needs his billing:
   1. Go to console.cloud.google.com, sign in, and create a project called "Otto".
   2. Billing → link a billing account (a card is required even within the free amount).
   3. APIs & Services → Library → enable **Map Tiles API**. If we try Google's own 3D map element, also enable **Maps JavaScript API**.
   4. APIs & Services → Credentials → Create credentials → API key, then **Edit**:
      - Application restrictions → **Websites** → `https://slgoodwin33.github.io/Otto/*`, plus `http://localhost:8765/*` for the tests
      - API restrictions → **Restrict key** → only Map Tiles API (and Maps JavaScript API if enabled)
   5. **Cap it.** APIs & Services → Map Tiles API → Quotas → set the daily limit of root tile requests well inside the free monthly amount (e.g. 30 a day).
      Billing → Budgets & alerts → a $1 budget with an email alert.
   6. **Don't paste the key in chat.** Type it into **Admin › Settings › Map keys** (a field I'll add with change O below; it's stored
      owner-only and read by the browser). A Maps key is a browser key, so what protects it is the website restriction and the cap,
      not hiding it. That is also why it doesn't go into the public repo.
   The prices and free amounts above came from the session that relayed this. I couldn't check Google's pages from here, so he should read them on the console's pricing page before linking billing.
3. Later: whether the lidar trees are worth an evening of research (step 6).
