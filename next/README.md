# Otto (new) — a GIS-centric rebuild

A fresh Otto built around the map. It lives in `next/` beside the current app (`/index.html`), which keeps working
on the old database while this one is built.

- **Database:** new Supabase project "Otto" (`wjopvobliryldmnavwho`). Design: [`docs/DATABASE.md`](docs/DATABASE.md).
  Schema: `supabase/migrations/` (16 migrations, all applied to the Otto project). Data migration: `supabase/data/migrate_old_otto.sql`.
- **App:** `index.html` + plain ES modules, no build step. MapLibre GL 5.24.0 from unpkg, OpenFreeMap / Esri basemaps.
- **Build:** `APP_BUILD` in `js/config.js` (`next-YYYY-MM-DD.N`).

## Layout
```
┌ header ─ Otto · [search, centered] · Ask Otto · account / Map Money Plan Health Kitchen Assets People Docs More Admin ┐
├ page tabs ─ Overview (dashboard) · <one dense table per record type> ──────────────────────────────────────────────────────────────┤
│ ┌ page panel ┐                 THE MAP (always there)                   ┌ tool rail ┐ ┌ record panel ┐ │
│ │ overview / │                                                          │ Layers     │ │ fields       │ │
│ │ data table │                                                          │ Basemaps   │ │ show on map  │ │
│ │ / layers   │                                                          │ locate fit │ │ linked       │ │
│ └────────────┘  ┌ attribute table (features of one layer) ┐            │ 3D  table  │ └──────────────┘ │
└─────────────────┴──────────────────────────────────────────┴────────────────────────────────────────────┘
```
Since next-2026-12-19.2 (Samuel, Dec 19): a slim rail on the left of the map with **Layers** and **Work**, each opening its own left
panel, one at a time (press the open one again for map only). Work is the page panel above; the map tools stay on the right.
The layer list starts fresh: the earlier layers (`map_layers`, asset-group layers) are hidden, not deleted (`LAYERS_FRESH_START` in `js/config.js`).
iPhone: header on two rows, the page panel is a bottom sheet (handle: peek · half · full), records open full screen.

## Files
| File | What |
|---|---|
| `js/modules.js` | **The app's structure**: modules → pages → table, columns, sort, search, filter, map layers; `ENTITIES` = every record type. Add a page here and it appears. |
| `js/main.js` | Shell + router. Routes: `#/<module>/<page>[/<entity>:<id>]`. Back = one level up the address. |
| `js/map.js` | The map: basemaps, layers from `layer_geojson()`, feature click → record, highlight, locate, fit, 2D↔3D, day filter. |
| `js/api.js` | Supabase auth (password + refresh) and PostgREST/RPC over `fetch`. |
| `js/ui/pages.js` | Data table, Accounts (cards filter the table), Layers (assets by class), Settings pages. |
| `js/ui/dashboards.js` | Overview dashboards (Money, Health, Kitchen, Assets), Plan › Today, visuals above tables (last 14 nights). |
| `js/ui/charts.js` | Small SVG charts (bars, line, horizontal bars, KPI tiles), each with a screen-reader table. |
| `js/ui/panel.js` | Record panel on wide screens: drag by its header, resize from the corner, dock back; remembered. |
| `js/ui/record.js` | Record side panel (Details · Linked) — drag, resize, dock. |
| `js/ui/attribute-table.js` | ArcGIS-style attribute table under the map. |
| `js/ui/search.js` | Header search: records (`search_all`) + addresses (Nominatim). `/` focuses it. |
| `js/ui/signin.js` | Sign in / create the account. |

## First run
1. Open `next/` (GitHub Pages: `/Otto/next/` once merged to `main`).
2. "First time? Create the account" with your email. If Supabase asks, confirm the email, then sign in.
3. In the Supabase dashboard for project "Otto": Authentication → turn **off** new sign-ups, turn **on** leaked-password protection.

## Tests
```
next/tests/setup.sh                 # once: MapLibre + axe-core into tests/.cache
node next/tests/shell_test.mjs      # iPhone 390×844
WIDE=1 node next/tests/shell_test.mjs   # desktop 1440×900
node next/tests/admin_test.mjs      # Admin: layout editor, CSV/GeoJSON import, history + undo (WIDE=1 too)
node next/tests/model_test.mjs      # map popup, 3D viewer, add a model, file checks (WIDE=1 too)
```
The harness serves `next/`, fakes Supabase with in-memory test fixtures (fake `ZZ` data, never written anywhere), and
uses a blank offline basemap. Screenshots land in `tests/shots/`. Each run also does an axe-core WCAG 2.2 AA scan per screen.
