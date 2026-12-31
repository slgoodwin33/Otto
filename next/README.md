# Otto (new) — a GIS-centric rebuild

Otto, built around the map. Since Dec 20 it is the only version (the old one-file app is retired; `/old/` forwards here).

- **Database:** since next-2026-12-20.1 (Samuel, Dec 19: the move to a new database is off) it runs on **Personal Database**
  (`qqsexwiqhaaimxuswsei`), the same data as the old app. New schema for it is additive only, in the repo's root
  `supabase/migrations/` (Dec 20: inventory, 3D models, apartment import, `20261220000500_gis_work_admin.sql`).
  The empty project "Otto" (`wjopvobliryldmnavwho`) is unused; its design files were removed from the repo on Dec 20 (in git history).
- **App:** `index.html` + plain ES modules, no build step. MapLibre GL 5.24.0 from unpkg, OpenFreeMap / Esri basemaps.
- **Build:** `APP_BUILD` in `js/config.js` (`next-YYYY-MM-DD.N`).
- **Design tokens** (since next-2026-12-20.3): `css/tokens.css` is Samuel's OTTO design tokens v0.1. `otto.css` uses only its
  semantic tokens (its old names are aliases). Light / dark / match device and 14 accents (blue default) in Settings › Appearance and the account card
  (`js/theme.js`, saved in localStorage, applied before first paint). Map: the 8 `--layer-*` colours, yellow `--map-select`,
  halos follow the basemap; with no basemap chosen the map follows the theme.

## Layout
```
┌ header ─ [OTTO ▾ Map]  <page tabs of the current module>  ·  search  ·  Ask Otto  ·  account ─────────────────────┐
├ side panel ┬──────────────────────── THE MAP ──────────────────────────────────────────────────┬ record panel ┤
│ Layers ‹   │ ╭────────╮                                                                        │ fields       │
│ [view ▾] ⋯ │ │Layers  │  ← the button panel floats on the map, beside the open side panel       │ show on map  │
│ 2 of 5 on  │ │Ask Otto│                                                                        │ linked       │
│ ▾ Vehicle  │ │3D Table│                                                                        │ (flush right)│
│  ☑ ● Jetta │ │AR ◎ ⌖  │                                                                        │              │
│ (flush)    ├─╰────────╯── attribute table (flush to the bottom) ───────────────────────────────┤              │
└────────────┴───────────────────────────────────────────────────────────────────────────────────┴──────────────┘
```
Since next-2026-12-20.5 (Samuel, Dec 20): the **OTTO wordmark** (first O an accent ring, then TTO) is the module menu
(Map · Money · Plan · Body · Kitchen · Assets · People · Docs · More · Admin; arrow keys, Home/End, Escape); the header holds
the current module's pages. **Every module but Map is its own full page.** On the map, **one button panel** holds
everything: Layers and Work on top (each opens its own left panel, one at a time; press the open one again, or the panel's ‹,
for map only), then Basemaps, Locate, Fit all, 3D, Table. Since .6 it **floats on the map** (rounded card) beside the open
panel. Side panels, the table and the record panel touch the screen edges, each attached to the side it came from. iPhone:
the button panel floats top left; Layers / Work rise from the bottom, full width.
**Layers / Work panel layout** (.6, after Samuel's GIS app screenshots): title bar with ‹ · saved view / workspace picker
with ⋯ (save as new, update, delete; a dot = changed since saved) · "2 of 5 layers on" (Work: "Show on the map") and
Add · collapsible groups with a tick for the group and on/total · rows: tick, symbol, name + what it shows
("Tasks where Activity is Repair and Asset is Jetta"), count, style (sliders), ⋯ (Zoom to layer, Attribute table, Remove).
**Start-up guard** (index.html): Pages lets browsers keep files 10 minutes, so right after an update a browser can mix
new and old files and stop. If Otto has not started, it fetches fresh copies of every file and reloads once; if it still
fails, it shows the error and Try again. `main.js` calls `window.__ottoStarted()` once the shell is built.
Since next-2026-12-20.1 (Samuel's UI spec, Dec 19), the same parts everywhere:
- **Layers**: Add a layer (an asset class, or any record type with a location), auto-grouped by asset class; tick to show;
  the arrow opens the style editor (colour, symbol, size, conditions); saved views (layers that are on + the camera). Stored in `map_sets`.
- **Work**: work layers are condition filters on any field (tasks where Activity is Repair and Asset is Jetta); table-only ones
  (bills, subscriptions) have no dots but open in the attribute table; workspaces save a set of them ("Acworth projects").
- **Popup**: a quick look; stacked points page with the arrows in its bottom corner. **Open record** opens the right panel
  (Details · Work · Attachments · History); it stays open and swaps record when another dot is clicked.
- **Attribute table** for any layer (GIS-style, .7): sort by a column (asc → desc → off), drag the grip or Alt+←/→ to reorder
  columns (saved per source), select rows (tap, Shift range, ⌘/Ctrl toggle, checkboxes) shown yellow on the map, Zoom to
  selected, Selected only, Clear, Map extent; Open or double-click opens the record.
- **Colour by** (.7): graduated (green→red ramp, quantile breaks; `abs` for spending, `age` for dates) or unique values, with a
  legend. Conditions accept rolling dates (`today-30`). **Presets** (`"preset": true` in `map_sets`): 22 layers, 16 work layers,
  18 views and 9 workspaces (Spending map, Today, Bills and subscriptions…); they start off and are picked from the picker.
- **Record panel** slides in docked flush on the right; drag its left edge to change the width.
- **Admin**: Import (new asset types by import only: CSV/GeoJSON, guessed column types, the other columns become the type's
  fields), Activities (matrix: activities down, asset classes across, default months), Automations (schedule → makes tasks;
  field calculation → sets a field from a formula; on/off, last/next run, Run now, history linking what each run made), Import history (Undo).
**Since next-2026-12-21.2 (Samuel's walkthrough, Dec 21):**
- **One Layers panel** for map and work layers (sections Assets / Map layers / Work layers, Collapse all). **Add layer** opens
  a page organised by asset class, then Places, People, Money, Plan, Docs, Body, Work (`js/ui/addlayer.js`); there is no
  all-assets layer to add. **Workspaces** save how the map is arranged: layers that are on (both kinds), camera, basemap, 3D.
- **Button panel:** Layers, Ask Otto, 3D, Table, AR; no Fit all. **Map tools** on the map (top right): Basemaps, Locate, Legend (`js/ui/legend.js`), compass. **Map search** floats on the
  map (adds features of layers that are on); the header search stays on other modules.
- **Ask Otto** (`js/ui/chat.js`): chat panel over `otto-chat` (streamed, actions with Undo). **AR** (`js/ui/ar.js`): camera +
  compass + GPS labels for nearby features (500 ft / ½ mi / 2 mi), with a nearest list.
- **Terrain:** AWS Terrarium DEM: hillshade on light / dark; in 3D real terrain on every basemap (imagery draped) and sky.
- **Attribute table:** tabs (Tasks, Projects, each layer that is on), drag the top bar to resize, drag headers (no grips),
  **Columns** menu (show / hide / reorder; `js/ui/columns.js`), also on every module table.
- **Record panel:** hairlines in Details, Work as a task list, asset photo in the header (Add / Change photo → bucket
  `closet`, `assets.attributes.photo_path`), edge resize by drag or ←/→, iPhone bottom sheet with a drag bar.
- **Account icon** opens a small card (theme, accent, All settings, Sign out).
iPhone: header on two rows, the page panel is a bottom sheet (handle: peek · half · full), records open full screen.

## Files
| File | What |
|---|---|
| `js/modules.js` | **The app's structure**: modules → pages → table, columns, sort, search, filter, map layers; `ENTITIES` = every record type. Add a page here and it appears. |
| `js/main.js` | Shell + router. Routes: `#/<module>/<page>[/<entity>:<id>]`. Back = one level up the address. |
| `js/sources.js` | Record sources a layer can show (assets, tasks, transactions, visits, places, people, apartments, trips, flights, zones; table-only bills, subscriptions, projects…): table, select, fields, filters → PostgREST query. |
| `js/map.js` | The map: layers from `map_sets` + `sources.js`, symbols, stacked-feature click, highlight, locate, fit, 2D↔3D, saved camera. |
| `js/ui/layerpanel.js` | The Layers panel (map + work layers): condition editor, style editor, workspace picker, Collapse all. |
| `js/ui/addlayer.js` | Add layers page: tiles by asset class and source, tick existing layers, New layer form. |
| `js/ui/columns.js` | Column order / hidden columns per table, header drag, the Columns menu. |
| `js/ui/chat.js` | Ask Otto chat panel (otto-chat, streamed, Undo). |
| `js/ui/ar.js` | AR view: camera, compass, GPS, nearby feature labels. |
| `js/car.js` | The car on the map: icon, its 3D model from zoom 17 (three.js custom layer), tap → the vehicle. |
| `js/flights.js` | Live flights: while the Live flights layer is on, asks the `flights-live` Edge Function to pull OpenSky for the view (15 s close in, 90 s wide), reloads the layer, shows the status line. |
| `tests/photo_test.mjs` | Asset photos: whole photo for tall and wide, full screen on tap, History "Photo changed" (also `IPAD=1`). |
| `js/layouts.js`, `js/ui/layout-view.js` | Record layouts: the starter layouts of every asset class and activity (seeded into the database by `tools/layouts-sql.mjs`, the fallback when a row has none) and the renderer that draws and edits any layout. Admin › Layouts edits them. Test: `tests/layout_test.mjs`. |
| `js/parcels.js`, `js/ui/parcels-ui.js` | Parcels I visit: looking up visited parcels, a parcel's visits, a visit's parcel (Wrong parcel?). Test: `tests/parcels_test.mjs`. |
| `js/remote.js` | Outside-service layers (ArcGIS REST features / tiles, XYZ, WMS) and ArcGIS queries by box. Test: `tests/remote_layers_test.mjs`. |
| `js/live.js` | Live weather layers (Dec 31, TD-00202 / TD-00203): the radar picks the national mosaic zoomed out and the nearest New England radar's super-resolution picture zoomed in, asks for the newest scan every 2 minutes while it's on and OTTO is in front, and swaps the picture once the new one has loaded; a tap reads the radar (dBZ from the NWS colour bar + scan time), the warnings (fields + NWS text) and snow depth at that spot as pop-up pages. Test: `tests/live_layers_test.mjs`. |
| `js/zip.js`, `vendor/shp.esm.min.js` | Zip writer for Export everything; shapefile reader (shpjs, MIT) for Import. Tests: `tests/gis_import_test.mjs` (fixture `tests/fixtures/zz_hydrants_stateplane.zip`). |
| `js/ui/admin-types.js` | Structure › classes, groups and types. Test: `tests/structure_test.mjs`. |
| `js/cache.js` | IndexedDB copy of big imported layers (read again only when they change). Test: `tests/big_layer_test.mjs`. |
| `js/ui/legend.js` | The map legend: layers that are on and how they're drawn. Test: `tests/gis_test.mjs`. |
| `js/libraries.js`, `js/ui/admin-libraries.js` | Libraries (coded value lists such as Feature classes and Place types; table `libraries` / `library_values`) and Admin › Libraries; lookup fields. Test: `tests/libraries_test.mjs`. |
| `js/ui/new-class.js` | A new feature class or asset class while importing (Upload layers, asset Import). Test: `tests/new_class_test.mjs`. |
| `js/ui/edit-shape.js` | Editing shapes on the map (drag points, + adds one, Delete point, Undo / Redo, Save, Undo after saving); Move a point; a place's Outline. Test: `tests/edit_shape_test.mjs` (also place types and the Landmarks layer). |
| `tests/bulk_upload_test.mjs`, `tests/by_view_test.mjs` | Admin › Layers bulk upload (several files, add to a layer, replace by a field); big layers loaded by view through `gis_features_in_view`. |
| `js/calc.js` | Calculated fields: a small formula parser (no eval): `{field.key}`, + − × ÷ ^, round / abs / min / max / days_since / years_since / days_between; a missing value gives — . Test: `tests/linked_calc_test.mjs` (also linked-record fields and the heading cone). |
| `js/image.js` | `shrink` a photo to a 1600 px JPEG (asset photo, photo fields). Test: `tests/field_types_test.mjs`. |
| `js/ui/admin-layouts.js` | Admin › Layouts: drag-to-arrange editor with a live preview, JSON for typing. Test: `tests/layout_test.mjs`. |
| `js/ui/admin-structure.js`, `js/ui/admin-layers.js`, `js/ui/admin-gis.js`, `js/settings.js` | Admin › Structure (table `fields`), Admin › Layers (table `layer_sources`, export), GIS file import as a layer (`gis_features`), settings that follow you (`app_settings`). Tests: `tests/structure_test.mjs`, `tests/admin_layers_test.mjs`, `tests/gis_import_test.mjs`, `tests/settings_key_test.mjs`. |
| `tests/map3d_test.mjs` | The map tilting into 3D like Apple Maps: starts flat, tilt turns on terrain and buildings, compass, flat again. |
| `js/ui/account.js` | Account card: theme, accent, All settings, Sign out. |
| `js/ui/popup.js` | Map popup with the pager for stacked points. |
| `js/ui/admin.js` | Admin pages: overview, import, activities, automations, import history. |
| `js/api.js` | Supabase auth (password + refresh) and PostgREST/RPC over `fetch`. |
| `js/ui/pages.js` | Data table, Accounts (cards filter the table), Layers (assets by class), Settings pages. |
| `js/ui/calendar.js`, `css/calendar.css` | Plan › Calendar (TD-00161): OTTO's own calendar. Day, Week (Monday to Sunday), Month and List; events made, edited and deleted here (`calendar_events`, source `otto`; repeats as an RRULE expanded for the dates shown, a skipped day in `recurrence_exceptions`); timed tasks as blocks and tasks with only a due date under Tasks due; Calendars: show / hide, rename, colour, add (`calendars`). New York time on any device. Test: `tests/calendar_test.mjs`. |
| `js/ui/dashboards.js` | Overview dashboards (Kitchen, Assets) and Plan › Today. |
| `js/ui/body.js`, `js/body-data.js`, `css/body.css` | Body › Overview: the 3D body (muscles coloured by logged sets, fading over 7 / 30 / 90 days; tap one for its details), the latest Apple Watch / Health numbers with their dates, trends; the chart above the Sleep table. |
| `models/body-male.glb` | The 3D body: 13 muscle groups + other, tendon, bone, one material each. Built by `tools/build-body-model.mjs`; CC BY-SA 4.0, credits in `models/body-male.LICENSE.md` (keep the credit line on the page). |
| `js/ui/money.js` | Money: Overview (accounts, this week's budget spent vs planned, bills, a month's spending by category, trends, goals), Accounts page, an account's details in the record panel. |
| `js/ui/cards.js`, `css/money.css` | Money › Cards (name, last four digits, rewards; a card opens on what it earns today) and Money › Credit score (typed in monthly from the Discover app, in `credit_snapshots`). Never holds a full card number or security code. |
| `js/ui/amount.js` | Transaction amounts: charges red, darker as they grow ($10 / $20 / $40 / $80 steps, `--amount-charge-1…5`), money in green. |
| `js/ui/charts.js` | Small SVG charts (bars, line, month-against-month pace, horizontal bars, KPI tiles), each with a screen-reader table. |
| `js/ui/admin-panel-layers.js` | Admin › Layers › On the Layers panel: every map layer (hidden too) under its feature class; show / hide (kept), rename, feature class, layer type (an uploaded layer's, on its layer source), colour, order. Test: `tests/asset_layers_test.mjs` (also the Asset mark and things with no location). |
| `js/map/core.js`, `layers.js`, `load.js`, `select.js`, `locate.js` | The map, split Dec 31 (TD-00198): start-up / basemaps / 3D / camera; the layer catalog and drawing; reading rows (pages, cache, by view, outside services); taps, highlight, stacks; locate. `js/map.js` re-exports them. |
| `js/ui/admin-overview.js`, `admin-import.js`, `admin-activities.js`, `admin-automations.js`, `admin-history.js` | Admin pages split out of `admin.js` (Dec 31), which keeps the router and the shared import helpers. |
| `js/ui/home.js` | Home, the dashboard OTTO opens on (TD-00208): money, today's events and tasks, health, the car. Test: `tests/shell_test.mjs`. |
| `js/ui/movable.js` | Move / resize the Layers panel, Ask Otto, the legend and the basemap chooser (header drag, corner grip, docked edge width, double-click or Enter to put back; iPhone: the Layers sheet's height; remembered per panel; a drag never reaches the map). Test: `tests/panels_test.mjs` (also the feature class headings). |
| `tests/perf_layers.mjs` | Speed check, not in `run.mjs`: 34,442 lots + 20 layers at iPhone size; prints load, cache and zoom times (`MODE=view` for the by-view way). |
| `js/ui/panel.js` | Record panel on wide screens: docked flush right (edge drag sets the width), or drag by its header to float, resize from the corner, dock back; remembered. |
| `js/ui/vehicle-live.js`, `js/vehicle-live.js`, `js/vehicle-sim.js` | Vehicle › Live: the car reader's readings and the driving screen; freshness, warnings and drives; the made-up drive for tests and the preview. |
| `js/ui/vehicle.js`, `js/vehicle-data.js` | Vehicle module: pages and forms; drive detection, mpg, service and tire status. |
| `js/ui/record.js` | Record side panel (Details · Work · Attachments · History from `change_log`) — drag, resize, dock. |
| `js/ui/attribute-table.js` | ArcGIS-style attribute table under the map: sort, column reorder, selection set, zoom to selected. |
| `js/ui/banks.js` | Banks on Money › Accounts (Plaid): connect, reconnect, sync now, sync on login (after signing in; on opening Otto when the last sync is over 30 minutes old), finishing an OAuth bank's return. |
| `js/theme.js` | Light / dark / device theme and accent (design tokens). |
| `js/ui/search.js` | Header search and the map search (adds an "On the map" group): records across eight sources + addresses (Nominatim). `/` focuses it. |
| `js/ui/signin.js` | Sign in / create the account. |

## First run
1. Open https://slgoodwin33.github.io/Otto/ (forwards to `next/`).
2. Sign in with your Otto account (Personal Database). Forgot it? "Forgot password?" on the sign-in screen emails a reset link.

## Tests
```
next/tests/setup.sh                 # once: MapLibre + axe-core into tests/.cache
node next/tests/run.mjs             # everything, phone and desktop (or: run.mjs bank gis)
node next/tests/shell_test.mjs      # iPhone 390×844
WIDE=1 node next/tests/shell_test.mjs   # desktop 1440×900
node next/tests/rail_test.mjs       # button panel, map search, Add layers page, Ask Otto, AR, account card, module menu, full-page modules (WIDE=1 too)
node next/tests/gis_test.mjs        # layers, style, workspaces, stacked popup, record swap, work layers, table tabs / Columns / resize (WIDE=1 too)
node next/tests/car_test.mjs        # the car on the map (icon → model, tap), sync on open, charge reds, Map button, account details (WIDE=1 too)
node next/tests/cards_test.mjs      # Money: cards, rewards, refusing full numbers, credit score log (WIDE=1 too)
node next/tests/admin_test.mjs      # Admin: import as a new asset type, activity matrix, automations, history + undo (WIDE=1 too)
node next/tests/theme_test.mjs      # Settings › Appearance; axe on every accent in light and dark (WIDE=1 too)
node next/tests/bank_test.mjs       # Money › Accounts banks: connect, reconnect, sync, OAuth return; forgot password (WIDE=1 too)
node next/tests/money_test.mjs      # Money: sync on login, Overview, red amounts, filters, Map button, account details (WIDE=1 too)
node next/tests/body_test.mjs       # Body: the 3D body, picking muscles, period, full screen, dark theme, empty sleep (WIDE=1 too); body_data_test.mjs = its calculations
node next/tests/model_test.mjs      # 3D viewer on an asset, add a model, file checks, popup, Admin › 3D models (WIDE=1 too)
```
The harness serves `next/`, fakes Supabase with in-memory test fixtures (fake `ZZ` data, never written anywhere), and
fakes Plaid Link, and uses a blank offline basemap. Screenshots land in `tests/shots/`. Each run also does an axe-core WCAG 2.2 AA scan per screen.
