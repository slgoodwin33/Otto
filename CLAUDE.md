# Otto — Samuel's personal life app

Otto is a single-user personal app: money, plan, body, food, places, closet, car, documents, people, school and more.
Frontend: since Dec 20 (Samuel) the Otto link and Home Screen icon open the **new Otto** in `next/` (the root `index.html` forwards there; Plaid OAuth returns still go to `old/`). The **old Otto**, one file `old/index.html` (vanilla JS + Leaflet), stays at `/Otto/old/`. The new Otto (GIS-centric: map in the middle, Layers / Work rail, record panel, Admin with import, activities and automations) runs on Personal Database too since build next-2026-12-20.1 (see `next/README.md`); its schema changes are additive only. The empty new project "Otto" (`wjopvobliryldmnavwho`) is unused: leave it alone. GitHub Pages serves this repo (`slgoodwin33/Otto`, branch `main`).
Backend: Supabase project **"Personal Database"**, ref **`qqsexwiqhaaimxuswsei`** (Postgres + RLS, Storage, Edge Functions, pg_cron).
Owner: Samuel, GIS analyst for the City of Beverly, MA. He uses it daily on an iPhone as a home-screen web app.

Current build: **2026-12-19.123** (`const APP_BUILD` in old/index.html; the new app's is in next/js/config.js). Bump it on every change: `YYYY-MM-DD.N`.

## Workflow (agreed Nov 10)
- **Chat is the assistant** (research, planning, data entry in Supabase). **Code sessions do all code** and app-affecting schema work.
- **Start every code session by reading the open tasks of project PR-00002 "Otto development"** (`todos` where `project_id = 2` and `status = 'open'`). Tasks titled "Code session: …" are specs written in chat; schema that still needs app code is tracked there too. When one ships, set it `done` with `completed_at` and append a dated note saying which build did it and anything left over.
- **Uploaded index.html from another conversation:** check its `APP_BUILD` against `main` first. If it's older, port only its changes (diff against the commit it was based on) — never overwrite newer work. Remind Samuel to download the current file from GitHub before editing elsewhere.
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
- **RLS on every table.** Owner policy pattern: `lower(coalesce((select auth.jwt()) ->> 'email','')) = '<owner email>'` (copy the exact email from an existing policy or `OWNER_EMAIL` in `supabase/functions/*/common.ts`; this repo is public, so don't add it anywhere new). The anon key in index.html is safe only because of this.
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

## App structure (old/index.html, the old app)
- **Home (since .110, "Otto, Connected" step 1)** = `renderHome2` in `#ia2Home` (old widget grid kept behind `OTTO_HOME_V3 = false`): readings (left this week · steps · next up), To review (Otto questions, next steps, unsorted charges → swipe deck), Today (plan blocks + today's tasks, This evening split, overdue + Re-plan deck), Upcoming (bills/subscriptions 30 days), Your day so far (route sketch + stops, location-stale warning), Highlights (this week vs your 8-week normal). Section order follows time of day unless edited (localStorage `otto.home2`). Patterns borrowed from Copilot Money, Oura, Things 3, Apple Health, Monarch.
- **GIS shell (.119, TD-00183)**: one header on every screen size (`#gx`, `gxRender`, flag `OTTO_GX`): module tabs Home · Map · Money · Plan · Body · Kitchen · Places · People · Docs · More▾ (Closet, Car, Trips, School, Apartments, Subscriptions, Drone, All areas, Settings), search (opens the Map search; `/` key), green Ask Otto. A page row under it lists each module's pages (`gxPages`: Overview first, then sections; same routes as before). Pages dock under the header (the sheet is no longer a sliding modal, Escape doesn't close it); the bottom dock is retired (`#ia2Dock` hidden). ≥900 px: Home in two columns, pages up to 1040 px. Next phases: shared data table + record side panel (Money first), Map attribute table, the other modules, then the calendar.
- Old dock (hidden under `body.gx`) = **Home · Money · Plan · Map · More** + the green Otto ring (chat). **Map** tab = a personal GIS (`WORLD`; .114 flat 2D, .115 TD-00178: left layers panel grouped into feature classes, i.e. Your day, Things (asset categories), Places & people, Spending by category, Travel; right tool rail (basemap Dark/Light/Satellite, locate, fit, trips); top search over places, things, people, trips, purchases, tasks, days and Nominatim addresses; docked panel at ≥900 px; .116 our own turn-by-turn: OSRM routes from routing.openstreetmap.de, Directions on every card, live banner, spoken turns, reroute, arrival, wake lock; .117 Apple-style 2D↔3D: the rail's 3D button tilts the camera and OpenMapTiles buildings rise with the pitch (height × smoothstep(pitch/45)), gestures unlock only in 3D; .118 AR: the rail's AR button opens the camera with labels for things, places and people at their compass bearing and distance, a radar, kind filters and tap → map or walk there; assets use their own `location_lat/lng`, else their place). Built on the day map from .107–.109: MapLibre 5.24.0 from unpkg, OpenFreeMap dark, AWS terrain; route by speed, stop pillars, purchase pins, scrubber, sun light, weather, trips globe). Shown via `body.world-on`; routes `#/map`, `#/map/YYYY-MM-DD`; lazy-initialized on first open.
- **More** launcher (`#/more`, old `#/all` / `#/life` redirect) → every area as a full tab with section tabs, plus Settings (Account).
- **Routes** (.103): `#/area/section/record`; Back = one level up the address (`parentRoute`), `navigateTo(hash)` for links. Areas are declared in the `LIFE` config (`tabs: [{ title, section } | { title, render }]`).
- Areas: Money (Week+pace, Transactions, Recurring, Accounts), Plan, Body (tabs from Health cards + Mood), Kitchen (stock, can-make, receipts), Places (map + one tabbed sheet: Timeline · Insights · Weather · Layers), Documents vault (passkey/Face ID lock, private bucket, full-text search), Closet (flat-lay outfit, background removal, laundry), Car (zone diagram, VIN/recalls), Apartments, People, Subscriptions, Trips, School, Drone.
- Theme tokens on `html.ia2, body.ia2` (CSS variables). Brand = neon lime `#D7FF3D` on near-black `#0B0C0A` (build .73, Samuel's theme; was sage `#8BBCA1`).

## Testing (required before shipping)
- **Two levels (Dec 19, see `tests/README.md`):** after each change `node tests/run.mjs quick` (smoke: sign-in, map loads, add a task + click-through of the modules the diff touched + matching feature tests); nightly / before a big release `node tests/run.mjs full` (every page on phone and iPad + all feature tests; also `.github/workflows/ui-tests.yml`). Fake test account `zz-test@example.com` and fixtures only; failure screenshots in `tests/__failures__/`.
- `tests/harness.mjs` is the repo-relative harness (`launch()` serves index.html, routes Supabase REST to `tests/fixtures.json`, stubs MapLibre/OpenFreeMap from `tests/.cache`); per-feature tests: `node tests/home_test.mjs`, `node tests/components_test.mjs`, `node tests/gis_test.mjs` (`WIDE=1` for iPad landscape), `node tests/nav_test.mjs` (fake router + GPS), `node tests/d3_test.mjs`, `node tests/ar_test.mjs` (fake camera, compass, GPS), `node tests/shell_test.mjs` (`WIDE=1`); `launch({ viewport, mobile })` takes any screen size. Older sandbox scripts: `setup.sh` (Leaflet + tile + fixtures), `fixtures_gen.py` (**fixtures must mirror the exact columns real queries select**), `shoot_*.py` (iPhone 390×844, safe areas 47/34 px), `*_test.mjs` (Edge Function tests with `sb_stub.js`).
- Serve from `http://localhost:8765` (passkeys need a secure origin, not `file://`). Run axe-core WCAG 2.2 AA scans on changed screens; target zero violations.
- Screenshot every changed screen at iPhone size and look at it.
- Paths inside the scripts point at the old chat sandbox (`/mnt/user-data/...`, `/home/claude/paper`) — update them to repo-relative paths as part of E3 (tests + CI).

## Docs
- `docs/ROADMAP.md` — what's next, open items, what's waiting on Samuel.
- `docs/DESIGN.md` — design system and IA rules, including the proposed "Polish v1".
