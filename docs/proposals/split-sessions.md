# Splitting OTTO's code and work between sessions (proposal; nothing changed yet)

Samuel, Dec 27: "I should also look into splitting the Otto app into different files, and creating Claude code sessions and define which ones they're responsible. Then I'd keep my lead engineer, have other engineers all with responsibilities."

**Status:** a proposal. Nothing has been moved or renamed. The sessions are started by Samuel; the lead doesn't start them.

## Where the code is today (build next-2026-12-27.5)
- `next/` is already about 60 plain ES-module files, 8,870 lines of JS, with no build step: 25 in `js/`, 34 in `js/ui/` and 5 CSS files.
- Most modules already live in their own files (`money.js`, `cards.js`, `banks.js`, `vehicle*.js`, `body*.js`, `admin-*.js`).
- The places where two sessions would collide are a few **big shared files**:

| File | Lines | Why it collides |
|---|---|---|
| `js/map.js` | 712 | map start-up, basemaps, 3D, every layer's drawing, loading, selection, stacks, locate: all GIS work lands here |
| `js/ui/admin.js` | 487 | the Admin router plus Overview, Import, Activities, Automations and History pages in one file |
| `js/ui/layerpanel.js` | 433 | panel, style editor, condition editor, workspace picker |
| `js/ui/record.js` | 416 | the record panel for every kind of record (every module touches it) |
| `css/otto.css` | ~1,000 | every shared component and several modules' leftovers |
| `js/modules.js`, `js/sources.js` | 264, 275 | one entry per module / layer: small edits, but every module makes them |

## 1. How the code should be split (mechanical moves, no behaviour change)
Each step is one lead commit with the full suite green. Old import paths keep working through re-exports for one build.

1. **`js/map.js`** becomes `js/map/`:
   - `core.js` (start-up, basemaps, 3D, terrain, buildings, compass);
   - `layers.js` (catalog, add / update / remove, drawing);
   - `load.js` (reading rows, paging, cache, outside services);
   - `select.js` (highlight, tapped-feature focus, stacks, click);
   - `locate.js` (blue dot, heading cone).
   - `js/map.js` stays as a one-line re-export.
2. **`js/ui/admin.js`** becomes a router plus one file per page: `admin-overview.js`, `admin-import.js`, `admin-activities.js`, `admin-automations.js`, `admin-history.js` (Structure, Layouts, Layers, Types and GIS are already separate).
3. **`js/ui/record.js`** keeps the panel frame (tabs, header, photo, history, attachments). Each kind of record's extras move to the module that owns it, through a small registry: `registerRecordExtras('visit', fn)`. The parcels block already works this way.
4. **`js/modules.js` / `js/sources.js`**: each module declares its own pages, entities and layer sources in its own file (`js/modules/money.js`…); `modules.js` and `sources.js` just collect them. Adding a page then never touches a shared line.
5. **`css/otto.css`** becomes shared components only. Each module's styles move to `css/<module>.css` (`money.css`, `body.css` and `vehicle-live.css` already exist).
6. **Tests:** one file per area already exists. `tests/run.mjs` gains `run.mjs --owner gis` to run one session's tests.

## 2. Sessions, kept to those with real work now
| Session | Owns (files) | Queued work |
|---|---|---|
| **OTTO: Lead** (this session) | the shell (`main.js`, `index.html`, router, `modules.js` / `sources.js` collectors), `js/map/core.js`, shared design (`docs/DESIGN.md`, `tokens.css`, shared CSS and components such as `panel.js`, `layout-view.js`, `columns.js`, `popup.js`), `api.js`, `cache.js`, the test harness, **every database change** (migrations, RLS, functions, Edge Function deploys with Samuel's OK), **merging and releases** (build numbers, CLAUDE.md, Pages check) | the B steps' migrations, reviews, merges |
| **OTTO: GIS** (new) | `js/map/layers.js`, `load.js`, `select.js`, `locate.js`, `layerpanel.js`, `addlayer.js`, `legend.js`, `attribute-table.js`, `ar.js`, `remote.js`, `parcels*.js`, Admin › Layers / Import GIS (`admin-layers.js`, `admin-gis.js`, `zip.js`, `vendor/shp*`), shape editing (B7), live layers (`flights.js` and future feeds) | the layers table + bulk upload (B4), drawing by view (B5 code), shape editing (B7), the parcels layer, the Acworth layers, live layers |
| **OTTO: Admin & Fields** (new) | Admin › Structure, Types, Layouts, Libraries (B1), field types (B2) in `layouts.js` / `calc.js` / the field parts of `layout-view.js`, Activities, Automations, History | the library manager, lookup and date-time fields, "make this a library", every asset with a type |
| **OTTO: Money** (exists) | `money.js`, `cards.js`, `banks.js`, `amount.js`, `charts.js`, `dashboards.js`, `css/money.css` | as today |
| **OTTO: Vehicle** (exists) | `vehicle*.js`, `car.js`, `css/vehicle-live.css`, `models/jetta-*` | as today |
| **OTTO: Body 3D** (exists) | `body*.js`, `css/body.css`, `models/body-*` | as today |

Plan, Kitchen, People, Docs and More have no queued work. They stay with the lead until they do, and then get a session the same way.

## 3. How sessions stay out of each other's way
- **One owner per file.** The table above goes into `docs/AGENTS.md` with each file's path. A session edits only its own files. A shared file (owned by Lead) is changed by a small, named change listed in the hand-off, or by asking the lead.
- **One branch per session:** `otto/gis`, `otto/admin`, `otto/money`… Started from `main`, rebased on `main` before each hand-off, never pushed to `main`.
- **Only the lead merges, numbers builds and pushes.** That keeps `APP_BUILD`, the CLAUDE.md build line and the Pages check in one place.
- **Only the lead changes the database.** Other sessions may read it, and write proposed migrations on their branch.
- **Claims:** a session claims a task in `todos.claimed_by` (the `v_agent_board` view), so two sessions never take the same to-do.
- **Hand-off check:** the full suite passes at both sizes, and screens are looked at on the iPhone screenshots. The lead runs it again after merging.
- **Messages:** sessions message only the lead, and the lead reports to Samuel's chat.

## 4. Order, without breaking the live app
1. Lead: split `map.js` (step 1.1), suite green, ship. Same for `admin.js` (1.2). These are the files the new sessions need.
2. Lead: write the file-ownership table into `docs/AGENTS.md`; add `run.mjs --owner`.
3. **Samuel starts OTTO: GIS and OTTO: Admin & Fields** with the start line from `docs/AGENTS.md` §6 (they read CLAUDE.md, AGENTS.md and DESIGN.md first). The existing Money, Vehicle and Body sessions rebase on the new `main`.
4. Lead: steps 1.3 to 1.5 (record extras registry, module declarations, CSS) one at a time, as the module sessions need them, each a separate build.
5. Once B1 to B7 are approved, the lead applies each migration, and the owning session builds the screens on its branch.

## The question
Should the lead do steps 1 and 2 (split `map.js` and `admin.js`, write the ownership table), so Samuel can start OTTO: GIS and OTTO: Admin & Fields?
