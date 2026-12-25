-- Money: cards and a monthly credit score (proposed by OTTO: Money for OTTO: Lead to review and apply; Samuel approved both, Dec 23).
-- Additive: one new table, one new nullable column, one constraint loosened, two checks. Nothing is dropped, renamed or deleted.
--
-- Already there and used as they are: accounts, card_rewards (rate, cap, dates, activated), credit_snapshots (score by date and source).
-- So the credit score needs no new table: a month's entry is a credit_snapshots row with source 'Discover' and score_value.
-- Borrowed:
--   Plaid    accounts.mask: only the last digits are ever kept. A card gets its own last4 because a debit card's number differs
--            from its account's number.
--   CardPin  (open-source rewards wallet) cards and reward rules kept apart, many rules to one card.
-- Never stored: a full card number, security code or expiry date. The checks below refuse a number typed into the name.

-- 1. Cards
create sequence if not exists public.cards_code_seq;
create table if not exists public.cards (
  id bigint generated always as identity primary key,
  code text not null unique default ('CD-' || lpad(nextval('public.cards_code_seq')::text, 5, '0')),
  name text not null check (btrim(name) <> '' and regexp_replace(name, '[^0-9]', '', 'g') !~ '[0-9]{7}'),
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  kind text not null default 'credit' check (kind in ('credit', 'debit')),
  account_id bigint references public.accounts (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'closed')),
  created_at timestamptz not null default now()
);
create index if not exists cards_account_idx on public.cards (account_id);

-- 2. A reward belongs to a card. account_id stays for the rows that have it; a card with no bank account here can have rewards too.
alter table public.card_rewards add column if not exists card_id bigint references public.cards (id) on delete restrict;
alter table public.card_rewards alter column account_id drop not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.card_rewards'::regclass and conname = 'card_rewards_owner_check') then
    alter table public.card_rewards add constraint card_rewards_owner_check check (num_nonnulls(card_id, account_id) > 0);
  end if;
  -- 3. The monthly score: a FICO score is 300 to 850.
  if not exists (select 1 from pg_constraint where conrelid = 'public.credit_snapshots'::regclass and conname = 'credit_snapshots_score_check') then
    alter table public.credit_snapshots add constraint credit_snapshots_score_check check (score_value between 300 and 850);
  end if;
end $$;
create index if not exists card_rewards_card_idx on public.card_rewards (card_id, period_end desc);

-- 4. Start with the credit cards already in accounts (their mask is the card's last four), and hand them their rewards.
--    A debit card's last four isn't its account's, so Samuel adds that one in the app.
insert into public.cards (name, last4, kind, account_id)
select btrim(regexp_replace(a.name, '\s*\([^)]*\)\s*$', '')), a.mask, 'credit', a.id
from public.accounts a
where a.account_type in ('credit card', 'credit') and a.status is distinct from 'closed' and a.mask ~ '^[0-9]{4}$'
  and not exists (select 1 from public.cards c where c.account_id = a.id);
update public.card_rewards r set card_id = c.id
from public.cards c where r.card_id is null and c.account_id = r.account_id and c.kind = 'credit';

-- RLS: the owner check is copied from an existing policy, so no email is written here.
alter table public.cards enable row level security;
do $$
declare q text;
begin
  select pg_get_expr(polqual, polrelid) into q from pg_policy where polrelid = 'public.zones'::regclass and polcmd in ('*', 'r') limit 1;
  if q is null then raise exception 'no owner policy to copy'; end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.cards'::regclass and polname = 'cards_owner_all') then
    execute format('create policy cards_owner_all on public.cards for all to authenticated using (%s) with check (%s)', q, q);
  end if;
end $$;
revoke all on public.cards from anon;
grant select, insert, update, delete on public.cards to authenticated;
grant usage on sequence public.cards_code_seq to authenticated;

insert into public.data_registry (table_name, area_key, holds, status, notes) values
  ('cards', 'money', 'Payment cards: name, last four digits, credit or debit', 'canonical', 'OTTO Money module; never full numbers or security codes. Rewards are in card_rewards (card_id)')
on conflict (table_name) do nothing;
