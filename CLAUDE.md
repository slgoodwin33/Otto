# Otto — Samuel's personal life app

Otto is a single-user personal app: money, plan, body, food, places, closet, car, documents, people, school and more.
Frontend: **Otto is the app in `next/`** (Samuel, Dec 20: one version only; "Otto" means this app). https://slgoodwin33.github.io/Otto/ forwards to `next/`; the old one-file app (`old/index.html`) was retired the same day and is only in git history (`old/` now forwards to `next/`, keeping old icons and bank sign-in returns working). Plain ES modules + MapLibre, no build step; see `next/README.md`. The empty Supabase project "Otto" (`wjopvobliryldmnavwho`) is unused: leave it alone. GitHub Pages serves this repo (`slgoodwin33/Otto`, branch `main`).
Backend: Supabase project **"Personal Database"**, ref **`qqsexwiqhaaimxuswsei`** (Postgres + RLS, Storage, Edge Functions, pg_cron).
Owner: Samuel, GIS analyst for the City of Beverly, MA. He uses it daily on an iPhone as a home-screen web app.

Current build: **next-2026-12-20.8** (`APP_BUILD` in `next/js/config.js`). Bump it on every change: `next-YYYY-MM-DD.N` (`tools/next-build.sh`).

## Workflow (agreed Nov 10)
- **Chat is the assistant** (research, planning, data entry in Supabase). **Code sessions do all code** and app-affecting schema work.
- **Start every code session by reading the open tasks of project PR-00002 "Otto development"** (`todos` where `project_id = 2` and `status = 'open'`). Tasks titled "Code session: …" are specs written in chat; schema that still needs app code is tracked there too. When one ships, set it `done` with `completed_at` and append a dated note saying which build did it and anything left over.
- **Files uploaded from another conversation:** check their `APP_BUILD` against `main` first. If older, port only their changes (diff against the commit they were based on) — never overwrite newer work.
- **Don't rename the `todos` table** or the `TD-` prefix (the UI says "task" since .90; edge functions and SQL use `todos`).
- **Several code sessions at once:** follow `docs/AGENTS.md`: claim tasks (`todos.claimed_by`, view `v_agent_board`), stay in your lane, `git pull --rebase` before building and before pushing, number builds with `tools/next-build.sh`.
- After pushing, check the "pages build and deployment" run for the last commit actually succeeded before saying it's live (GitHub's queue stalled .81–.85).

## How to work with Samuel
- He favors direct execution over explanation, scoped incremental steps, and **verification against real data** — never answer from memory or assumptions; query Supabase / read the code first.
- Keep "planned/said" separate from "actual/real" (budget vs. spending, receipt vs. bank charge).
- Before designing a new table, research comparable real-world schemas (e.g. Paperless-ngx for documents, Monica for people, Grocy for pantry) and say what you borrowed.
- Real-device feedback (screenshots / screen recordings) beats guesses. Fix what they show, including bugs he didn't name.
- Edge Function deploys and anything destructive need his explicit OK. Commit with clear messages; each build is a commit he can revert.

## Supabase rules (hard)
- DDL only through migrations (`supabase/migrations/*.sql` or the MCP `apply_migration`), unique names. Queries via `execute_sql`.
- **RLS on every table.** Owner policy pattern: `lower(coalesce((select auth.jwt()) ->> 'email','')) = '<owner email>'` (copy the exact email from an existing policy or `OWNER_EMAIL` in `supabase/functions/*/common.ts`; this repo is public, so don't add it anywhere new). The publishable key in `next/js/config.js` is safe only because of this.
- Money is **integer cents**. Codes like `TD-00012`, `RC-00004`, `GT-00003`; insert references via `INSERT … SELECT` on the code.
- Test DB functions on real tables, then undo (every chat action has `chat_undo`). Leave zero test rows behind (prefix test data with `ZZ`).
- Batch large loads (~400 rows). Server-side helpers are `security definer` with `search_path = public` and `revoke … from anon, authenticated`.

## Edge Functions (9 live)
All 9 are in the repo (`supabase/functions/<name>/`), saved from the deployed versions on Nov 8: `otto-chat` (v12), `doc-extract` (v1), `otto-tools` (v3), `plaid-link-token` (v13), `plaid-exchange` (v14), `plaid-sync` (v15), `health-ingest` (v8), `location-ingest` (v7), `calendar-sync` (v1). Each has its own copy of shared files (`common.ts`; plaid-exchange and plaid-sync share an identical `sync.ts` since v14 on Nov 8 — keep them in step). Deploying any of them still needs Samuel's OK.
- `otto-chat`: Claude-powered assistant. Builds a plain-text data snapshot, tools that change data through the DB function `chat_apply` (every change has Undo), web search, photos (≤5, receipts), clarify mode. `body.stream: true` → NDJSON events `status | think | action | done` (extended thinking, budget 1500).
- `doc-extract`: reads a document photo/PDF → name, kind, issuer, dates, `number_last4`, tags, OCR text. Never stores full ID numbers.
- `otto-tools`: `vin` (NHTSA vPIC), `recalls`, `listing` (apartment page reader, returns `blocked` when a site refuses), `clothing` (garment ID), `clothing_lookup` (product page, stock photo, retail + resale value).
- `plaid-*` (bank sync, daily 7 AM cron), `health-ingest` (Health Auto Export), `location-ingest` (OwnTracks), `calendar-sync` (iCloud CalDAV; waits on secrets).
Secrets live in Supabase (Edge Function secrets and table `app_secrets`). `verify_jwt` is true for user-facing functions, false for ingest webhooks (they check their own keys).

## App structure (next/)
- **Shell:** one header: the **OTTO wordmark is the module menu** (Map · Money · Plan · Body · Kitchen · Assets · People · Places · Admin), then the current module's pages, search, Ask Otto. **Every module except Map is a full page.** On the map, **one floating button panel** (Layers, Work, then Basemaps, Locate, Fit all, 3D, Table) sits on the map beside the open side panel; Layers / Work each open a left panel, one at a time. Side panels, the attribute table and the record panel are flush to the screen edges (Samuel, Dec 20). Layers / Work panels share one layout (`js/ui/layerpanel.js`): picker for saved views / workspaces with ⋯, count + Add, collapsible groups, rows with style + ⋯. iPhone: Layers / Work are bottom sheets; the button panel floats top left. `index.html` has a start-up guard that refetches files and reloads once if the app fails to start (stale browser cache after a deploy). Routes `#/<module>/<page>[/<entity>:<id>]` (`js/modules.js` declares every module, page and record type).
- **Layers** (`map_sets` kind layer / view) and **Work** layers (kind work_layer / workspace): condition filters over the sources in `js/sources.js`, auto-grouped by asset class, style editor, saved views / workspaces. **Colour by** a field: graduated (5-step green→red ramp, quantile breaks, `abs` for spending, `age` for dates) or unique values (`style.by` in the definition, legend under the row). Conditions take **rolling dates** (`today-30`, `today+7`). **Presets** (Dec 20, build .7): 22 layers, 16 work layers, 18 views, 9 workspaces seeded in `map_sets` with `"preset": true` (start off; not auto-enabled), e.g. Spending map, Today, Bills and subscriptions. Map popup pages through stacked points; **record panel** (Details · Work · Attachments · History from `change_log`) slides in docked flush on the right (drag its left edge to resize; can be undocked), stays open and swaps on click. **Attribute table** (GIS-style) for any layer: sort (asc/desc/off), drag or Alt+←/→ to reorder columns (saved per source), select rows (tap, Shift range, ⌘/Ctrl toggle, checkboxes) → yellow on the map, Zoom to selected, Selected only, Map extent filter; Open / double-click opens the record. The OTTO menu does not close on focusout (iPad Safari doesn't focus buttons on tap).
- **Tabs (Samuel's tabs review, Dec 20, build .8):** Body: Overview · Workouts · Health (Daily + Sleep). Kitchen: Shopping (list + Pantry + Foods) · Recipes (+ Meal log). Assets: one Assets tab, Closet is a saved filter (`#/assets/closet`); a vehicle's service log is on its record's Work tab. People: Contacts · Gifts. Places (was More; `#/more` still works): Places (+ Zones) · Visits. No Docs module: documents are Attachments on records. Trips, School, Drone, Invoices, Interactions have no tab for now (tables kept); apartment listings are a preset map layer. A tab can hold several tables (`kind: 'tables'`, a switch; the address follows it, e.g. `#/kitchen/pantry`); old tab links land on the tab that holds them. **Every table view loads all fields** (`select=*` + embeds; `js/ui/columns.js`) and has a **Columns** menu remembered per table (module tables and the attribute table).
- **Money › Accounts** has the **Banks** card (`js/ui/banks.js`): Plaid connect / reconnect / sync now and the OAuth return (`?oauth_state_id=`), using the live `plaid-*` Edge Functions.
- **Admin:** Import (new asset types by CSV/GeoJSON only), Activities matrix, Automations (scheduled + field calculation, `run_automations` daily via pg_cron), Import history with Undo, 3D models, Settings (Appearance: theme + accent).
- **Design tokens:** `next/css/tokens.css` (Samuel's OTTO design tokens v0.1); `otto.css` uses only its semantic tokens. Light / dark / match device and six accents (blue default), map layer colours `--layer-1…8`, selection yellow.
- **Sign-in:** Supabase password auth; "Forgot password?" emails a reset link that returns to the app to set a new one.

## Testing (required before shipping)
- `node next/tests/run.mjs` runs every browser test at iPhone (390×844) and desktop (1440×900) size; `run.mjs bank gis` runs just those. Nightly in `.github/workflows/ui-tests.yml`. First time: `bash next/tests/setup.sh`.
- `next/tests/harness.mjs` serves `next/`, fakes Supabase (fixtures shaped like Personal Database, `ZZ` data only), Plaid Link and the basemap, so nothing real is touched. **Fixtures must mirror the exact columns real queries select.**
- Each test runs axe-core WCAG 2.2 AA scans on the screens it touches (target zero violations) and saves screenshots to `next/tests/shots/`: look at every changed screen at iPhone size.
- Edge Function tests (ad-hoc Deno stubs) are in `supabase/functions/_tests/`.

## Docs
- `docs/ROADMAP.md` — what's next, open items, what's waiting on Samuel (written for the old app; still lists his open asks).
- `docs/AGENTS.md` — several code sessions at once.
- `next/README.md` — the app's layout, files and tests.
