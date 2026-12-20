# Otto (new) — a GIS-centric rebuild

Otto, built around the map. Since Dec 20 it is the only version (the old one-file app is retired; `/old/` forwards here).

- **Database:** since next-2026-12-20.1 (Samuel, Dec 19: the move to a new database is off) it runs on **Personal Database**
  (`qqsexwiqhaaimxuswsei`), the same data as the old app. New schema for it is additive only, in the repo's root
  `supabase/migrations/` (Dec 20: inventory, 3D models, apartment import, `20261220000500_gis_work_admin.sql`).
  The empty project "Otto" (`wjopvobliryldmnavwho`) is unused; its design files were removed from the repo on Dec 20 (in git history).
- **App:** `index.html` + plain ES modules, no build step. MapLibre GL 5.24.0 from unpkg, OpenFreeMap / Esri basemaps.
- **Build:** `APP_BUILD` in `js/config.js` (`next-YYYY-MM-DD.N`).
- **Design tokens** (since next-2026-12-20.3): `css/tokens.css` is Samuel's OTTO design tokens v0.1. `otto.css` uses only its
  semantic tokens (its old names are aliases). Light / dark / match device and six accents (blue default) in Settings › Appearance
  (`js/theme.js`, saved in localStorage, applied before first paint). Map: the 8 `--layer-*` colours, yellow `--map-select`,
  halos follow the basemap; with no basemap chosen the map follows the theme.

## Layout
```
┌ header ─ [OTTO ▾ Map]  <page tabs of the current module>  ·  search  ·  Ask Otto  ·  account ─────────────────────┐
├ side panel ┬ button panel ┬──────────────── THE MAP ────────────────────────────────────────────┬ record panel ┤
│ Layers  or │ Layers        │                                                                   │ fields       │
│ Work       │ Work          │                                                                   │ show on map  │
│ (flush to  │ ─────         │                                                                   │ linked       │
│  the left) │ Basemaps      ├ attribute table (flush to the bottom) ───────────────────────────────┤ (flush right)│
│            │ Locate · Fit all · 3D · Table                                                     │              │
└────────────┴───────────────┴───────────────────────────────────────────────────────────────────┴──────────────┘
```
Since next-2026-12-20.5 (Samuel, Dec 20): the **OTTO wordmark** is the module menu (Map · Money · Plan · Body · Kitchen ·
Assets · People · Docs · More · Admin; arrow keys, Home/End, Escape); the header holds the current module's pages.
**Every module but Map is its own full page** (no map, no button panel behind it). On the map, **one button panel** on the
left holds everything: Layers and Work on top (each opens its own left panel, one at a time; press the open one again for
map only), then Basemaps, Locate, Fit all, 3D, Table; it slides right as a panel opens. Panels, the table and the map touch
the screen edges with no gap, each attached to the side it came from. iPhone: the button panel stays at the left edge and
Layers / Work rise from the bottom beside it.
Since next-2026-12-20.1 (Samuel's UI spec, Dec 19), the same parts everywhere:
- **Layers**: Add a layer (an asset class, or any record type with a location), auto-grouped by asset class; tick to show;
  the arrow opens the style editor (colour, symbol, size, conditions); saved views (layers that are on + the camera). Stored in `map_sets`.
- **Work**: work layers are condition filters on any field (tasks where Activity is Repair and Asset is Jetta); table-only ones
  (bills, subscriptions) have no dots but open in the attribute table; workspaces save a set of them ("Acworth projects").
- **Popup**: a quick look; stacked points page with the arrows in its bottom corner. **Open record** opens the right panel
  (Details · Work · Attachments · History); it stays open and swaps record when another dot is clicked.
- **Attribute table** for any layer, with a "Map extent" filter; a row opens the record.
- **Admin**: Import (new asset types by import only: CSV/GeoJSON, guessed column types, the other columns become the type's
  fields), Activities (matrix: activities down, asset classes across, default months), Automations (schedule → makes tasks;
  field calculation → sets a field from a formula; on/off, last/next run, Run now, history linking what each run made), Import history (Undo).
iPhone: header on two rows, the page panel is a bottom sheet (handle: peek · half · full), records open full screen.

## Files
| File | What |
|---|---|
| `js/modules.js` | **The app's structure**: modules → pages → table, columns, sort, search, filter, map layers; `ENTITIES` = every record type. Add a page here and it appears. |
| `js/main.js` | Shell + router. Routes: `#/<module>/<page>[/<entity>:<id>]`. Back = one level up the address. |
| `js/sources.js` | Record sources a layer can show (assets, tasks, transactions, visits, places, people, apartments, trips, flights, zones; table-only bills, subscriptions, projects…): table, select, fields, filters → PostgREST query. |
| `js/map.js` | The map: layers from `map_sets` + `sources.js`, symbols, stacked-feature click, highlight, locate, fit, 2D↔3D, saved camera. |
| `js/ui/layerpanel.js` | The shared left panel for Layers and Work: add form, condition editor, style editor, saved views / workspaces. |
| `js/ui/popup.js` | Map popup with the pager for stacked points. |
| `js/ui/admin.js` | Admin pages: overview, import, activities, automations, import history. |
| `js/api.js` | Supabase auth (password + refresh) and PostgREST/RPC over `fetch`. |
| `js/ui/pages.js` | Data table, Accounts (cards filter the table), Layers (assets by class), Settings pages. |
| `js/ui/dashboards.js` | Overview dashboards (Money, Health, Kitchen, Assets), Plan › Today, visuals above tables (last 14 nights). |
| `js/ui/charts.js` | Small SVG charts (bars, line, horizontal bars, KPI tiles), each with a screen-reader table. |
| `js/ui/panel.js` | Record panel on wide screens: drag by its header, resize from the corner, dock back; remembered. |
| `js/ui/record.js` | Record side panel (Details · Work · Attachments · History from `change_log`) — drag, resize, dock. |
| `js/ui/attribute-table.js` | ArcGIS-style attribute table under the map. |
| `js/ui/banks.js` | Banks on Money › Accounts (Plaid): connect, reconnect, sync now, finishing an OAuth bank's return. |
| `js/theme.js` | Light / dark / device theme and accent (design tokens). |
| `js/ui/search.js` | Header search: records across eight sources + addresses (Nominatim). `/` focuses it. |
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
node next/tests/rail_test.mjs       # button panel, Layers / Work one at a time, module menu, full-page modules (WIDE=1 too)
node next/tests/gis_test.mjs        # layers, style, saved views, stacked popup, record swap, work layers, workspaces, attribute table (WIDE=1 too)
node next/tests/admin_test.mjs      # Admin: import as a new asset type, activity matrix, automations, history + undo (WIDE=1 too)
node next/tests/theme_test.mjs      # Settings › Appearance; axe on every accent in light and dark (WIDE=1 too)
node next/tests/bank_test.mjs       # Money › Accounts banks: connect, reconnect, sync, OAuth return; forgot password (WIDE=1 too)
node next/tests/model_test.mjs      # 3D viewer on an asset, add a model, file checks, popup, Admin › 3D models (WIDE=1 too)
```
The harness serves `next/`, fakes Supabase with in-memory test fixtures (fake `ZZ` data, never written anywhere), and
fakes Plaid Link, and uses a blank offline basemap. Screenshots land in `tests/shots/`. Each run also does an axe-core WCAG 2.2 AA scan per screen.
