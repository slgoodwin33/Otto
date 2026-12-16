-- Otto (new database) · 0011 one fact, one place
-- Samuel's rule (Dec 16): each fact is stored once (never two amounts for one payment), and a
-- table exists only for something important to him or for a feature the app has.
--
-- 1. Task codes: every task is T-, migrated ones too (old TD- codes live in private.legacy_ids).
-- 2. A payment's amount and date live on the transaction. A record that points to its payment
--    (transaction_id) does not repeat the amount; it carries its own amount only while it has
--    no payment yet (a quote, a printed receipt still waiting for its bank charge…).
-- 3. A balance lives in balance_snapshots only; v_accounts shows the latest one.
-- 4. Tables with no data in the old Otto and no feature in the new app are dropped. They come
--    back, designed with the feature, when it is built.

-- ── 1. Task codes ──
comment on column public.tasks.code is
  'DB-assigned T-00001…; migrated tasks get T- codes too (their old TD- code is kept in private.legacy_ids.old_code)';

-- ── 3. Balances: one place ──
alter table public.balance_snapshots
  add column available_cents bigint,
  add column captured_at timestamptz not null default now();
comment on table public.balance_snapshots is
  'One balance reading per account per day (sync upserts today''s row); the latest row is the current balance';
alter table public.accounts
  drop column current_balance_cents,
  drop column available_balance_cents,
  drop column balance_updated_at;

create view public.v_accounts with (security_invoker = true) as
  select a.*, s.balance_cents, s.available_cents, s.captured_at as balance_at
  from public.accounts a
  left join lateral (
    select b.balance_cents, b.available_cents, b.captured_at
    from public.balance_snapshots b
    where b.account_id = a.id
    order by b.captured_on desc
    limit 1) s on true;

-- ── 2. Payments: one place ──
-- Recurring: each payment points at its bill (transactions.recurring_id); "last paid" is read
-- from there. The expected amount is stored only when it is fixed.
alter table public.transactions
  add column recurring_id bigint references public.recurring (id) on delete set null;
create index transactions_recurring_idx on public.transactions (recurring_id, posted_on desc);

alter table public.recurring
  drop column last_paid_on,
  drop column last_paid_cents,
  drop column last_paid_transaction_id,
  alter column amount_cents drop not null,
  add constraint recurring_amount_only_when_fixed check ((amount_source = 'fixed') = (amount_cents is not null)),
  -- a card or loan payment is due when the account says; the date is not copied onto the bill
  add constraint recurring_due_from_target_account check (target_account_id is null or next_due_on is null);
comment on column public.recurring.amount_cents is
  'Expected amount when amount_source = fixed (positive; kind says the direction); otherwise read from the account or past payments';

create view public.v_recurring with (security_invoker = true) as
  select r.*,
         coalesce(r.next_due_on, ta.payment_due_date) as due_on,
         case r.amount_source
           when 'fixed' then r.amount_cents
           when 'statement_balance' then ta.statement_balance_cents
           when 'account_balance' then abs(tb.balance_cents)
           when 'average' then avg3.cents
         end as expected_cents,
         lp.posted_on as last_paid_on,
         abs(lp.amount_cents) as last_paid_cents,
         lp.id as last_paid_transaction_id
  from public.recurring r
  left join public.accounts ta on ta.id = r.target_account_id
  left join lateral (
    select b.balance_cents from public.balance_snapshots b
    where b.account_id = r.target_account_id order by b.captured_on desc limit 1) tb on true
  left join lateral (
    select t.id, t.posted_on, t.amount_cents from public.transactions t
    where t.recurring_id = r.id and t.removed_at is null
    order by t.posted_on desc limit 1) lp on true
  left join lateral (
    select round(avg(abs(x.amount_cents)))::bigint as cents from (
      select t.amount_cents from public.transactions t
      where t.recurring_id = r.id and t.removed_at is null
      order by t.posted_on desc limit 3) x) avg3 on true;

-- Receipts: the lines are the detail; the subtotal is their sum. The printed total is kept only
-- until the receipt is matched to its charge, then the transaction holds the amount.
alter table public.receipts
  drop column subtotal_cents,
  alter column total_cents drop not null,
  add constraint receipts_amount_on_payment check (transaction_id is null or total_cents is null),
  add constraint receipts_amount_known check (transaction_id is not null or total_cents is not null);
comment on column public.receipts.total_cents is
  'Printed total, only while the receipt has no transaction; once matched, the transaction holds the amount';

create view public.v_receipts with (security_invoker = true) as
  select r.*,
         coalesce(-t.amount_cents, r.total_cents) as amount_cents,
         l.lines_cents
  from public.receipts r
  left join public.transactions t on t.id = r.transaction_id
  left join lateral (
    select sum(rl.price_cents)::bigint as lines_cents
    from public.receipt_lines rl where rl.receipt_id = r.id) l on true;

-- Things, vehicle logs, gifts: own amount only while there is no payment record.
alter table public.things
  add constraint things_price_on_payment check (transaction_id is null or purchase_price_cents is null);
comment on column public.things.purchase_price_cents is
  'What it cost, only when no transaction is linked (older purchases, gifts); otherwise the transaction holds it';

alter table public.vehicle_logs
  add constraint vehicle_logs_cost_on_payment check (transaction_id is null or cost_cents is null);
-- price per gallon is cost ÷ gallons: not stored
alter table public.vehicle_logs drop column price_per_gal_cents;

alter table public.gifts
  add constraint gifts_price_on_payment check (transaction_id is null or price_cents is null);
comment on column public.gifts.price_cents is
  'Listed price of an idea or wish; once bought and linked to its transaction, the transaction holds it';

-- Invoices: the billed amount is the invoice's own fact; the payment date is the transaction's.
alter table public.invoices
  add constraint invoices_paid_on_payment check (transaction_id is null or paid_on is null);

-- Shopping list: what was actually paid is on the receipt line, not the list.
alter table public.shopping_list_items drop column actual_price_cents;

-- Goals: a goal tied to an account reads its progress from the account's balance.
alter table public.goals
  alter column current_value drop not null,
  alter column current_value drop default,
  add constraint goals_progress_from_account check (account_id is null or current_value is null);

create view public.v_goals with (security_invoker = true) as
  select g.*,
         case when g.account_id is not null then abs(s.balance_cents)::numeric else g.current_value end as progress
  from public.goals g
  left join lateral (
    select b.balance_cents from public.balance_snapshots b
    where b.account_id = g.account_id order by b.captured_on desc limit 1) s on true;

-- ── 4. Tables with no data and no feature ──
drop table public.laundry_load_items;
drop table public.laundry_loads;
drop table public.wear_log;            -- garments keep last_worn_on / wears_since_wash / laundry_status
drop table public.outfit_items;
drop table public.outfits;
drop table public.card_rewards;
drop table public.person_dates;        -- birthdays stay on people.birthday
drop table public.map_views;
-- entity_type keeps its 'outfit' value: Postgres cannot drop an enum value, and nothing uses it.
