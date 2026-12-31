# Running several code sessions at once (lead + module sessions)

Since Dec 22 (Samuel): **one lead session** and **one session per module** working in parallel. Otto is the app in
`next/`, deployed straight from `main`. This sits on top of CLAUDE.md; the design rules are in `docs/DESIGN.md`.

## 1. Who owns what
| Session | Owns | Never does |
|---|---|---|
| **OTTO: Lead** (session `session_01XFEma32LB94ty36q8hprsb`) | the map (`js/map.js`, `car.js`, layers, attribute table, AR), the shell (`main.js`, header, router, `modules.js` structure), **shared design** (`docs/DESIGN.md`, `css/tokens.css`, shared components in `otto.css` and `js/ui/*` used by more than one module), **every database change** (migrations, views, RLS, Edge Functions, cron) and **merging** module work into `main` | ships a module's screens without that module's session knowing |
| **OTTO: Money, Plan, Body, Assets, People, Docs, Vehicle…** | that module's pages: its own files (`js/ui/<module>.js`, `css/<module>.css`), its entries in `js/modules.js`, its tests (`tests/<module>_test.mjs`) | push to `main`, apply DDL or deploy Edge Functions, edit `tokens.css` / shared components without saying so in the hand-off |

Module code goes in **its own files** so parallel work doesn't touch the same lines. A module that needs a shared change
(a new token for its component, a new shared component, a router hook) makes it small, lists it in the hand-off, and the
lead checks it at merge.

## 2. Branches and merging
1. Module sessions work on a branch named `otto/<module>` (e.g. `otto/money`), started from the latest `main`; `git pull --rebase origin main` before each hand-off.
2. Before handing off: `node next/tests/run.mjs` passes (it runs the design lint first) and every changed screen was looked at in the iPhone screenshots.
3. Hand-off: message the lead with `send_message` (branch, what changed, screens touched, any shared change, any database change needed).
4. The lead merges into `main` (no force-push, never rewrite another session's commits), runs the full suite, numbers the build with
   `tools/next-build.sh`, updates CLAUDE.md / DESIGN.md if needed, pushes, and checks the "pages build and deployment" run for that commit
   before saying it's live. Then the lead tells the module session it merged.
5. Conflicts on `APP_BUILD` / "Current build" lines: take either side and re-run `tools/next-build.sh`.

## 3. Database changes go through the lead
- Module sessions may **read** Personal Database (`execute_sql` selects) to check real data. They do not change schema, RLS, functions or cron.
- Need a new column or table? Write the proposed migration (`supabase/migrations/<date>_<name>.sql`, additive, no drops) on your branch and say
  so in the hand-off. The lead reviews it, applies it (it asks Samuel to approve) and merges.
- Nothing that drops or deletes a table, column or row without Samuel's explicit OK. Edge Function deploys need his OK too.
- Test data starts with `ZZ`; leave none behind.

## 4. Claims and notes (Supabase)
`todos.claimed_by` / `claimed_at`; view `v_agent_board` lists open Otto-development tasks (project PR-00002) as `claimed` or `free`
(claims go stale after 6 hours).
```sql
update todos set claimed_by = 'OTTO: Money', claimed_at = now()
where code = 'TD-00083' and status = 'open'
  and (claimed_by is null or claimed_at < now() - interval '6 hours') returning code;
```
When a task ships: `status = 'done'`, `completed_at`, a dated note (which build, what's left), `claimed_by = null`.

## 5. Names
Sessions are named `OTTO: Lead`, `OTTO: Money`, `OTTO: Plan`… and use the same name in `claimed_by`.

## 6. Starting a module session
"Read CLAUDE.md, docs/AGENTS.md and docs/DESIGN.md. You are OTTO: <Module>. Work on branch otto/<module>, in your module's own files,
hand off to the lead session when tests pass."

## Words on screen
Every session uses the ArcGIS Pro / ArcGIS Online terms in `docs/DESIGN.md` §2.5 (feature, feature class, layer, field, pop-up, vertex…). This is wording only: table and column names stay unless Samuel approves a change.

## 7. Backup engineers (Samuel, Dec 31)
Samuel brings OTTO development to the lead session directly ("in the future … I'll just go to Claude Code and talk to my lead"). The lead runs **backup engineers** as its own helpers:
- **One job each** (one todo, its spec in `todos.notes`), started by the lead in **its own git worktree on a short local branch**.
- They **never push and never touch `main`**. The lead reviews the branch, merges it locally, runs the full suite, numbers the build, pushes `main` and checks Pages. Then the branch and worktree are deleted, so **no branch is left on GitHub** (Samuel: no leftover branches to clean up).
- Every rule in CLAUDE.md, this file and `docs/DESIGN.md` applies: tokens only, axe-clean tests at both sizes, ZZ test data, no model identifiers, never the owner's email in the repo.
- **Database:** helpers read with `execute_sql` selects only. The lead applies every change. Samuel's limits (Dec 31): **additions to the database are fine; nothing of his data is deleted without asking him first**; Edge Function deploys still need his OK.
- Claims: `todos.claimed_by = 'OTTO: Lead (backup N)'` while a helper has it; cleared when it ships.

## 8. Who owns which file (after the Dec 31 split, TD-00198)
| Area | Files | Owner |
|---|---|---|
| Map core: start-up, basemaps, 3D, camera, view | `js/map/core.js` | Lead |
| Layers: catalog, on/off, symbols, styles, drawing | `js/map/layers.js` | GIS work (lead or a backup engineer) |
| Reading rows: pages, cache, by view, outside services | `js/map/load.js` | GIS work |
| Taps, highlight, focus, stacks | `js/map/select.js` | GIS work |
| Locate (blue dot, heading cone) | `js/map/locate.js` | GIS work |
| `js/map.js` | re-exports the five files above (`import * as M from './map.js'` keeps working) | Lead |
| Admin router and shared import helpers (`parseCSV`, `parseGeoJSON`, `coerce`, `slug`) | `js/ui/admin.js` | Lead |
| Admin pages | `admin-overview.js`, `admin-import.js`, `admin-activities.js`, `admin-automations.js`, `admin-history.js`, plus `admin-structure.js`, `admin-types.js`, `admin-layouts.js`, `admin-libraries.js`, `admin-layers.js`, `admin-panel-layers.js`, `admin-gis.js` | Admin work |
| Calendar | `js/ui/calendar.js`, `css/calendar.css` | Calendar work |
| Shell, `modules.js` / `sources.js` collectors, `tokens.css`, `DESIGN.md`, `api.js`, `cache.js`, the test harness, every database change, merging and builds | | Lead |
