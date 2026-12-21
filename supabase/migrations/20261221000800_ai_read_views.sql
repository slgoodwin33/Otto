-- TD-00097: AI-friendly read views. A few wide, already-joined views so an assistant (otto-chat, a chat session,
-- a future edge API) reads one simple place instead of joining tables itself.
-- Borrowed: the dbt "mart" convention (one documented view per question, one grain per view, names instead of ids)
-- and the Firefly III / YNAB summary shape for money (cash, card debt, budget planned vs. spent, bills due).
-- Rules for every ai_ view: codes and names, never bare ids; money stays integer cents (*_cents); "planned" vs.
-- "actual" kept apart; dates are America/New_York; security_invoker, so table RLS still applies (owner only); no
-- secrets (no Plaid ids/tokens) and no phone/email/address. Start at ai_catalog, which lists them all.

create or replace view public.ai_open_tasks with (security_invoker = on) as
with d as (select (now() at time zone 'America/New_York')::date as today)
select t.code, t.title, t.priority, t.due_date,
       t.due_date - d.today as days_until_due,
       coalesce(t.due_date < d.today, false) as is_overdue,
       t.hard_deadline, t.scheduled_start, t.someday, t.effort_minutes, t.category,
       p.code as project_code, p.title as project, ar.name as area,
       s.code as asset_code, s.item as asset,
       (select count(*) from todo_dependencies x join todos b on b.id = x.blocker_todo_id
         where x.blocked_todo_id = t.id and b.status not in ('done', 'cancelled')) as open_blockers,
       t.notes, t.created_at
from todos t cross join d
left join projects p on p.id = t.project_id
left join areas ar on ar.id = coalesce(t.area_id, p.area_id)
left join assets s on s.id = t.asset_id
where t.status = 'open'
order by is_overdue desc, t.due_date nulls last,
         case t.priority when 'high' then 0 when 'medium' then 1 when 'low' then 2 else 3 end;
comment on view public.ai_open_tasks is 'Every open task with its project, area and asset by name; overdue first, then by due date and priority.';

create or replace view public.ai_projects with (security_invoker = on) as
with d as (select (now() at time zone 'America/New_York')::date as today)
select p.code, p.title, p.status, p.kind, ar.name as area, pp.code as parent_code, pp.title as parent,
       p.target_date,
       count(t.id) filter (where t.status = 'open') as open_tasks,
       count(t.id) filter (where t.status = 'done') as done_tasks,
       count(t.id) filter (where t.status = 'open' and t.due_date < d.today) as overdue_tasks,
       min(t.due_date) filter (where t.status = 'open') as next_due_date,
       p.notes
from projects p cross join d
left join projects pp on pp.id = p.parent_id
left join areas ar on ar.id = p.area_id
left join todos t on t.project_id = p.id
group by p.id, pp.id, ar.id, d.today
order by p.status, p.code;
comment on view public.ai_projects is 'Projects with area, parent and task counts (open / done / overdue) and the next open due date.';

create or replace view public.ai_accounts with (security_invoker = on) as
select a.code, a.name, a.account_type, a.subtype, a.institution, a.mask, a.status,
       a.current_balance_cents, a.available_balance_cents, a.credit_limit_cents,
       case when a.credit_limit_cents > 0 then round(100.0 * coalesce(a.current_balance_cents, 0) / a.credit_limit_cents, 1) end as utilization_pct,
       a.statement_date, a.payment_due_date, a.balance_updated_at
from accounts a
order by a.account_type, a.name;
comment on view public.ai_accounts is 'Bank and card accounts with balances (cents; for credit cards current_balance_cents is the amount owed). No Plaid ids.';

create or replace view public.ai_transactions with (security_invoker = on) as
select t.code, t.transaction_date, a.name as account, t.merchant, t.description,
       case when t.amount_cents < 0 then 'spent' else 'received' end as direction,
       t.amount_cents, abs(t.amount_cents) as abs_cents,
       c.name as category, c.category_type, t.pending, t.exclude_from_budget,
       t.location_city, t.location_region, t.notes
from transactions t
left join accounts a on a.id = t.account_id
left join transaction_categories c on c.id = t.category_id
where t.removed_at is null
order by t.transaction_date desc, t.id desc;
comment on view public.ai_transactions is 'Actual bank transactions (not removed), newest first. amount_cents < 0 = money out. exclude_from_budget marks transfers / card payments.';

create or replace view public.ai_monthly_spending with (security_invoker = on) as
select date_trunc('month', t.transaction_date)::date as month,
       coalesce(c.name, 'Uncategorized') as category, c.category_type,
       sum(-t.amount_cents) filter (where t.amount_cents < 0) as spent_cents,
       sum(t.amount_cents) filter (where t.amount_cents > 0) as received_cents,
       count(*) as transactions
from transactions t
left join transaction_categories c on c.id = t.category_id
where t.removed_at is null and not t.exclude_from_budget
group by 1, 2, 3
order by 1 desc, spent_cents desc nulls last;
comment on view public.ai_monthly_spending is 'Actual spending and income per month and category (budget-relevant transactions only: transfers and card payments excluded).';

create or replace view public.ai_bills with (security_invoker = on) as
select b.code, b.name, b.amount_cents as expected_cents, b.frequency, b.due_day, b.autopay,
       b.status, b.due_this_month, b.next_due_on, b.paid_on, b.paid_cents,
       c.name as category, a.name as pays_from
from v_bill_status b
join recurring_bills rb on rb.id = b.id
left join transaction_categories c on c.id = rb.category_id
left join accounts a on a.id = coalesce(rb.source_account_id, rb.account_id)
order by b.next_due_on nulls last;
comment on view public.ai_bills is 'Active recurring bills: expected amount (planned) vs. the matching bank charge this month (actual); status paid / due / overdue / watching / not_tracked.';

create or replace view public.ai_people with (security_invoker = on) as
with d as (select (now() at time zone 'America/New_York')::date as today),
p as (
  select pe.*, d.today,
         (pe.birthday + make_interval(years => (extract(year from d.today) - extract(year from pe.birthday))::int))::date as bday_this_year
  from people pe cross join d)
select p.code, p.name, p.relationship, p.category, p.organization, p.birthday,
       case when p.bday_this_year >= p.today then p.bday_this_year else (p.bday_this_year + interval '1 year')::date end as next_birthday,
       p.last_seen_on, p.today - p.last_seen_on as days_since_seen, p.keep_in_touch_days,
       coalesce(p.keep_in_touch_days is not null and (p.last_seen_on is null or p.today - p.last_seen_on > p.keep_in_touch_days), false) as touch_overdue,
       p.how_met, p.gift_ideas, p.notes
from p
order by p.name;
comment on view public.ai_people is 'People with next birthday and keep-in-touch status. Contact details (phone, email, address) left out on purpose.';

create or replace view public.ai_money_summary with (security_invoker = on) as
with d as (select (now() at time zone 'America/New_York')::date as today)
select d.today as as_of,
       (select coalesce(sum(current_balance_cents), 0) from accounts where account_type in ('checking', 'savings') and status = 'active') as cash_cents,
       (select coalesce(sum(current_balance_cents), 0) from accounts where account_type = 'credit card' and status = 'active') as card_owed_cents,
       w.period_code as budget_week, w.planned_cents as week_planned_cents, w.spent_cents as week_spent_cents, w.remaining_cents as week_remaining_cents,
       (select coalesce(sum(-amount_cents), 0) from transactions where removed_at is null and not exclude_from_budget and amount_cents < 0
          and transaction_date >= date_trunc('month', d.today)) as month_spent_cents,
       (select coalesce(sum(amount_cents), 0) from transactions where removed_at is null and not exclude_from_budget and amount_cents > 0
          and transaction_date >= date_trunc('month', d.today)) as month_received_cents,
       (select count(*) from v_bill_status where status in ('due', 'overdue') and next_due_on <= d.today + 14) as bills_due_14d,
       (select coalesce(sum(amount_cents), 0) from v_bill_status where status in ('due', 'overdue') and next_due_on <= d.today + 14) as bills_due_14d_cents,
       (select count(*) from v_bill_status where status = 'overdue') as bills_overdue,
       (select max(last_synced_at) from plaid_items) as last_bank_sync
from d
left join v_weekly_summary w on d.today between w.week_start and w.week_end;
comment on view public.ai_money_summary is 'One row: cash, card debt, this budget week planned vs. spent, month-to-date actual spending/income, bills due in 14 days, last bank sync.';

create or replace view public.ai_upcoming with (security_invoker = on) as
with d as (select (now() at time zone 'America/New_York')::date as today)
select * from (
  select (e.starts_at at time zone 'America/New_York')::date as on_date, 'event' as kind, e.code, e.title,
         concat_ws(' · ', case when e.all_day then 'all day' else to_char(e.starts_at at time zone 'America/New_York', 'HH24:MI') end, e.location) as detail
  from calendar_events e cross join d
  where coalesce(e.status, '') <> 'cancelled'
    and (e.starts_at at time zone 'America/New_York')::date between d.today and d.today + 14
  union all
  select t.due_date, case when t.due_date < d.today then 'task overdue' else 'task due' end, t.code, t.title,
         concat_ws(' · ', t.priority, p.title)
  from todos t cross join d left join projects p on p.id = t.project_id
  where t.status = 'open' and t.due_date <= d.today + 14
  union all
  select b.next_due_on, 'bill', b.code, b.name, concat_ws(' · ', b.status, to_char(b.amount_cents / 100.0, 'FM$999,990.00'))
  from v_bill_status b cross join d
  where b.status in ('due', 'overdue') and b.next_due_on <= d.today + 14
  union all
  select x.next_birthday, 'birthday', x.code, x.name, x.relationship
  from ai_people x cross join d
  where x.next_birthday between d.today and d.today + 14
) u
order by on_date, kind;
comment on view public.ai_upcoming is 'Agenda for the next 14 days in one list: calendar events, tasks due (plus overdue tasks), bills due, birthdays.';

create or replace view public.ai_catalog with (security_invoker = on) as
select c.relname as view_name, obj_description(c.oid, 'pg_class') as what_it_answers
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'v' and c.relname like 'ai\_%'
order by c.relname;
comment on view public.ai_catalog is 'Start here: the list of AI-friendly read views and what each answers.';

-- owner reads them through RLS; anon gets nothing
revoke all on public.ai_open_tasks, public.ai_projects, public.ai_accounts, public.ai_transactions, public.ai_monthly_spending,
  public.ai_bills, public.ai_people, public.ai_money_summary, public.ai_upcoming, public.ai_catalog from anon;
grant select on public.ai_open_tasks, public.ai_projects, public.ai_accounts, public.ai_transactions, public.ai_monthly_spending,
  public.ai_bills, public.ai_people, public.ai_money_summary, public.ai_upcoming, public.ai_catalog to authenticated, service_role;
