-- Otto (new database) · 0003 money
-- Money in integer cents. Sign: negative = money out of the account, positive = money in
-- (same as the old database and Plaid-after-flip). Planned (budget_lines, recurring) is kept
-- apart from actual (transactions, receipts).
-- Borrowed: Plaid (accounts/transactions fields), Monarch / Copilot (rules, recurring merged
-- bills + subscriptions + income, accounts filterable), YNAB (budget lines per period with
-- carry-in), Firefly III (single recurring table with a kind).

-- Bank connections (Plaid items). The access token never lives in an exposed schema.
create sequence public.bank_connections_code_seq;
create table public.bank_connections (
  id bigint generated always as identity primary key,
  code text not null default ('BK-' || lpad(nextval('public.bank_connections_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null default 'plaid',
  external_id text not null,              -- Plaid item_id
  institution_id text,
  institution_name text,
  status text not null default 'ok' check (status in ('ok', 'needs_login', 'error', 'disconnected')),
  last_error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (provider, external_id)
);
select private.own_table('public.bank_connections');

create table private.bank_tokens (
  connection_id bigint primary key references public.bank_connections (id) on delete cascade,
  access_token text not null,
  sync_cursor text,
  updated_at timestamptz not null default now()
);
revoke all on private.bank_tokens from public, anon, authenticated;

create table private.secrets (
  name text primary key,
  value text not null,
  created_at timestamptz not null default now()
);
revoke all on private.secrets from public, anon, authenticated;

create sequence public.accounts_code_seq;
create table public.accounts (
  id bigint generated always as identity primary key,
  code text not null default ('AC-' || lpad(nextval('public.accounts_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  connection_id bigint references public.bank_connections (id) on delete set null,
  external_id text,                       -- Plaid account_id
  name text not null,
  official_name text,
  institution text,
  type text not null check (type in ('checking', 'savings', 'credit', 'loan', 'investment', 'cash', 'other')),
  subtype text,
  mask text,
  currency text not null default 'USD',
  current_balance_cents bigint,
  available_balance_cents bigint,
  credit_limit_cents bigint,
  apr numeric(6,3),
  statement_balance_cents bigint,
  statement_date date,
  payment_due_date date,
  minimum_payment_cents bigint,
  balance_updated_at timestamptz,
  include_in_budget boolean not null default true,
  status text not null default 'open' check (status in ('open', 'closed')),
  color text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (connection_id, external_id)
);
select private.own_table('public.accounts');

create table public.balance_snapshots (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id bigint not null references public.accounts (id) on delete cascade,
  captured_on date not null,
  balance_cents bigint not null,
  created_at timestamptz not null default now(),
  unique (account_id, captured_on)
);
select private.own_table('public.balance_snapshots');

-- Categories, one level of nesting (Food › Groceries).
create sequence public.categories_code_seq;
create table public.categories (
  id bigint generated always as identity primary key,
  code text not null default ('CT-' || lpad(nextval('public.categories_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id bigint references public.categories (id) on delete set null,
  name text not null,
  kind text not null default 'expense' check (kind in ('expense', 'income', 'transfer', 'savings')),
  color text,
  icon text,
  default_weekly_cents bigint,            -- template for new budget periods
  rollover boolean not null default false,
  exclude_from_budget boolean not null default false,
  sort integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique nulls not distinct (owner_id, parent_id, name)
);
select private.own_table('public.categories');

create table public.category_rules (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  match_field text not null default 'merchant' check (match_field in ('merchant', 'description', 'provider_category')),
  match_text text not null,
  account_id bigint references public.accounts (id) on delete cascade,
  category_id bigint references public.categories (id) on delete cascade,
  exclude_from_budget boolean,
  priority integer not null default 100,
  created_from_transaction_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.category_rules');

create sequence public.transactions_code_seq;
create table public.transactions (
  id bigint generated always as identity primary key,
  code text not null default ('TX-' || lpad(nextval('public.transactions_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id bigint references public.accounts (id) on delete set null,
  posted_on date not null,
  authorized_on date,
  amount_cents bigint not null,           -- negative = out
  merchant text,
  description text,
  category_id bigint references public.categories (id) on delete set null,
  pending boolean not null default false,
  exclude_from_budget boolean not null default false,
  source text not null default 'manual' check (source in ('manual', 'plaid', 'import', 'otto')),
  external_id text,                       -- Plaid transaction_id
  pending_external_id text,
  provider_category text,                 -- Plaid personal_finance_category.primary
  provider_category_detail text,
  payment_channel text,
  place_id bigint references public.places (id) on delete set null,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  geom extensions.geometry(Point, 4326) generated always as (
    case when lat is null or lng is null then null
         else extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) end) stored,
  city text,
  region text,
  address text,
  tags text[] not null default '{}',
  notes text,
  reviewed_at timestamptz,               -- null = still in the review queue
  removed_at timestamptz,                -- provider removed it
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, source, external_id)
);
create index transactions_posted_idx on public.transactions (owner_id, posted_on desc);
create index transactions_account_idx on public.transactions (account_id, posted_on desc);
create index transactions_category_idx on public.transactions (category_id);
create index transactions_place_idx on public.transactions (place_id);
create index transactions_geom_idx on public.transactions using gist (geom);
create index transactions_merchant_trgm on public.transactions using gin (merchant extensions.gin_trgm_ops);
select private.own_table('public.transactions');

alter table public.category_rules
  add constraint category_rules_tx_fk foreign key (created_from_transaction_id) references public.transactions (id) on delete set null;

-- Provider category → Otto category (Plaid personal_finance_category).
create table public.provider_category_map (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null default 'plaid',
  provider_category text not null,
  category_id bigint references public.categories (id) on delete cascade,
  exclude_from_budget boolean not null default false,
  notes text,
  primary key (owner_id, provider, provider_category)
);
select private.own_table('public.provider_category_map');

-- Weekly (or any length) budget periods and their planned lines.
create sequence public.budget_periods_code_seq;
create table public.budget_periods (
  id bigint generated always as identity primary key,
  code text not null default ('BP-' || lpad(nextval('public.budget_periods_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  expected_income_cents bigint,
  status text not null default 'open' check (status in ('planned', 'open', 'closed')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code),
  unique (owner_id, starts_on),
  check (ends_on >= starts_on)
);
select private.own_table('public.budget_periods');

create table public.budget_lines (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  period_id bigint not null references public.budget_periods (id) on delete cascade,
  category_id bigint not null references public.categories (id) on delete cascade,
  planned_cents bigint not null default 0,
  carried_in_cents bigint not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (period_id, category_id)
);
select private.own_table('public.budget_lines');

-- Recurring money: bills, subscriptions and income in one table.
create sequence public.recurring_code_seq;
create table public.recurring (
  id bigint generated always as identity primary key,
  code text not null default ('RC-' || lpad(nextval('public.recurring_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('bill', 'subscription', 'income')),
  name text not null,
  amount_cents bigint not null,           -- expected amount, positive number; kind says the direction
  amount_source text not null default 'fixed' check (amount_source in ('fixed', 'account_balance', 'statement_balance', 'average')),
  cadence text not null check (cadence in ('weekly', 'biweekly', 'semimonthly', 'monthly', 'quarterly', 'yearly')),
  due_day smallint check (due_day between 1 and 31),
  next_due_on date,
  autopay boolean not null default false,
  account_id bigint references public.accounts (id) on delete set null,        -- pays from / lands in
  target_account_id bigint references public.accounts (id) on delete set null, -- card or loan being paid
  category_id bigint references public.categories (id) on delete set null,
  match_text text,                        -- merchant text that identifies a payment
  last_paid_on date,
  last_paid_cents bigint,
  last_paid_transaction_id bigint references public.transactions (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'paused', 'cancelled')),
  detected boolean not null default false,
  cancel_url text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.recurring');

-- Receipts from any store (groceries, restaurants, retail). Actual purchases, line by line.
create sequence public.receipts_code_seq;
create table public.receipts (
  id bigint generated always as identity primary key,
  code text not null default ('RE-' || lpad(nextval('public.receipts_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'other' check (kind in ('grocery', 'restaurant', 'retail', 'fuel', 'other')),
  merchant text,
  place_id bigint references public.places (id) on delete set null,
  purchased_on date not null,
  subtotal_cents bigint,
  tax_cents bigint,
  tip_cents bigint,
  total_cents bigint not null,
  transaction_id bigint references public.transactions (id) on delete set null,
  file_path text,                         -- storage: receipts/<owner>/…
  raw_text text,
  source text not null default 'manual',
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.receipts');

create table public.receipt_lines (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  receipt_id bigint not null references public.receipts (id) on delete cascade,
  line_no smallint,
  name text not null,
  raw_text text,
  quantity numeric(10,3),
  unit text,
  price_cents bigint,
  food_id bigint,                         -- FK added in 0006 (kitchen)
  thing_id bigint,                        -- FK added in 0007 (things)
  created_at timestamptz not null default now()
);
create index receipt_lines_receipt_idx on public.receipt_lines (receipt_id);
select private.own_table('public.receipt_lines');

-- Goals with a number (savings, payoff, steps, weight…).
create sequence public.goals_code_seq;
create table public.goals (
  id bigint generated always as identity primary key,
  code text not null default ('GL-' || lpad(nextval('public.goals_code_seq')::text, 5, '0')),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  kind text not null default 'savings' check (kind in ('savings', 'debt', 'purchase', 'metric')),
  unit text not null default 'cents',     -- cents, steps, lb, sessions…
  target_value numeric not null,
  current_value numeric not null default 0,
  target_date date,
  weekly_contribution numeric,
  account_id bigint references public.accounts (id) on delete set null,
  category_id bigint references public.categories (id) on delete set null,
  project_id bigint,                      -- FK added in 0004 (plan)
  priority smallint not null default 2 check (priority between 1 and 4),
  status text not null default 'active' check (status in ('active', 'paused', 'done', 'dropped')),
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, code)
);
select private.own_table('public.goals');

create table public.card_rewards (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id bigint not null references public.accounts (id) on delete cascade,
  category_name text not null,
  category_id bigint references public.categories (id) on delete set null,
  rate_pct numeric(5,2) not null,
  cap_cents bigint,
  starts_on date,
  ends_on date,
  activated boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.own_table('public.card_rewards');

-- Credit reports: score + factor ratings in one row (factors = [{factor, rating, impact}]).
create table public.credit_reports (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  captured_on date not null,
  source text not null,
  score integer check (score between 300 and 900),
  band text,
  factors jsonb not null default '[]'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  unique (owner_id, source, captured_on)
);
select private.own_table('public.credit_reports');

-- Sync runs for every feed (Plaid, Health, OwnTracks, iCloud…).
create table public.sync_runs (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  feed text not null,                     -- plaid, health, owntracks, icloud
  connection_id bigint references public.bank_connections (id) on delete cascade,
  trigger text,
  ran_at timestamptz not null default now(),
  ok boolean not null,
  counts jsonb not null default '{}'::jsonb,
  error text
);
create index sync_runs_feed_idx on public.sync_runs (owner_id, feed, ran_at desc);
select private.own_table('public.sync_runs');
