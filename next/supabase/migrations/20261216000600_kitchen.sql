-- Otto (new database) · 0006 kitchen
-- Borrowed: Grocy (products with purchase unit + conversions, stock by storage location,
-- best-before), Mealie / Paprika (recipes, ingredients, meal plan), Cronometer (meal log).

create sequence public.foods_code_seq;
create table public.foods (
  id bigint generated always as identity primary key,
  code text not null default ('FD-' || lpad(nextval('public.foods_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  emoji text,
  store_section text,
  purchase_unit text,
  typical_price_cents integer,
  price_as_of date,
  staple boolean not null default false,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, name)
);
select private.own_table('public.foods');

alter table public.receipt_lines
  add constraint receipt_lines_food_fk foreign key (food_id) references public.foods (id) on delete set null;

create table public.food_units (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  food_id bigint not null references public.foods (id) on delete cascade,
  unit text not null,                     -- recipe unit, e.g. cup
  per_purchase numeric(10,3) not null,    -- how many of `unit` in one purchase unit
  notes text,
  created_at timestamptz not null default now(),
  unique (food_id, unit)
);
select private.own_table('public.food_units');

create table public.pantry_items (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  food_id bigint not null references public.foods (id) on delete cascade,
  quantity numeric(10,3),
  unit text,
  storage text not null default 'pantry' check (storage in ('pantry', 'fridge', 'freezer', 'other')),
  status text not null default 'have' check (status in ('have', 'low', 'out')),
  purchased_on date,
  best_before date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.pantry_items');

create sequence public.recipes_code_seq;
create table public.recipes (
  id bigint generated always as identity primary key,
  code text not null default ('RP-' || lpad(nextval('public.recipes_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  emoji text,
  cuisine text,
  meal_type text,
  servings smallint,
  prep_min smallint,
  cook_min smallint,
  rating smallint check (rating between 1 and 5),
  freezer_friendly boolean not null default false,
  status text not null default 'active' check (status in ('active', 'to_try', 'retired')),
  last_made_on date,
  instructions text,
  source_url text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.recipes');

create table public.recipe_ingredients (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  recipe_id bigint not null references public.recipes (id) on delete cascade,
  food_id bigint not null references public.foods (id) on delete restrict,
  quantity numeric(10,3),
  unit text,
  prep_note text,
  optional boolean not null default false,
  sort smallint not null default 0,
  created_at timestamptz not null default now()
);
create index recipe_ingredients_recipe_idx on public.recipe_ingredients (recipe_id);
select private.own_table('public.recipe_ingredients');

create sequence public.meal_plans_code_seq;
create table public.meal_plans (
  id bigint generated always as identity primary key,
  code text not null default ('MP-' || lpad(nextval('public.meal_plans_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  starts_on date not null,
  ends_on date,
  budget_cents integer,
  budget_period_id bigint references public.budget_periods (id) on delete set null,
  status text not null default 'planned' check (status in ('planned', 'active', 'done')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.meal_plans');

create table public.meal_plan_items (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  meal_plan_id bigint not null references public.meal_plans (id) on delete cascade,
  recipe_id bigint references public.recipes (id) on delete set null,
  title text,
  meal_type text,
  planned_on date,
  servings smallint,
  recipe_scale numeric(5,2) not null default 1,
  leftover_of bigint references public.meal_plan_items (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.meal_plan_items');

-- Meals eaten (home, restaurant, takeout). Restaurant meals sit on the map via place / lat-lng.
create sequence public.meals_code_seq;
create table public.meals (
  id bigint generated always as identity primary key,
  code text not null default ('ML-' || lpad(nextval('public.meals_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  eaten_on date not null,
  meal_type text check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  kind text not null default 'home' check (kind in ('home', 'restaurant', 'takeout', 'work', 'other')),
  title text,
  vendor text,
  recipe_id bigint references public.recipes (id) on delete set null,
  meal_plan_item_id bigint references public.meal_plan_items (id) on delete set null,
  servings numeric(4,1),
  place_id bigint references public.places (id) on delete set null,
  transaction_id bigint references public.transactions (id) on delete set null,
  items jsonb not null default '[]'::jsonb,   -- [{name, quantity, unit, detail}]
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.meals');

create table public.shopping_list_items (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  meal_plan_id bigint references public.meal_plans (id) on delete set null,
  food_id bigint references public.foods (id) on delete set null,
  label text not null,
  quantity numeric(10,3),
  unit text,
  needed text,                            -- "for 2 recipes"
  est_price_cents integer,
  actual_price_cents integer,
  checked boolean not null default false,
  on_hand boolean not null default false,
  source text not null default 'manual',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.shopping_list_items');
