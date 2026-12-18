-- Otto · read queries for the data migration (run on the OLD project "Personal Database", ref qqsexwiqhaaimxuswsei).
-- Every query here is a plain SELECT: the old database is only read, never changed.
-- Each returns one column `sql`: a single line to run AS-IS on the NEW project "Otto" (ref wjopvobliryldmnavwho).
-- `bytes` is the batch size (each stays under ~500 KB). Batches are compact: column names once, then rows as arrays.
-- migrate.add() checks each batch's md5 and refuses one that was cut or changed; re-running a batch replaces it.
-- Left out on purpose: plaid_items.access_token (a bank secret never goes through chat; the bank is linked again in
-- the new Otto), the PostGIS/search columns (rebuilt from lat/lng and text in the new database), and the columns of
-- the four big tables that the transform does not use.
--
-- Run order (details and the checks: next/docs/DATABASE.md, "Running the data migration"):
--   Batches 1–9 on OLD → run each returned line on NEW. Then query 0 on OLD → run its line on NEW (it is run last, so
--   rows the old database's own jobs add during the copy are counted where they were loaded). Then, on NEW:
--   select * from migrate.check();   all ok → migrate.run('<user id>') dry run → migrate.run('<user id>', false).
-- If check shows a table short (a bank sync or location point arrived in between), re-run that table's batch and query 0.

-- ── Batch 1: the 56 small tables, every column ──
with s(t, j) as (
  select 'accounts', to_jsonb(x) - 'location' - 'geom' - 'search' from public.accounts x
  union all select 'areas', to_jsonb(x) - 'location' - 'geom' - 'search' from public.areas x
  union all select 'asset_electronics', to_jsonb(x) - 'location' - 'geom' - 'search' from public.asset_electronics x
  union all select 'assets', to_jsonb(x) - 'location' - 'geom' - 'search' from public.assets x
  union all select 'balance_snapshots', to_jsonb(x) - 'location' - 'geom' - 'search' from public.balance_snapshots x
  union all select 'body_measurements', to_jsonb(x) - 'location' - 'geom' - 'search' from public.body_measurements x
  union all select 'budget_allocations', to_jsonb(x) - 'location' - 'geom' - 'search' from public.budget_allocations x
  union all select 'budget_periods', to_jsonb(x) - 'location' - 'geom' - 'search' from public.budget_periods x
  union all select 'card_rewards', to_jsonb(x) - 'location' - 'geom' - 'search' from public.card_rewards x
  union all select 'category_rules', to_jsonb(x) - 'location' - 'geom' - 'search' from public.category_rules x
  union all select 'clothing_types', to_jsonb(x) - 'location' - 'geom' - 'search' from public.clothing_types x
  union all select 'credit_factors', to_jsonb(x) - 'location' - 'geom' - 'search' from public.credit_factors x
  union all select 'credit_snapshots', to_jsonb(x) - 'location' - 'geom' - 'search' from public.credit_snapshots x
  union all select 'daily_checkins', to_jsonb(x) - 'location' - 'geom' - 'search' from public.daily_checkins x
  union all select 'documents', to_jsonb(x) - 'location' - 'geom' - 'search' from public.documents x
  union all select 'education', to_jsonb(x) - 'location' - 'geom' - 'search' from public.education x
  union all select 'exercises', to_jsonb(x) - 'location' - 'geom' - 'search' from public.exercises x
  union all select 'financial_goals', to_jsonb(x) - 'location' - 'geom' - 'search' from public.financial_goals x
  union all select 'food_items', to_jsonb(x) - 'location' - 'geom' - 'search' from public.food_items x
  union all select 'food_unit_conversions', to_jsonb(x) - 'location' - 'geom' - 'search' from public.food_unit_conversions x
  union all select 'gifts', to_jsonb(x) - 'location' - 'geom' - 'search' from public.gifts x
  union all select 'grocery_list_items', to_jsonb(x) - 'location' - 'geom' - 'search' from public.grocery_list_items x
  union all select 'grocery_trip_items', to_jsonb(x) - 'location' - 'geom' - 'search' from public.grocery_trip_items x
  union all select 'grocery_trips', to_jsonb(x) - 'location' - 'geom' - 'search' from public.grocery_trips x
  union all select 'ideas', to_jsonb(x) - 'location' - 'geom' - 'search' from public.ideas x
  union all select 'income_sources', to_jsonb(x) - 'location' - 'geom' - 'search' from public.income_sources x
  union all select 'locations', to_jsonb(x) - 'location' - 'geom' - 'search' from public.locations x
  union all select 'meal_items', to_jsonb(x) - 'location' - 'geom' - 'search' from public.meal_items x
  union all select 'meal_log', to_jsonb(x) - 'location' - 'geom' - 'search' from public.meal_log x
  union all select 'meal_plan_items', to_jsonb(x) - 'location' - 'geom' - 'search' from public.meal_plan_items x
  union all select 'meal_plans', to_jsonb(x) - 'location' - 'geom' - 'search' from public.meal_plans x
  union all select 'next_steps', to_jsonb(x) - 'location' - 'geom' - 'search' from public.next_steps x
  union all select 'pantry_items', to_jsonb(x) - 'location' - 'geom' - 'search' from public.pantry_items x
  union all select 'people', to_jsonb(x) - 'location' - 'geom' - 'search' from public.people x
  union all select 'plaid_category_map', to_jsonb(x) - 'location' - 'geom' - 'search' from public.plaid_category_map x
  union all select 'plaid_items', to_jsonb(x) - 'location' - 'geom' - 'search' - 'access_token' from public.plaid_items x
  union all select 'plan_categories', to_jsonb(x) - 'location' - 'geom' - 'search' from public.plan_categories x
  union all select 'projects', to_jsonb(x) - 'location' - 'geom' - 'search' from public.projects x
  union all select 'receipt_items', to_jsonb(x) - 'location' - 'geom' - 'search' from public.receipt_items x
  union all select 'receipts', to_jsonb(x) - 'location' - 'geom' - 'search' from public.receipts x
  union all select 'recipe_ingredients', to_jsonb(x) - 'location' - 'geom' - 'search' from public.recipe_ingredients x
  union all select 'recipes', to_jsonb(x) - 'location' - 'geom' - 'search' from public.recipes x
  union all select 'recurring_bills', to_jsonb(x) - 'location' - 'geom' - 'search' from public.recurring_bills x
  union all select 'sleep_nights', to_jsonb(x) - 'location' - 'geom' - 'search' from public.sleep_nights x
  union all select 'subscriptions', to_jsonb(x) - 'location' - 'geom' - 'search' from public.subscriptions x
  union all select 'todo_dependencies', to_jsonb(x) - 'location' - 'geom' - 'search' from public.todo_dependencies x
  union all select 'todo_projects', to_jsonb(x) - 'location' - 'geom' - 'search' from public.todo_projects x
  union all select 'transaction_categories', to_jsonb(x) - 'location' - 'geom' - 'search' from public.transaction_categories x
  union all select 'vehicle_maintenance', to_jsonb(x) - 'location' - 'geom' - 'search' from public.vehicle_maintenance x
  union all select 'vehicle_services', to_jsonb(x) - 'location' - 'geom' - 'search' from public.vehicle_services x
  union all select 'vehicles', to_jsonb(x) - 'location' - 'geom' - 'search' from public.vehicles x
  union all select 'visits', to_jsonb(x) - 'location' - 'geom' - 'search' from public.visits x
  union all select 'wardrobe_items', to_jsonb(x) - 'location' - 'geom' - 'search' from public.wardrobe_items x
  union all select 'workout_sets', to_jsonb(x) - 'location' - 'geom' - 'search' from public.workout_sets x
  union all select 'workouts', to_jsonb(x) - 'location' - 'geom' - 'search' from public.workouts x
  union all select 'zones', to_jsonb(x) - 'location' - 'geom' - 'search' from public.zones x
),
c(t, c) as (select s.t, array_agg(distinct k.k order by k.k) from s, jsonb_object_keys(s.j) k(k) group by s.t),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'small', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Batch 2: todos ──
with s(t, j) as (select 'todos', to_jsonb(x) from public.todos x),
c(t, c) as (values ('todos', array['id', 'code', 'title', 'notes', 'status', 'priority', 'due_date', 'hard_deadline', 'scheduled_start', 'scheduled_end', 'effort_minutes', 'someday', 'project_id', 'category', 'asset_id', 'area_id', 'domain_tag', 'claimed_by', 'claimed_at', 'completed_at', 'reviewed_at', 'created_at']::text[])),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'todos', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Batch 3: transactions ──
with s(t, j) as (select 'transactions', to_jsonb(x) from public.transactions x),
c(t, c) as (values ('transactions', array['id', 'code', 'account_id', 'transaction_date', 'authorized_date', 'amount_cents', 'merchant', 'description', 'category_id', 'pending', 'exclude_from_budget', 'source', 'plaid_transaction_id', 'plaid_pending_transaction_id', 'plaid_category_primary', 'plaid_category_detailed', 'payment_channel', 'location_lat', 'location_lon', 'location_city', 'location_region', 'location_address', 'notes', 'removed_at', 'created_at']::text[])),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'transactions', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Batch 4: daily_activity (ids first–1600) ──
with s(t, j) as (select 'daily_activity', to_jsonb(x) from public.daily_activity x where x.id <= 1600),
c(t, c) as (values ('daily_activity', array['id', 'activity_date', 'steps', 'active_energy_kcal', 'distance_walking_running_qty', 'distance_unit', 'resting_hr_bpm', 'hrv_ms', 'source', 'created_at', 'updated_at']::text[])),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'daily_activity_1_1600', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Batch 5: daily_activity (ids 1601–last) ──
with s(t, j) as (select 'daily_activity', to_jsonb(x) from public.daily_activity x where x.id >= 1601),
c(t, c) as (values ('daily_activity', array['id', 'activity_date', 'steps', 'active_energy_kcal', 'distance_walking_running_qty', 'distance_unit', 'resting_hr_bpm', 'hrv_ms', 'source', 'created_at', 'updated_at']::text[])),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'daily_activity_1601_end', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Batch 6: location_points (ids first–3500) ──
with s(t, j) as (select 'location_points', to_jsonb(x) from public.location_points x where x.id <= 3500),
c(t, c) as (values ('location_points', array['id', 'device', 'recorded_at', 'lat', 'lon', 'accuracy_m', 'altitude_m', 'speed_kmh', 'battery_pct', 'source', 'created_at']::text[])),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'location_points_1_3500', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Batch 7: location_points (ids 3501–7000) ──
with s(t, j) as (select 'location_points', to_jsonb(x) from public.location_points x where x.id >= 3501 and x.id <= 7000),
c(t, c) as (values ('location_points', array['id', 'device', 'recorded_at', 'lat', 'lon', 'accuracy_m', 'altitude_m', 'speed_kmh', 'battery_pct', 'source', 'created_at']::text[])),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'location_points_3501_7000', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Batch 8: location_points (ids 7001–10500) ──
with s(t, j) as (select 'location_points', to_jsonb(x) from public.location_points x where x.id >= 7001 and x.id <= 10500),
c(t, c) as (values ('location_points', array['id', 'device', 'recorded_at', 'lat', 'lon', 'accuracy_m', 'altitude_m', 'speed_kmh', 'battery_pct', 'source', 'created_at']::text[])),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'location_points_7001_10500', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Batch 9: location_points (ids 10501–last) ──
with s(t, j) as (select 'location_points', to_jsonb(x) from public.location_points x where x.id >= 10501),
c(t, c) as (values ('location_points', array['id', 'device', 'recorded_at', 'lat', 'lon', 'accuracy_m', 'altitude_m', 'speed_kmh', 'battery_pct', 'source', 'created_at']::text[])),
tabs as (select s.t, jsonb_build_object('c', to_jsonb(c.c), 'r', jsonb_agg((select jsonb_agg(s.j -> u.k order by u.o) from unnest(c.c) with ordinality u(k, o))
           order by (s.j ->> 'id')::bigint nulls last, s.j::text)) v
         from s join c using (t) group by s.t, c.c),
b(b) as (select jsonb_build_object('b', 'location_points_10501_end', 'tables', coalesce(jsonb_object_agg(t, v), '{}'::jsonb)) from tabs)
select case when position('$otto$' in b::text) > 0 then 'STOP: the data contains $otto$, tell the code session'
       else 'select * from migrate.add($otto$' || b::text || '$otto$::jsonb, ''' || md5(b::text) || ''');' end as sql,
       length(b::text) as bytes
from b;

-- ── Query 0 (run LAST): what the old database holds, rows per table and money totals ──
select format('select migrate.expect(%L::jsonb);', jsonb_object_agg(t, jsonb_strip_nulls(jsonb_build_object('n', n, 'cents', cents))))::text as sql
from (
  select 'accounts', count(*), sum(current_balance_cents)::bigint from public.accounts
  union all select 'areas', count(*), null::bigint from public.areas
  union all select 'asset_electronics', count(*), null::bigint from public.asset_electronics
  union all select 'assets', count(*), null::bigint from public.assets
  union all select 'balance_snapshots', count(*), null::bigint from public.balance_snapshots
  union all select 'body_measurements', count(*), null::bigint from public.body_measurements
  union all select 'budget_allocations', count(*), null::bigint from public.budget_allocations
  union all select 'budget_periods', count(*), null::bigint from public.budget_periods
  union all select 'card_rewards', count(*), null::bigint from public.card_rewards
  union all select 'category_rules', count(*), null::bigint from public.category_rules
  union all select 'clothing_types', count(*), null::bigint from public.clothing_types
  union all select 'credit_factors', count(*), null::bigint from public.credit_factors
  union all select 'credit_snapshots', count(*), null::bigint from public.credit_snapshots
  union all select 'daily_activity', count(*), null::bigint from public.daily_activity
  union all select 'daily_checkins', count(*), null::bigint from public.daily_checkins
  union all select 'documents', count(*), null::bigint from public.documents
  union all select 'education', count(*), null::bigint from public.education
  union all select 'exercises', count(*), null::bigint from public.exercises
  union all select 'financial_goals', count(*), null::bigint from public.financial_goals
  union all select 'food_items', count(*), null::bigint from public.food_items
  union all select 'food_unit_conversions', count(*), null::bigint from public.food_unit_conversions
  union all select 'gifts', count(*), null::bigint from public.gifts
  union all select 'grocery_list_items', count(*), null::bigint from public.grocery_list_items
  union all select 'grocery_trip_items', count(*), null::bigint from public.grocery_trip_items
  union all select 'grocery_trips', count(*), null::bigint from public.grocery_trips
  union all select 'ideas', count(*), null::bigint from public.ideas
  union all select 'income_sources', count(*), null::bigint from public.income_sources
  union all select 'location_points', count(*), null::bigint from public.location_points
  union all select 'locations', count(*), null::bigint from public.locations
  union all select 'meal_items', count(*), null::bigint from public.meal_items
  union all select 'meal_log', count(*), null::bigint from public.meal_log
  union all select 'meal_plan_items', count(*), null::bigint from public.meal_plan_items
  union all select 'meal_plans', count(*), null::bigint from public.meal_plans
  union all select 'next_steps', count(*), null::bigint from public.next_steps
  union all select 'pantry_items', count(*), null::bigint from public.pantry_items
  union all select 'people', count(*), null::bigint from public.people
  union all select 'plaid_category_map', count(*), null::bigint from public.plaid_category_map
  union all select 'plaid_items', count(*), null::bigint from public.plaid_items
  union all select 'plan_categories', count(*), null::bigint from public.plan_categories
  union all select 'projects', count(*), null::bigint from public.projects
  union all select 'receipt_items', count(*), null::bigint from public.receipt_items
  union all select 'receipts', count(*), null::bigint from public.receipts
  union all select 'recipe_ingredients', count(*), null::bigint from public.recipe_ingredients
  union all select 'recipes', count(*), null::bigint from public.recipes
  union all select 'recurring_bills', count(*), null::bigint from public.recurring_bills
  union all select 'sleep_nights', count(*), null::bigint from public.sleep_nights
  union all select 'subscriptions', count(*), null::bigint from public.subscriptions
  union all select 'todo_dependencies', count(*), null::bigint from public.todo_dependencies
  union all select 'todo_projects', count(*), null::bigint from public.todo_projects
  union all select 'todos', count(*), null::bigint from public.todos
  union all select 'transaction_categories', count(*), null::bigint from public.transaction_categories
  union all select 'transactions', count(*), sum(amount_cents)::bigint from public.transactions
  union all select 'vehicle_maintenance', count(*), null::bigint from public.vehicle_maintenance
  union all select 'vehicle_services', count(*), null::bigint from public.vehicle_services
  union all select 'vehicles', count(*), null::bigint from public.vehicles
  union all select 'visits', count(*), null::bigint from public.visits
  union all select 'wardrobe_items', count(*), null::bigint from public.wardrobe_items
  union all select 'workout_sets', count(*), null::bigint from public.workout_sets
  union all select 'workouts', count(*), null::bigint from public.workouts
  union all select 'zones', count(*), null::bigint from public.zones
) m(t, n, cents);
