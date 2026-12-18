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

## Samuel's design rules (Dec 16–17)
1. **Each fact is stored once.** Never two amounts for one payment: the amount and date of a payment live on the
   `transaction`; a record that points at its payment (`transaction_id`) carries its own amount only until it is
   linked (checked by the database). Balances live only in `balance_snapshots` (latest row = current, `v_accounts`).
   "Last paid" is read from the bill's own payments (`transactions.recurring_id`, `v_recurring`). A goal tied to an
   account reads its progress from that account (`v_goals`). Anything that can be computed (price per gallon, a
   receipt's subtotal) is not stored.
2. **A table exists only for something important to him or for a feature the app has.** Tables with no data in the
   old Otto and no feature yet were dropped in `0011` (laundry loads, wear log, outfits, card rewards, person dates,
   saved map views); each comes back designed with its feature.
3. **Every task has an activity; every asset has a type** (migration `0012`, below).
4. **Task codes are `T-`**, migrated tasks included; old `TD-` codes are kept in `private.legacy_ids.old_code`.
5. **Otto works fully without Claude.** Loading data (assets, layers, 3D models, records) is something he does
   himself as a user, through the app's own features (Admin › Import, Add 3D model, …). Claude may help while Otto is
   being designed, but every feature needs a path in the app. Models made elsewhere are downloaded and imported.

## Activity library and asset classification (`0012`)
- **Assets:** portfolio (the person) › `asset_groups` (Electronics, Instruments…) › `asset_types` (Laptop, Electric
  guitar…) › `things` (each asset, `asset_type_id` required) › attributes (`things.attributes`). Each asset type has
  a **layout**: the attribute fields its assets get, in sections. Type-level facts (closet slot, warmth, wash
  defaults) go in `asset_types.properties`, so closet types are asset types in the Clothing group and
  `garment_types` is gone. `v_assets` gives every asset with its type and group.
- **Activities:** `activities` belong to a life area (Work, School, Errands & car…), can be tied to the kind of
  asset they're done on (Oil change → Car), and have a **layout** of fields. Every task has an activity
  (`tasks.activity_id`, required) and keeps its values in `tasks.fields`; the task's area is its activity's (no
  second copy on the task). Quick capture uses an "Unsorted" activity until the task is sorted.
- **Layout format** (both): `{"sections": [{"title": "Parts", "fields": [{"key": "oil", "label": "Oil", "type":
  "choice", "options": ["0W-20", "5W-30"], "required": true}]}]}`. Field types: text, longtext, number (with
  `unit`), money (cents), date, bool, choice, multichoice, url, thing, person, place. The database checks every
  layout and every set of values (known keys, right types, required fields), and an asset type or activity must
  belong to the same person as the record using it.
- **In the app:** a record opens with **Details** and **Linked** tabs. Details shows the activity's (or asset
  type's) sections with every field, then the record's own fields; Linked shows linked records and, for an asset,
  its open tasks. Assets › Groups & types and Plan › Activities list the libraries. Open tasks show on the map at
  their place, else at their asset.
- Borrowed from: ArcGIS Utility Network (asset group › asset type with per-type attributes), Snipe-IT (custom
  fieldsets per category), Cityworks work order templates / Maximo job plans (activity library with custom fields
  tied to asset types), Notion/Airtable (one field format rendered as form sections).

## Administration (`0013`)
Like OpenGov's asset administration, without users or roles (one user). The **Admin** tab has: Overview (data
health), Import, Asset types and Activities (the layout editors), Map layers, Import history, Settings.
- `imports` logs every batch (file, kind, asset type, column → field mapping, row count). Each asset an import
  creates points back at it (`things.import_id`); `undo_import(id)` removes the whole batch and marks it undone.
- `custom_layers` + `custom_features`: reference layers that aren't assets (parcels, trails, a boundary), from
  GeoJSON in WGS 84, one geometry type per layer, every column kept as an attribute (`properties`). The database
  checks each feature's geometry against its layer. `custom_layer_geojson(layer, bbox)` serves them like
  `layer_geojson`, and they appear in the Layers panel under "My layers".
- Import in the app: CSV (header row; quoted commas fine) or GeoJSON → assets of one type, with columns matched to
  fields automatically (synonyms like Make → Brand, Value → Estimated value), values checked by type (money, dates
  like 12/17/2026, choices…), bad rows listed and skipped, then inserted in batches of 400.
- Borrowed: OpenGov/Cityworks asset admin (bulk import into a type with a mapping, rollback log), ArcGIS Online
  "add layer from file".

## 3D models (`0014`)
Any asset or place can have real 3D models (his Jetta, the Ackworth farmhouse). `models` (MD-) belongs to exactly one
asset or place (`thing_id` or `place_id`, removed with it) and points at a `.glb`/`.gltf` file in the private Storage
bucket `models` (≤ 50 MB, path starts with his user id, so only he can read it). One fact one place: the file's
size is stored once (`file_bytes`); nothing about the shape is copied into the table.
- In the app: tap the asset on the map → record → **3D model** (next to Show on map) opens a full-screen viewer
  (Google `<model-viewer>`, loaded only when first used): drag to turn, pinch to zoom, Reset view, and
  "View in your space" (AR Quick Look on iPhone). The Details tab has Add / Replace 3D model; Admin › 3D models
  lists them all. Files are checked before upload (glTF header; a `.gltf` must be self-contained).
- Borrowed: Sketchfab/ArcGIS Scene viewer pattern (one model per feature, orbit + reset), Google model-viewer.

## School history (`0015`)
`enrollments` (EN-) is one stay at a school: school, status (planned · applied · enrolled · attended · graduated ·
transferred · withdrawn), dates, credits earned, optional place and project (the Salem State transfer links to
"Finish my degree"). Courses stay in `courses`. App: More › Schools (More › Courses is the course list).
Borrowed: LinkedIn / Common App education entries.

**Starter library, from his real data** (created during the data migration, editable after):

| Asset group | Asset types (old `sub_category` → type) |
|---|---|
| Electronics | Laptop, Television, Gaming, Audio, Wearable, Drone (old `asset_electronics` columns → Laptop/… fields: model number, storage, express service code, year made, warranty) |
| Instruments | Electric guitar, Acoustic guitar, Amplifier, Effects pedal, Instrument accessory (old `asset_instruments.body_wood_type` → Body wood field) |
| Sporting goods | Hockey, Cycling, Winter sports |
| Furniture | Bedroom |
| Jewelry & watches | Watch |
| Accessories | Bag, Other accessory |
| Vehicles | Car (VIN, plate, year on `vehicles`; odometer from the vehicle log) |
| Clothing | the 67 old clothing types (T-shirt, Jeans, Parka…), `category`/warmth/wash defaults → `properties` |

Activities start as one **General** activity per life area (from the old `plan_categories`: Work, Exercise, School,
Personal, Hannah, Errands & car, Money & admin, Friends & family, Meals, Sleep & downtime) plus **Unsorted**; each
migrated task lands in its area's General activity, and Samuel splits out real activities (Oil change, Homework,
Pay a bill…) with their fields as he designs them.

## Asset hierarchy (`0016`, ISO 55001 style)
Portfolio › Asset class › Asset group › Asset (with attributes), e.g. Water › Hydrants › one hydrant, or
Personal › Electronics › Laptop › his MacBook. Tables kept their names so nothing else moves:

| Level | Table | Code | App |
|---|---|---|---|
| Portfolio | `portfolios` (new) | PF- | Assets › Portfolios |
| Asset class | `asset_groups` (+ `portfolio_id`) | AG- | Assets › Asset classes |
| Asset group | `asset_types` (attribute layout) | AT- | Assets › Asset groups |
| Asset | `things` | TH- | Assets › Assets |

`map_things` adds `asset_class_id, asset_class, asset_group_id, asset_group, portfolio`. The map draws one layer per
asset group, listed under its asset class in the layer panel (assets are points; lines and polygons for routes and zones).
The same migration renamed the `body` layer group to Health and folded the old Places module into More.

## Modules and tables
**Foundation** — `profiles` (one row per user, auto-created on sign-up; time zone, basemap, home place), `life_areas` (PARA), enum `entity_type` (every record kind).

**GIS core** — `places` (with `parent_id` for sub-places like Dad's house › Garage, TD-00007), `zones`, `devices` (phone, trackers; Traccar model, TD-00178), `location_points` (raw GPS, dedupe on device+time), `visits`, `map_layers` (layer catalog), `map_layer_prefs`.

**Money** — `bank_connections` (+ `private.bank_tokens`), `accounts`, `balance_snapshots`, `categories` (1-level nesting), `category_rules`, `provider_category_map`, `transactions`, `budget_periods` + `budget_lines`, `recurring` (bills + subscriptions + income, by `kind`), `receipts` + `receipt_lines`, `goals` (any numeric goal), `credit_reports` (factors as JSON), `invoices`, `sync_runs` (all feeds).

**Plan** — `activities` (the activity library), `projects`, `tasks` (`T-` codes, required activity + its `fields`, optional `place_id` for location-based tasks, `calendar_id`, RRULE), `task_dependencies`, `next_steps`, `calendars` (Apple Calendar colors), `events`, `ideas`.

**Health** (was Body) — `daily_metrics`, `sleep_nights`, `workouts` (with GPS `route`), `exercises` (13 muscles as a check), `workout_sets`, `body_measurements`, `checkins`.

**Kitchen** — `foods`, `food_units`, `pantry_items`, `recipes`, `recipe_ingredients`, `meal_plans`, `meal_plan_items`, `meals` (with `place_id` for meals out), `shopping_list_items`.

**Assets** — `portfolios`, `asset_groups` (asset classes), `asset_types` (asset groups, with attribute layout), `things` (every asset: own lat/lng or its place's), `vehicles` (1:1 detail: VIN, plate, year), `vehicle_logs` (fuel, service, repair, odometer…), `garments` (1:1 closet detail).

**People** — `people` (drone clients are people with circle `client`), `interactions`, `gifts`.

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
| `accounts`, `balance_snapshots` | same names | `account_type` → `type` (check list), `interest_rate` → `apr`; current balance → today's snapshot (`card_rewards` is empty and waits for its feature) |
| `transaction_categories`, `category_rules`, `plaid_category_map` | `categories`, `category_rules`, `provider_category_map` | `parent_category` text → `parent_id`; `category_type` → `kind` |
| `transactions` | `transactions` | `transaction_date` → `posted_on`, `location_lat/lon` → `lat/lng`, `plaid_transaction_id` → `external_id`, `plaid_category_*` → `provider_category*` |
| `budget_periods`, `budget_allocations` | `budget_periods`, `budget_lines` | `week_start/end` → `starts_on/ends_on` |
| `recurring_bills`, `subscriptions`, `income_sources` | `recurring` (`kind` bill / subscription / income) | amounts as positive cents; direction from `kind` |
| `receipts` + `receipt_items`, `grocery_trips` + `grocery_trip_items` | `receipts` + `receipt_lines` | grocery trips get `kind = 'grocery'` |
| `financial_goals` | `goals` | `unit = 'cents'` |
| `credit_snapshots` + `credit_factors` | `credit_reports` | factors folded into JSON |
| `plaid_sync_log`, `job_runs` | `sync_runs` | |
| `drone_invoices` | `invoices` | client → `people` |
| `projects`, `todos`, `todo_dependencies`, `next_steps`, `ideas`, `areas` | `projects`, `tasks`, `task_dependencies`, `next_steps`, `ideas`, `life_areas` | renumbered as `T-` (old `TD-` code kept in the crosswalk). `priority` text → 1–4. `todo_projects` → `links`. Each task → its area's General activity |
| `calendar_events`, `plan_categories` | `events`, `calendars` | `routine_blocks` is deprecated and is **not** carried over |
| `daily_activity` | `daily_metrics` | distance converted to metres |
| `sleep_nights`, `workouts`, `exercises`, `workout_sets`, `body_measurements`, `daily_checkins` | same idea | `checkin_date` → `on_date` |
| `food_items`, `food_unit_conversions`, `pantry_items`, `recipes`, `recipe_ingredients`, `meal_plans`, `meal_plan_items`, `grocery_list_items` | `foods`, `food_units`, `pantry_items`, `recipes`, `recipe_ingredients`, `meal_plans`, `meal_plan_items`, `shopping_list_items` | |
| `meal_log` + `meal_items` | `meals` (`items` JSON) | |
| `assets` + `asset_electronics` + `asset_instruments` | `things` + `asset_types` (from `category` › `sub_category`) + `attributes` | dollars → cents; `location_lat/lng` → `lat/lng`; `location_id` → `place_id` |
| `vehicles`, `asset_vehicles` | `things` (type Car) + `vehicles` | make/model → `things.brand/model`; mileage → an odometer log |
| `vehicle_services`, `vehicle_maintenance`, `fuel_logs` | `vehicle_logs` | |
| `wardrobe_items`, `clothing_types` | `things` (Clothing types) + `garments` | `clothing_types` → `asset_types`; outfits, wear log and laundry loads are empty and wait for their feature |
| `people`, `interactions`, `gifts` | `people`, `interactions`, `gifts` | `category` → `circle`; `gift_ideas` text → `gifts` rows; `interactions.gift_cents` → `gifts` |
| `documents` | `documents` | files copied between storage buckets into `<user id>/…` |
| `trips`, `trip_items`, `courses`, `assignments`, `drone_flights`, `drone_clients`, `apartment_listings` | `trips`, `trip_items`, `courses`, `assignments`, `flights`, `people`, `listings` | `education`, `housing_search` deprecated → not carried |
| `chat_actions` | `ai_actions` | |
| `app_secrets` | `private.secrets` | |
| `data_registry`, `tags`, `transaction_tags`, `spending_snapshots(+_lines)` | — | registry replaced by this doc; tags are `text[]` columns; snapshot was a one-off |

## Migration readiness (checked against real data, 2026-12-16)
Every constrained column was compared with the real values in the old database (read-only). Where real data
didn't fit, the **design** was fixed in migration `0010` instead of forcing the data:
`things.category` gained `accessory` (2 assets), `pantry_items.storage` gained `counter` (2 items), and
`tasks.completed_at` became **`closed_at`** (5 cancelled tasks carry their close date): open → none, done → required,
cancelled → optional.

**Dry run** (one read-only query applying the mappings below): 181 tasks, 13 projects, 36 assets → **0 rule
violations, 0 dangling references**. 34 of 36 assets have a position (own lat/lng or a saved place).

**Crosswalk:** `private.legacy_ids (old_table, old_id, old_code, new_table, new_id)` records where each old row went,
so foreign keys (task → asset, transaction → account, asset → location …) are rebuilt from it, and old codes stay findable.
**Task codes:** every task gets a `T-` code (Samuel, Dec 16), migrated ones too; the old `TD-` code stays in the
crosswalk so notes and chats that cite it can still be traced.

| Old value | New value |
|---|---|
| `todos.priority` high / medium / low / null | `tasks.priority` 1 / 2 / 3 / 4 (new default 4 = none) |
| `todos.completed_at` | `tasks.closed_at` |
| `todos.due_date` | `tasks.due_on` |
| `todos.category` (school, social, errands, money, personal, exercise) | `tasks.calendar_id` → `calendars` built from `plan_categories` (label + color) |
| `todos.domain_tag` / `area_id` | the task's activity (`activities.area_id` → `life_areas`, from `areas`) |
| `todos.asset_id` | `tasks.thing_id` via the crosswalk |
| `todo_projects` (extra projects) | `links` task → project, relation `also_in` |
| `projects.kind` finite / ongoing | project / ongoing |
| `projects.status` open / done | active / done |
| `assets.category` › `sub_category` | `asset_groups` › `asset_types` (starter library above) |
| `assets.estimated_value`, `purchase_price` (dollars) | `estimated_value_cents`, `purchase_price_cents` (× 100; price only when no transaction is linked) |
| `assets.location_lat/lng`, `location` (geography), `location_id` | `things.lat/lng`, `things.place_id` |
| `assets.item`, `owner` ("Samuel") | `things.name`, `belongs_to` null (null = his) |
| `asset_electronics` / `asset_instruments` columns | `things.serial_number` + `things.attributes`, keyed by the type's layout |
| `accounts.account_type` checking / credit card | checking / credit |
| `people.category` + `relationship` | `circle`: Mother, Father, Grandmother, Mom's boyfriend → family; Girlfriend → partner; Friend → friend; Boss, faculty contact → work |
| `gifts.direction` want / give | wishlist / give |
| `financial_goals.goal_type` savings, emergency_fund · `priority` high | `goals.kind` savings · `priority` 1 |
| `ideas.status` raw / exploring | new / testing |
| `next_steps.status` suggested / dismissed | open / dismissed |
| `visits.status` declined | ignored |
| `receipts.kind` dining / clothing | restaurant / retail |
| `meal_log.kind` eating_out / off_plan | restaurant / other (no plan item) |
| `pantry_items.status` in_stock · `location` | have · `storage` |
| `recipes.status` want_to_try | to_try |
| `meal_plans.status` draft | planned |
| `daily_activity.distance_walking_running_qty` (mi) | `daily_metrics.distance_m` (× 1609.344) |
| `location_points.speed_kmh` | `speed_mps` (÷ 3.6) |

## Running the data migration (`supabase/data/migrate_old_otto.sql`)
Written Dec 18; Samuel said go on Dec 18 (copy only, the old database is never changed). Installed in the new
project (migration `data_migration_tools`, fetched from this file at a pinned commit and checked by md5). It is not a schema migration: it adds a
`migrate` schema (functions + a raw copy of the old rows) to the new project and moves nothing by itself.
No database password is used anywhere (Samuel, Dec 18): a session with SQL access to both projects carries the data.
1. Samuel's account exists in the new Otto (user id `8ba72df9-…`); every row is owned by it.
2. **Batches 1–9** in `supabase/data/old_otto_read_queries.sql`: run each on the OLD project (plain SELECTs; the old
   database is only read). Each returns one line, `select * from migrate.add($otto${…}$otto$::jsonb, '<md5>');`: run
   it as-is on the NEW project. Batch 1 = the 56 small tables (~156 KB); 2 todos; 3 transactions (~380 KB);
   4–5 daily_activity; 6–9 location_points (~450 KB each). migrate.add refuses a batch whose md5 doesn't match (cut
   or changed on the way); running a batch again replaces it.
3. **Query 0** (last) on OLD returns `select migrate.expect('{…}');`: rows per table and the money totals. Run it on NEW.
4. On NEW: `select * from migrate.check();` — one line per table, `ok` when rows (and transaction / balance cents)
   match. A table that grew meanwhile (bank sync, a location point): re-run its batch and query 0.
5. `select * from migrate.run('<user id>');` is a dry run: it does everything, returns old vs new counts per table
   and the money checks (sum of transactions, latest balances), then undoes it all. It refuses if check isn't all ok.
6. `select * from migrate.run('<user id>', false);` is the real run. It refuses if he already has tasks,
   transactions or assets. Codes start at 00001 (T-00001…) in the old creation order.
7. `migrate.report('<user id>')` repeats the check any time; `private.legacy_ids` holds every old id and code;
   `migrate.skip` lists what was left out and why. Afterwards `drop schema migrate cascade` removes the staging copy.
Not carried: `plaid_items.access_token` (bank secrets never pass through chat; the bank comes over as "needs
login" and is linked again in the new Otto), the PostGIS/search columns, and unused columns of the four big tables.
(`migrate.load()` is the other way, server to server over dblink with a Vault connection string; not used.)

Decisions built in (from the real data, Dec 18): a $0 "fixed" bill → amount from past payments; a card payment
"from the account balance" → paid from checking, target = the card; a subscription that duplicates a bill merges
into it; the Jetta asset and the old `vehicles` row become one asset; a maintenance row on the same day as a
service log is the same work; card rewards → a note on the card; `people.gift_ideas` → a gift idea; a grocery trip
with no total keeps the sum of its lines; documents keep their old file path in notes (the old buckets are empty).
Samuel's calls (Dec 18), kept in `migrate.skip` with the reason (`migrate.decide()`): the closed checking account
AC-00001 and its one snapshot are left out, and its bills and income point at Primary Checking (where the wages
arrive) with a note; RB-00005 "Student loan payment" ($0) is a duplicate of RB-00009 Nelnet; subscriptions with no
bill that are one-off store charges (Richdale Convenience, 1 Stop Market) or flagged as likely false (checking
service fee, DashPass) are left out; `education` → `enrollments` (past → attended). Rows are matched by old code and
name, so a renumbered row is never skipped by accident.
Not moved: routine_blocks, chat_actions, plaid_sync_log, job_runs, data_registry, spending_snapshots,
app_secrets, and empty tables. Tested locally on fake rows covering each case: dry run leaves nothing behind, real
run counts and money totals match, RLS shows the rows to the owner only.

## Not done yet (next steps)
1. **Data migration** — approved Dec 18 and installed (above); loaded by JSON batches, no password.
2. **Edge functions** for the new project (plaid-*, health-ingest, location-ingest, calendar-sync, otto-chat, doc-extract, otto-tools): ported to the new table names, deployed only with Samuel's OK.
3. **Auth settings** (dashboard): after creating the one account, turn off new sign-ups and turn on leaked-password protection.
4. Clothing types (67 rows) come over as asset types with the data.
5. Editing in the app: add/edit records, and an editor for activity and asset-type layouts (today they're read-only).
6. Feeds: a car GPS tracker or other device posts into `devices` + `location_points` (location-ingest), so an asset can move on the map.
7. 3D models: placing a model on the map itself (at the asset's location, in the 3D map view).
