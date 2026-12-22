// Overview dashboards (charts and key numbers) for the data-heavy modules, Plan's Today page,
// and the visuals that sit above a table (Sleep: last 14 nights).
// Everything is read with the user's own session (RLS), aggregated here in the browser.
import { h, clear, money, date, localToday } from '../util.js';
import { select, countRows } from '../api.js';
import { bars, line, hbars, pairs, kpis, lastDays, dayTick } from './charts.js';

export const hm = min => (min == null || min === '' ? '' : `${Math.floor(Number(min) / 60)}h ${String(Math.round(Number(min) % 60)).padStart(2, '0')}m`);
export const miles = m => (m == null || m === '' ? '' : (Number(m) / 1609.344).toFixed(Number(m) < 16093 ? 2 : 1));
const avg = a => { const v = a.filter(x => x != null && !isNaN(x)).map(Number); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
const n0 = v => (v == null ? '–' : Math.round(v).toLocaleString());
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const cents0 = v => (v == null ? '–' : (Number(v) < 0 ? '−' : '') + usd0.format(Math.abs(Number(v)) / 100));

function shell(title, sub) {
  const body = h('div.dash-body', h('p.muted', 'Loading…'));
  return { root: h('div.page.page-dash', h('h2.page-title', title), sub ? h('p.muted.dash-sub', sub) : null, body), body };
}
const card = (title, ...kids) => h('section.dash-card', title ? h('h3', title) : null, ...kids);
function fail(body, e) { clear(body, h('p.error', 'Could not load this overview.'), h('p.muted', e.message)); }
function emptyNote(body, what) {
  body.append(h('p.empty-note', `No ${what} yet.`));
}
function recentList(rows, label, href, sub) {
  return rows.length ? h('ul.mini-list', rows.map(r => h('li', h('a', { href: href(r) }, h('span.mini-title', label(r)), h('span.mini-sub', sub(r))))))
    : h('p.muted', 'Nothing yet.');
}

export function renderDashboard(name, nav) {
  const fn = { money: moneyDash, health: healthDash, kitchen: kitchenDash, assets: assetsDash }[name];
  return fn ? fn(nav) : h('p.muted', 'No dashboard.');
}

// ───────────── Money ─────────────
// Three charts (Samuel, Dec 18): cash flow by month, spending by category, net worth over time.
const DEBT_TYPES = ['credit card', 'credit', 'loan'];   // accounts.account_type; everything else is something he has
// Net worth counts what's in asset accounts minus what's owed; owed balances count as debt whatever their sign.
const worth = (type, cents) => (DEBT_TYPES.includes(type) ? -Math.abs(cents || 0) : (cents || 0));
const monthKey = d => d.toLocaleDateString('en-CA').slice(0, 7);
function lastMonths(n) {
  const out = [], d = new Date(); d.setDate(1);
  for (let i = n - 1; i >= 0; i--) { const m = new Date(d); m.setMonth(d.getMonth() - i); out.push(monthKey(m)); }
  return out;
}
const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).toLocaleDateString('en-CA'); };
const monthTick = (ym, opts = { month: 'short' }) => new Date(ym + '-15T12:00:00').toLocaleDateString('en-US', opts);

function moneyDash() {
  const { root, body } = shell('Money');
  const months = lastMonths(12);
  const since = months[0] + '-01';
  Promise.all([
    select('accounts', { select: 'id,name,type:account_type,balance_cents:current_balance_cents,status', status: 'neq.closed' }),
    select('transactions', { select: 'id,posted_on:transaction_date,amount_cents,merchant,description,exclude_from_budget,category:transaction_categories(name,kind:category_type)',
      removed_at: 'is.null', transaction_date: `gte.${since}`, order: 'transaction_date.desc,id.desc', limit: 10000 }),
    select('balance_snapshots', { select: 'account_id,captured_on,balance_cents', captured_on: `gte.${daysAgo(400)}`, order: 'captured_on.asc', limit: 20000 }),
    select('v_bill_status', { select: 'id,name,amount_cents,next_due_on,status,autopay', next_due_on: `lte.${daysAgo(-30)}`, order: 'next_due_on.asc' }).catch(() => ({ data: [] })),
    select('subscriptions', { select: 'id,name,amount_cents,next_charge_on,status', status: 'eq.active', next_charge_on: `lte.${daysAgo(-30)}`, order: 'next_charge_on.asc' }).catch(() => ({ data: [] }))
  ]).then(([{ data: accts }, { data: tx }, { data: snaps }, { data: bills }, { data: subs }]) => {
    const month = localToday().slice(0, 7);
    const cash = accts.filter(a => ['checking', 'savings', 'cash'].includes(a.type)).reduce((s, a) => s + (a.balance_cents || 0), 0);
    const owed = accts.filter(a => DEBT_TYPES.includes(a.type)).reduce((s, a) => s + Math.abs(a.balance_cents || 0), 0);
    const netNow = accts.reduce((s, a) => s + worth(a.type, a.balance_cents), 0);
    // Transfers between his own accounts are neither in nor out.
    const counted = tx.filter(t => !t.exclude_from_budget && t.category?.kind !== 'transfer');
    // Upcoming bills & subscriptions, next 30 days (Recurring tab retired, Dec 19): bills not yet paid, then active subscriptions.
    const upcoming = [
      ...bills.filter(b => b.status !== 'paid').map(b => ({ kind: 'Bill', name: b.name, on: b.next_due_on, cents: b.amount_cents, href: `#/money/overview/bill:${b.id}`, auto: b.autopay })),
      ...subs.map(x => ({ kind: 'Subscription', name: x.name, on: x.next_charge_on, cents: x.amount_cents, href: `#/money/overview/subscription:${x.id}` }))
    ].filter(u => u.on).sort((a, b) => a.on.localeCompare(b.on));
    const upTotal = upcoming.reduce((s, u) => s + Math.abs(u.cents || 0), 0);
    const thisMonth = counted.filter(t => t.posted_on?.startsWith(month));

    // 1. Cash flow: money in vs money out, month by month.
    const flow = new Map(months.map(m => [m, { a: 0, b: 0 }]));
    for (const t of counted) { const f = flow.get(t.posted_on?.slice(0, 7)); if (!f) continue; if (t.amount_cents > 0) f.a += t.amount_cents; else f.b -= t.amount_cents; }
    const cur = flow.get(month);

    // 2. Spending by category this month.
    const byCat = new Map();
    for (const t of thisMonth) if (t.amount_cents < 0) { const k = t.category?.name || 'Uncategorized'; byCat.set(k, (byCat.get(k) || 0) - t.amount_cents); }

    // 3. Net worth at each month end: every open account's latest balance on or before that day.
    const typeOf = new Map(accts.map(a => [a.id, a.type]));
    const byAcct = new Map();
    for (const sn of snaps) if (typeOf.has(sn.account_id)) (byAcct.get(sn.account_id) || byAcct.set(sn.account_id, []).get(sn.account_id)).push(sn);
    const net = months.map(m => {
      const end = m === month ? localToday() : monthEnd(m);
      let total = 0, any = false;
      for (const [id, list] of byAcct) {
        let last = null;
        for (const sn of list) { if (sn.captured_on <= end) last = sn; else break; }
        if (last) { any = true; total += worth(typeOf.get(id), last.balance_cents); }
      }
      if (m === month && !any && accts.length) return netNow;   // no history yet: today's balances
      return any ? total : null;
    });

    clear(body,
      kpis([{ label: 'Net worth', value: cents0(netNow), sub: 'all accounts − owed', tone: netNow >= 0 ? 'pos' : null },
        { label: 'Cash', value: cents0(cash), sub: 'checking + savings' }, { label: 'Owed', value: cents0(owed), sub: 'cards + loans' },
        { label: 'Net this month', value: cents0((cur?.a || 0) - (cur?.b || 0)), sub: `in ${cents0(cur?.a || 0)} · out ${cents0(cur?.b || 0)}` }]),
      h('div.dash-grid',
        card(null, pairs('Cash flow, last 12 months', months.map((m, i) => ({ label: monthTick(m, { month: 'long', year: 'numeric' }), a: flow.get(m).a, b: flow.get(m).b,
          tick: i % 2 === (months.length - 1) % 2 ? monthTick(m) : '' })),
          [{ name: 'Money in', color: 'var(--pos)' }, { name: 'Money out', color: 'var(--chart-2)' }], { fmt: cents0 })),
        card(null, hbars('Spending by category this month', [...byCat].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value), { fmt: cents0 })),
        card(null, line('Net worth, month end', months.map((m, i) => ({ label: monthTick(m, { month: 'long', year: 'numeric' }), value: net[i],
          tick: i % 2 === (months.length - 1) % 2 ? monthTick(m) : '' })), { fmt: cents0, color: 'var(--chart-1)' })),
        card(`Upcoming bills & subscriptions · ${cents0(upTotal)}`, upcoming.length
          ? h('ul.mini-list', upcoming.slice(0, 10).map(u => h('li', h('a', { href: u.href }, h('span.mini-title', u.name),
              h('span.mini-sub', `${date(u.on, { month: 'short', day: 'numeric' })} · ${money(-Math.abs(u.cents || 0))} · ${u.kind}${u.auto ? ' · autopay' : ''}`)))))
          : h('p.muted', 'Nothing due in the next 30 days.')),
        card('Latest transactions', recentList(tx.slice(0, 6), t => t.merchant || t.description || 'Transaction',
          t => `#/money/transactions/transaction:${t.id}`, t => `${date(t.posted_on, { month: 'short', day: 'numeric' })} · ${money(t.amount_cents)}`))));
    if (!accts.length && !tx.length) emptyNote(body, 'accounts or transactions');
  }).catch(e => fail(body, e));
  return root;
}

// ───────────── Health ─────────────
function healthDash() {
  const { root, body } = shell('Health');
  Promise.all([
    select('daily_activity', { select: 'on_date:activity_date,steps,resting_hr_bpm,hrv_ms', activity_date: `gte.${daysAgo(29)}`, order: 'activity_date.asc' }),
    select('sleep_nights', { select: 'night_of:sleep_date,asleep_min', sleep_date: `gte.${daysAgo(13)}`, order: 'sleep_date.asc' }),
    select('workouts', { select: 'id,activity_type,started_at:start_time,duration_s:duration_seconds', start_time: `gte.${daysAgo(29)}`, order: 'start_time.desc' })
  ]).then(([{ data: daily }, { data: sleep }, { data: wk }]) => {
    const d30 = lastDays(30), byDay = new Map(daily.map(d => [d.on_date, d]));
    const last7 = d30.slice(-7).map(d => byDay.get(d));
    const n14 = lastDays(14), byNight = new Map(sleep.map(s => [s.night_of, s.asleep_min]));
    const lastHr = [...daily].reverse().find(d => d.resting_hr_bpm != null)?.resting_hr_bpm;
    clear(body,
      kpis([{ label: 'Steps, 7-day average', value: n0(avg(last7.map(d => d?.steps))) },
        { label: 'Sleep, 7-night average', value: hm(avg(n14.slice(-7).map(n => byNight.get(n)))) || '–' },
        { label: 'Resting heart rate', value: lastHr ? `${Math.round(lastHr)} bpm` : '–' },
        { label: 'Workouts, 30 days', value: String(wk.length), sub: wk.length ? hm(wk.reduce((s, w) => s + (w.duration_s || 0), 0) / 60) : null }]),
      h('div.dash-grid',
        card(null, bars('Steps, last 30 days', d30.map((d, i) => ({ label: date(d), value: byDay.get(d)?.steps ?? 0, tick: dayTick(d, 7, i, 30) })), { fmt: n0 })),
        card(null, sleepBars(n14, byNight)),
        card(null, line('Resting heart rate, last 30 days', d30.map((d, i) => ({ label: date(d), value: byDay.get(d)?.resting_hr_bpm ?? null, tick: dayTick(d, 7, i, 30) })), { fmt: v => `${Math.round(v)}` })),
        card(null, line('HRV (ms), last 30 days', d30.map((d, i) => ({ label: date(d), value: byDay.get(d)?.hrv_ms ?? null, tick: dayTick(d, 7, i, 30) })), { fmt: v => `${Math.round(v)}`, color: 'var(--chart-3)' })),
        card('Latest workouts', recentList(wk.slice(0, 6), w => (w.activity_type || 'Workout').replace(/_/g, ' '),
          w => `#/body/workouts/workout:${w.id}`, w => `${date(w.started_at, { month: 'short', day: 'numeric' })} · ${hm((w.duration_s || 0) / 60)}`))));
    if (!daily.length && !sleep.length && !wk.length) emptyNote(body, 'health data');
  }).catch(e => fail(body, e));
  return root;
}
const sleepBars = (nights, byNight) => bars('Sleep, last 14 nights (hours asleep)', nights.map((d, i) => ({
  label: `Night of ${date(d)}`, value: (byNight.get(d) || 0) / 60, tick: dayTick(d, 2, i, nights.length) })),
  { fmt: v => hm(v * 60), goal: 8, color: 'var(--chart-3)' });

// ───────────── Kitchen ─────────────
function kitchenDash() {
  const { root, body } = shell('Kitchen');
  Promise.all([
    select('pantry_items', { select: 'status,storage:location' }),
    select('meal_log', { select: 'kind,eaten_on', eaten_on: `gte.${daysAgo(29)}` }),
    countRows('recipes'),
    countRows('grocery_list_items', { checked: 'is.false' })
  ]).then(([{ data: pantry }, { data: meals }, recipes, shop]) => {
    const tally = (rows, key) => [...rows.reduce((m, r) => m.set(r[key] || 'other', (m.get(r[key] || 'other') || 0) + 1), new Map())]
      .map(([label, value]) => ({ label: label.replace(/_/g, ' '), value })).sort((a, b) => b.value - a.value);
    clear(body,
      kpis([{ label: 'Recipes', value: n0(recipes) }, { label: 'Pantry items', value: n0(pantry.length) },
        { label: 'Low or out', value: n0(pantry.filter(p => !['have', 'in_stock'].includes(p.status)).length), tone: 'warn' }, { label: 'To buy', value: n0(shop) }]),
      h('div.dash-grid',
        card(null, hbars('Meals, last 30 days, by kind', tally(meals, 'kind'))),
        card(null, hbars('Pantry by where it is kept', tally(pantry, 'storage'))),
        card(null, hbars('Pantry by status', tally(pantry, 'status')))));
    if (!pantry.length && !meals.length && !recipes) emptyNote(body, 'kitchen data');
  }).catch(e => fail(body, e));
  return root;
}

// ───────────── Assets ─────────────
function assetsDash(nav) {
  const { root, body } = shell('Assets', 'Portfolio › Asset class › Asset group › Asset type › Asset');
  Promise.all([
    select('v_asset_inventory', { select: 'id,asset_class,asset_type,estimated_value', status: 'eq.owned', limit: 5000 })
      .then(r => ({ data: r.data.map(a => ({ ...a, asset_group: a.asset_class, estimated_value_cents: Math.round(Number(a.estimated_value || 0) * 100) })) })),
    countRows('asset_portfolios')
  ]).then(([{ data: assets }, portfolios]) => {
    const by = (key, val) => [...assets.reduce((m, a) => m.set(a[key] || 'Unclassified', (m.get(a[key] || 'Unclassified') || 0) + val(a)), new Map())]
      .map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    const value = assets.reduce((s, a) => s + (a.estimated_value_cents || 0), 0);
    clear(body,
      kpis([{ label: 'Assets', value: n0(assets.length) }, { label: 'Estimated value', value: cents0(value) },
        { label: 'Asset classes', value: n0(new Set(assets.map(a => a.asset_group)).size) }, { label: 'Portfolios', value: n0(portfolios) }]),
      h('div.dash-grid',
        card(null, hbars('Assets per class', by('asset_group', () => 1), { onPick: () => nav('#/assets/all') })),
        card(null, hbars('Value per class', by('asset_group', a => a.estimated_value_cents || 0), { fmt: cents0 })),
        card(null, hbars('Largest asset groups', by('asset_type', () => 1), { max: 10 }))));
    if (!assets.length) emptyNote(body, 'assets');
  }).catch(e => fail(body, e));
  return root;
}

// ───────────── Plan › Today ─────────────
export function renderToday() {
  const today = localToday();
  const weekStart = (() => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toLocaleDateString('en-CA'); })();
  const { root, body } = shell('Today', date(today, { weekday: 'long', month: 'long', day: 'numeric' }));
  const cols = 'id,code,title,priority,due_on:due_date,scheduled_start,project:projects!todos_project_id_fkey(title)';
  Promise.all([
    select('todos', { select: cols, status: 'eq.open', due_date: `lte.${daysAgo(-7)}`, order: 'due_date.asc,id.asc', limit: 300 }),
    select('todos', { select: cols, status: 'eq.open', scheduled_start: `gte.${today}T00:00:00`, order: 'scheduled_start.asc', limit: 100 }),
    countRows('todos', { status: 'eq.open' }),
    countRows('todos', { status: 'eq.done', completed_at: `gte.${weekStart}T00:00:00` })
  ]).then(([{ data: due }, { data: sched }, open, doneWeek]) => {
    const overdue = due.filter(t => t.due_on < today), dueToday = due.filter(t => t.due_on === today), soon = due.filter(t => t.due_on > today);
    const schedToday = sched.filter(t => t.scheduled_start?.slice(0, 10) === today && t.due_on !== today);
    const table = (rows, when) => rows.length ? h('div.table-wrap', h('table.data.dense', h('tbody', rows.map(t => {
      const tr = h('tr.clickable', { tabindex: '0' }, h('td.nowrap.muted', t.code), h('td', t.title), h('td.muted', t.project?.title || ''),
        h('td.nowrap', when(t)), h('td.num', t.priority ?? ''));
      const go = () => { location.hash = `#/plan/today/task:${t.id}`; };
      tr.addEventListener('click', go); tr.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
      return tr;
    })))) : h('p.muted', 'None.');
    const sec = (title, rows, when) => h('section.dash-sec', h('h3', `${title} · ${rows.length}`), table(rows, when));
    clear(body,
      kpis([{ label: 'Open tasks', value: n0(open) }, { label: 'Overdue', value: n0(overdue.length), tone: overdue.length ? 'warn' : null },
        { label: 'Due today', value: n0(dueToday.length) }, { label: 'Done this week', value: n0(doneWeek), tone: 'pos' }]),
      sec('Overdue', overdue, t => date(t.due_on, { month: 'short', day: 'numeric' })),
      sec('Due today', dueToday, () => 'Today'),
      sec('Scheduled today', schedToday, t => new Date(t.scheduled_start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })),
      sec('Next 7 days', soon, t => date(t.due_on, { weekday: 'short', month: 'short', day: 'numeric' })));
  }).catch(e => fail(body, e));
  return root;
}

// ───────────── Visuals above a table ─────────────
export function renderAbove(name) {
  const box = h('div.above', h('p.muted', 'Loading…'));
  if (name === 'sleep') {
    select('sleep_nights', { select: 'night_of:sleep_date,asleep_min,deep_min,rem_min', sleep_date: `gte.${daysAgo(13)}`, order: 'sleep_date.asc' })
      .then(({ data }) => {
        const nights = lastDays(14), by = new Map(data.map(s => [s.night_of, s.asleep_min]));
        clear(box, h('div.above-grid', sleepBars(nights, by),
          kpis([{ label: 'Average asleep', value: hm(avg(data.map(s => s.asleep_min))) || '–' },
            { label: 'Average deep', value: hm(avg(data.map(s => s.deep_min))) || '–' },
            { label: 'Average REM', value: hm(avg(data.map(s => s.rem_min))) || '–' }])));
      }).catch(() => box.remove());
  }
  return box;
}
