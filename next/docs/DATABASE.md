# Otto (new) — database design

New Supabase project **"Otto"**, ref **`wjopvobliryldmnavwho`** (us-east-1, created 2026-12-16).
The old project **"Personal Database"** (`qqsexwiqhaaimxuswsei`) is untouched: this work only read from it.
Schema = the nine migrations in `next/supabase/migrations/`, applied in order. **No data has been migrated yet.**

## Why a new database
The old schema grew to ~85 tables over 6 weeks of fast building. A read-only survey on 2026-12-16 found:
- **Duplicates** kept alive by a `data_registry` table: `vehicles`/`asset_vehicles`, `vehicle_services`/`vehicle_maintenance`,
  `apartment_listings`/`housing_search`, `courses`/`education`, `receipts`/`grocery_trips` (+ two line-item tables),
  `recurring_bills`/`subscriptions`/`income_sources` (three tables for one idea), `routine_blocks` (deprecated).
- **Owner email hard-coded** in every RLS policy (and so in a public repo's migrations).
- **App-assigned codes** that drift (TD-00095), and the wish for `T-` task codes.
- **Location stored three ways** (`lat/lng`, `lat/lon`, `location_lat/location_lng`, plus some PostGIS `geography`).
- **Mixed units** (speed in km/h, distances with a unit column, asset values in dollars `numeric`).
- **Plaid access tokens** in a table in the API-exposed `public` schema (RLS-locked, but exposed).

## Conventions (every table)
| Rule | How |
|---|---|
| Primary key | `id bigint generated always as identity` |
| Human code | `code text` with a DB default from a per-table sequence: `T-00001`, `TX-00001`, `PL-00001`… unique per owner. The app never invents codes. |
| Ownership | `owner_id uuid not null default auth.uid()` → `auth.users`. |
| Security | `private.own_table()` turns on RLS, adds one policy `owner_id = (select auth.uid())` for `authenticated`, revokes `anon`, indexes `owner_id`. **No email addresses anywhere.** Reference tables (`map_layers`, `garment_types`) are read-only to signed-in users. |
| Timestamps | `created_at`, `updated_at` (trigger `private.set_updated_at`). |
| Removal | `archived_at` on user-facing records (archive is the default removal, TD-00082). |
| Money | integer **cents**, `bigint`. Transactions: **negative = money out** (same as the old DB). Planned (`budget_lines`, `recurring`) is separate from actual (`transactions`, `receipts`). |
| Units | SI for machine data (metres, m/s); pounds for body weight / lifts (what Samuel uses). |
| Points | `lat`, `lng` (`double precision`, range-checked) + a **generated** `geom geometry(Point, 4326)` with a GiST index. Apps write lat/lng; PostGIS queries use `geom`. |
| Lines / polygons | real PostGIS columns: `workouts.route` (LineString), `zones.geom` (from GeoJSON), `places.boundary`, `flights.flight_area` (MultiPolygon). |
| Dates | local dates (`*_on`) are New York calendar dates; instants are `timestamptz` (`*_at`). `public.local_today()` uses the profile's time zone. |
| Views | all `security_invoker = true`, so RLS applies to whoever reads them. |
| Secrets | `private` schema (not exposed by the API): `private.bank_tokens`, `private.secrets`. |

## Modules and tables (73 tables, 16 views)
**Foundation** — `profiles` (one row per user, auto-created on sign-up; time zone, basemap, home place), `life_areas` (PARA), enum `entity_type` (every record kind).

**GIS core** — `places` (with `parent_id` for sub-places like Dad's house › Garage, TD-00007), `zones`, `devices` (phone, trackers; Traccar model, TD-00178), `location_points` (raw GPS, dedupe on device+time), `visits`, `map_layers` (layer catalog), `map_layer_prefs`, `map_views` (bookmarks).

**Money** — `bank_connections` (+ `private.bank_tokens`), `accounts`, `balance_snapshots`, `categories` (1-level nesting), `category_rules`, `provider_category_map`, `transactions`, `budget_periods` + `budget_lines`, `recurring` (bills + subscriptions + income, by `kind`), `receipts` + `receipt_lines`, `goals` (any numeric goal), `card_rewards`, `credit_reports` (factors as JSON), `invoices`, `sync_runs` (all feeds).

**Plan** — `projects`, `tasks` (`T-` codes, optional `place_id` for location-based tasks, `calendar_id`, RRULE), `task_dependencies`, `next_steps`, `calendars` (Apple Calendar colors), `events`, `ideas`.

**Body** — `daily_metrics`, `sleep_nights`, `workouts` (with GPS `route`), `exercises` (13 muscles as a check), `workout_sets`, `body_measurements`, `checkins`.

**Kitchen** — `foods`, `food_units`, `pantry_items`, `recipes`, `recipe_ingredients`, `meal_plans`, `meal_plan_items`, `meals` (with `place_id` for meals out), `shopping_list_items`.

**Things** — `things` (one supertype for everything owned, own lat/lng or its place's), `vehicles` (1:1 detail), `vehicle_logs` (fuel + service + repair), `garments` (1:1 detail), `garment_types`, `outfits`, `outfit_items`, `wear_log`, `laundry_loads`, `laundry_load_items`.

**People** — `people` (drone clients are people with circle `client`), `person_dates`, `interactions`, `gifts`.

**Docs, travel, school, drone, apartments** — `documents` (generated full-text `search`), `trips`, `trip_items`, `courses`, `assignments`, `flights`, `listings`.

**Cross-cutting** — `links` (any record ↔ any record: the "Linked" strip, TD-00158 step 3), `ai_actions` (what Otto chat changed + undo), storage buckets `documents`, `photos`, `receipts` (private, one folder per user id).

## Map services
- One view per layer, named `map_<key>`, with the contract `id, code, title, subtitle, kind, geom[, at]`.
- `layer_geojson(p_layer, p_bbox, p_from, p_to, p_limit)` returns a GeoJSON FeatureCollection for one layer, filtered by bounding box and (for time-aware layers) a time window. This is the app's only way to draw layers — like an ArcGIS feature service.
- 14 layers in `map_layers`: Route (a line per day built from GPS points), Stops, Purchases, Saved places, People, Zones, Things, Tasks with a place, Calendar events, Workout routes, Meals out, Trips, Apartment listings, Drone flights.
- `search_all(q)` ranks matches across 13 record types (code prefix, title prefix, trigram similarity) and returns lat/lng so search results can fly the map.
- `v_budget_progress` puts planned vs spent side by side per budget line.

## Borrowed from (per the research-first rule)
ArcGIS Online/Pro (feature services, layer catalog, attribute table), OwnTracks + Traccar (devices → positions), Google Timeline / Arc (visits), Home Assistant (zones), Plaid (account/transaction fields), Monarch / Copilot (rules, one recurring list, accounts filter), YNAB (budget lines with carry-in), Firefly III (recurring with a kind), Things 3 / Todoist / OmniFocus (projects, priorities, dependencies, location tasks), RFC 5545 (events, RRULE), Apple HealthKit (daily metrics, sleep stages, workout routes), Strong / Hevy (sets, RPE), Grocy (foods, units, stock by storage), Mealie (recipes, plans), Snipe-IT / HomeBox (things with serials, warranty, custom attributes), LubeLogger (one vehicle log), Stylebook (closet), Monica CRM (people, dates, interactions, gifts), Paperless-ngx (documents, OCR text, full-text search), TripIt (trip items), Notion relations (links).

## Old → new map (for the data migration)
| Old table(s) | New table | Notes |
|---|---|---|
| `locations` | `places` | `lng` stays `lng`; `aliases`, `radius_m`; `owntracks_rid` → `external_ids.owntracks_rid` |
| `zones` | `zones` | `geojson` copies as is |
| `location_points` | `location_points` | `lon` → `lng`, `speed_kmh / 3.6` → `speed_mps`; `device` text → a `devices` row |
| `asset_locations` | `location_points` (+ `devices` with `thing_id`) | empty today |
| `visits` | `visits` | `lon` → `lng`, `location_id` → `place_id` |
| `plaid_items` | `bank_connections` + `private.bank_tokens` | tokens move to the private schema |
| `accounts`, `balance_snapshots`, `card_rewards` | same names | `account_type` → `type` (check list), `interest_rate` → `apr`, `cashback_rate` → `rate_pct` |
| `transaction_categories`, `category_rules`, `plaid_category_map` | `categories`, `category_rules`, `provider_category_map` | `parent_category` text → `parent_id`; `category_type` → `kind` |
| `transactions` | `transactions` | `transaction_date` → `posted_on`, `location_lat/lon` → `lat/lng`, `plaid_transaction_id` → `external_id`, `plaid_category_*` → `provider_category*` |
| `budget_periods`, `budget_allocations` | `budget_periods`, `budget_lines` | `week_start/end` → `starts_on/ends_on` |
| `recurring_bills`, `subscriptions`, `income_sources` | `recurring` (`kind` bill / subscription / income) | amounts as positive cents; direction from `kind` |
| `receipts` + `receipt_items`, `grocery_trips` + `grocery_trip_items` | `receipts` + `receipt_lines` | grocery trips get `kind = 'grocery'` |
| `financial_goals` | `goals` | `unit = 'cents'` |
| `credit_snapshots` + `credit_factors` | `credit_reports` | factors folded into JSON |
| `plaid_sync_log`, `job_runs` | `sync_runs` | |
| `drone_invoices` | `invoices` | client → `people` |
| `projects`, `todos`, `todo_dependencies`, `next_steps`, `ideas`, `areas` | `projects`, `tasks`, `task_dependencies`, `next_steps`, `ideas`, `life_areas` | **decide:** keep `TD-` codes for history or renumber as `T-` (TD-00095). `priority` text → 1–4. `todo_projects` → `links`. `domain_tag` → `area_id` |
| `calendar_events`, `plan_categories` | `events`, `calendars` | `routine_blocks` is deprecated and is **not** carried over |
| `daily_activity` | `daily_metrics` | distance converted to metres |
| `sleep_nights`, `workouts`, `exercises`, `workout_sets`, `body_measurements`, `daily_checkins` | same idea | `checkin_date` → `on_date` |
| `food_items`, `food_unit_conversions`, `pantry_items`, `recipes`, `recipe_ingredients`, `meal_plans`, `meal_plan_items`, `grocery_list_items` | `foods`, `food_units`, `pantry_items`, `recipes`, `recipe_ingredients`, `meal_plans`, `meal_plan_items`, `shopping_list_items` | |
| `meal_log` + `meal_items` | `meals` (`items` JSON) | |
| `assets` + `asset_electronics` + `asset_instruments` | `things` (+ `attributes` JSON) | dollars → cents; `location_lat/lng` → `lat/lng`; `location_id` → `place_id` |
| `vehicles`, `asset_vehicles` | `things` (category `vehicle`) + `vehicles` | |
| `vehicle_services`, `vehicle_maintenance`, `fuel_logs` | `vehicle_logs` | |
| `wardrobe_items`, `clothing_types`, `saved_outfits`, `saved_outfit_items`, `wear_log`, `laundry_loads` | `things` (category `clothing`) + `garments`, `garment_types`, `outfits`, `outfit_items`, `wear_log`, `laundry_loads` + `laundry_load_items` | `laundry_loads.item_ids[]` → rows |
| `people`, `person_events`, `interactions`, `gifts` | `people`, `person_dates`, `interactions`, `gifts` | `category` → `circle`; `gift_ideas` text → `gifts` rows; `interactions.gift_cents` → `gifts` |
| `documents` | `documents` | files copied between storage buckets into `<user id>/…` |
| `trips`, `trip_items`, `courses`, `assignments`, `drone_flights`, `drone_clients`, `apartment_listings` | `trips`, `trip_items`, `courses`, `assignments`, `flights`, `people`, `listings` | `education`, `housing_search` deprecated → not carried |
| `chat_actions` | `ai_actions` | |
| `app_secrets` | `private.secrets` | |
| `data_registry`, `tags`, `transaction_tags`, `spending_snapshots(+_lines)` | — | registry replaced by this doc; tags are `text[]` columns; snapshot was a one-off |

## Not done yet (next steps)
1. **Data migration** — table by table using the map above, old DB read-only, verify counts and totals against the old DB.
2. **Edge functions** for the new project (plaid-*, health-ingest, location-ingest, calendar-sync, otto-chat, doc-extract, otto-tools): ported to the new table names, deployed only with Samuel's OK.
3. **Auth settings** (dashboard): after creating the one account, turn off new sign-ups and turn on leaked-password protection.
4. Garment types (67 rows) come over with the data.
