// The Money module's own screens: the Overview, the Accounts page and an account's details in the record panel.
// Read with the user's own session (RLS) and added up here in the browser.
//   planned ≠ actual: the budget card shows spent (real transactions) against planned (budget_allocations), never mixed.
import { h, clear, money, date, icon, localToday } from '../util.js';
import { select } from '../api.js';
import { line, hbars, pairs, pace, kpis } from './charts.js';
import { shell, card, fail, emptyNote, cents0, daysAgo } from './dashboards.js';
import { amount } from './amount.js';
import { bankCard, onSynced, ago } from './banks.js';

const DEBT_TYPES = ['credit card', 'credit', 'loan'];   // accounts.account_type; everything else is something he has
const isDebt = a => DEBT_TYPES.includes(a.account_type);
// Net worth counts what's in asset accounts minus what's owed; owed balances count as debt whatever their sign.
const worth = (a, cents) => (isDebt(a) ? -Math.abs(cents || 0) : (cents || 0));
const sum = (rows, f) => rows.reduce((s, r) => s + (f(r) || 0), 0);
const shortDay = d => date(d, { month: 'short', day: 'numeric' });
const name = t => t.merchant || t.description || 'Transaction';

// ── months ('YYYY-MM') ──
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1 + n, 15).toLocaleDateString('en-CA').slice(0, 7); };
const monthDays = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const monthEnd = ym => `${ym}-${monthDays(ym)}`;
const monthName = (ym, opts = { month: 'long', year: 'numeric' }) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-US', opts);
const lastMonths = n => Array.from({ length: n }, (_, i) => addMonths(localToday().slice(0, 7), i - n + 1));

// Every matching row: the API returns at most 1,000 at a time (there are 850+ transactions already).
async function selectAll(table, query) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data } = await select(table, { ...query, limit: 1000, offset });
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

// Open Transactions already filtered (a category, a month, an account). The table picks this up once.
let preset = null;
export function openTransactions(nav, filters) { preset = filters; nav('#/money/transactions'); }
export function takePreset() { const p = preset; preset = null; return p; }

// Transactions as compact rows: who · when · how much.
function txList(rows, base = '#/money/overview') {
  return rows.length ? h('ul.mini-list', rows.map(t => h('li', h('a', { href: `${base}/transaction:${t.id}` },
    h('span.mini-title', name(t)), h('span.mini-sub.mini-end', `${shortDay(t.transaction_date)}${t.pending ? ' · pending' : ''}`), amount(t.amount_cents)))))
    : h('p.muted', 'Nothing yet.');
}
// A labelled bar toward a target (budget, goal).
function progress({ label, value, pct, over, onPick }) {
  const inner = [h('span.hbar-label', label), h('span.hbar-val', { class: over ? 'hbar-val over' : 'hbar-val' }, value),
    h('span.hbar-track', { 'aria-hidden': 'true' }, h('span.hbar-fill', { style: { width: `${Math.max(0, Math.min(100, pct))}%`, background: over ? 'var(--danger)' : 'var(--chart-1)' } }))];
  return h('li', onPick ? h('button.hbar', { type: 'button', onClick: onPick }, inner) : h('div.hbar', inner));
}

// ───────────── Overview ─────────────
export function moneyDash(nav) {
  const { root, body } = shell('Money', ' ');
  const subline = root.querySelector('.dash-sub');
  const months = lastMonths(12), month = months.at(-1), today = localToday();
  let picked = month, seq = 0;
  const optional = p => p.catch(() => ({ data: [] }));

  async function load() {
    const mine = ++seq;
    try {
      const [{ data: accts }, tx, snaps, { data: bills }, { data: subs }, { data: budget }, { data: goals }, { data: banks }] = await Promise.all([
        select('accounts', { select: 'id,name,account_type,current_balance_cents,balance_updated_at,status', status: 'neq.closed', order: 'account_type.asc,name.asc' }),
        selectAll('transactions', { select: 'id,transaction_date,amount_cents,merchant,description,pending,exclude_from_budget,category_id,category:transaction_categories(name,kind:category_type)',
          removed_at: 'is.null', transaction_date: `gte.${months[0]}-01`, order: 'transaction_date.desc,id.desc' }),
        selectAll('balance_snapshots', { select: 'account_id,captured_on,balance_cents', captured_on: `gte.${daysAgo(400)}`, order: 'captured_on.asc,id.asc' }),
        optional(select('v_bill_status', { select: 'id,name,amount_cents,next_due_on,status,autopay', next_due_on: `lte.${daysAgo(-30)}`, order: 'next_due_on.asc' })),
        optional(select('subscriptions', { select: 'id,name,amount_cents,next_charge_on,status,recurring_bill_id', status: 'eq.active', next_charge_on: `lte.${daysAgo(-30)}`, order: 'next_charge_on.asc' })),
        optional(select('v_weekly_budget', { select: 'week_start,week_end,category,category_type,planned_cents,carried_in_cents,spent_cents', week_start: `lte.${today}`, week_end: `gte.${today}` })),
        optional(select('financial_goals', { select: 'id,name,target_amount_cents,saved_amount_cents,target_date,status', status: 'eq.active', order: 'target_date.asc.nullslast' })),
        optional(select('v_bank_connections', { select: 'institution_name,status,last_synced_at' }))
      ]);
      if (mine !== seq) return;
      draw({ accts, tx, snaps, bills, subs, budget, goals, banks });
    } catch (e) { if (mine === seq) fail(body, e); }
  }

  function draw({ accts, tx, snaps, bills, subs, budget, goals, banks }) {
    // Transfers and card payments between his own accounts are neither in nor out.
    const counted = tx.filter(t => !t.exclude_from_budget && t.category?.kind !== 'transfer');
    const charges = counted.filter(t => t.amount_cents < 0);
    const inMonth = (rows, ym) => rows.filter(t => t.transaction_date?.startsWith(ym));

    const cash = sum(accts.filter(a => ['checking', 'savings', 'cash'].includes(a.account_type)), a => a.current_balance_cents);
    const owed = sum(accts.filter(isDebt), a => Math.abs(a.current_balance_cents || 0));
    const netNow = sum(accts, a => worth(a, a.current_balance_cents));

    // Spending so far this month against the same days last month.
    const prev = months.at(-2), day = Number(today.slice(8));
    const byDay = ym => { const d = Array(31).fill(0); for (const t of inMonth(charges, ym)) d[Number(t.transaction_date.slice(8, 10)) - 1] -= t.amount_cents; let run = 0; return d.map(v => (run += v)); };
    const cur = byDay(month), last = byDay(prev), spent = cur[30], lastSame = last[Math.min(day, monthDays(prev)) - 1];
    const diff = spent - lastSame;

    // The week's budget: spent against planned (plus what rolled over).
    const lines = budget.filter(b => b.category_type === 'expense').map(b => ({ ...b, have: (b.planned_cents || 0) + (b.carried_in_cents || 0), spent: Number(b.spent_cents) || 0 }));
    const planned = sum(lines, b => b.planned_cents), weekSpent = sum(lines, b => b.spent), left = planned - weekSpent;
    const used = lines.filter(b => b.spent > 0).sort((a, b) => b.spent / (b.have || 1) - a.spent / (a.have || 1));
    const unused = lines.filter(b => b.spent <= 0 && b.have > 0);

    // Coming up: every bill's next due date, plus subscriptions that are not already a bill. A subscription date in the past is
    // an old guess, not something due.
    const upcoming = [
      ...bills.map(b => ({ kind: 'Bill', name: b.name, on: b.next_due_on, cents: b.amount_cents, href: `#/money/overview/bill:${b.id}`, auto: b.autopay, late: b.status === 'overdue' || b.next_due_on < today })),
      ...subs.filter(x => !x.recurring_bill_id && x.next_charge_on >= today).map(x => ({ kind: 'Subscription', name: x.name, on: x.next_charge_on, cents: x.amount_cents, href: `#/money/overview/subscription:${x.id}` }))
    ].filter(u => u.on).sort((a, b) => a.on.localeCompare(b.on));
    const upTotal = sum(upcoming, u => Math.abs(u.cents || 0)), late = upcoming.filter(u => u.late).length;

    // Charts start at the first month with anything in it.
    const flow = new Map(months.map(m => [m, { a: 0, b: 0 }]));
    for (const t of counted) { const f = flow.get(t.transaction_date?.slice(0, 7)); if (!f) continue; if (t.amount_cents > 0) f.a += t.amount_cents; else f.b -= t.amount_cents; }
    const from = Math.min(Math.max(0, months.findIndex(m => flow.get(m).a || flow.get(m).b)), 6);
    const shown = months.slice(from);
    const tick = (m, i, n) => (n <= 7 || i % 2 === (n - 1) % 2 ? monthName(m, { month: 'short' }) : '');

    // Net worth at each month end: every open account's latest balance on or before that day.
    const hist = new Map(accts.map(a => [a.id, []]));
    for (const s of snaps) hist.get(s.account_id)?.push(s);
    const net = shown.map(m => {
      if (m === month && accts.length) return netNow;
      let total = 0, any = false;
      for (const a of accts) { const s = hist.get(a.id).filter(x => x.captured_on <= monthEnd(m)).at(-1); if (s) { any = true; total += worth(a, s.balance_cents); } }
      return any ? total : null;
    });

    const synced = banks.map(b => b.last_synced_at).filter(Boolean).sort().at(-1), broken = banks.filter(b => b.status !== 'good');
    clear(subline, synced ? `Banks synced ${ago(synced)}` : 'All accounts',
      broken.length ? [' · ', h('a', { href: '#/money/accounts' }, `${broken.map(b => b.institution_name || 'A bank').join(', ')} needs attention`)] : null);

    clear(body,
      kpis([
        { label: 'Net worth', value: cents0(netNow), sub: 'all accounts − owed', tone: netNow >= 0 ? 'pos' : null },
        { label: 'Cash', value: cents0(cash), sub: 'checking + savings' },
        { label: 'Owed', value: cents0(owed), sub: 'cards + loans' },
        { label: 'Spent this month', value: cents0(spent), sub: lastSame ? `${cents0(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than by ${shortDay(`${prev}-${String(Math.min(day, monthDays(prev))).padStart(2, '0')}`)}` : `in ${cents0(flow.get(month).a)}` },
        { label: 'Left this week', value: lines.length ? cents0(left) : '–', sub: lines.length ? `of ${cents0(planned)} planned` : 'no budget this week', tone: left < 0 ? 'warn' : null },
        { label: 'Due in 30 days', value: cents0(upTotal), sub: late ? `${late} overdue` : `${upcoming.length} coming up`, tone: late ? 'warn' : null }]),
      h('div.dash-grid',
        card('Accounts', accts.length ? h('ul.mini-list', accts.map(a => h('li', h('a', { href: `#/money/accounts/account:${a.id}` },
          h('span.mini-title', a.name), h('span.mini-sub.mini-end', isDebt(a) ? 'owed' : ''),
          h('span.amt', money(isDebt(a) ? Math.abs(a.current_balance_cents || 0) : a.current_balance_cents)))))) : h('p.muted', 'No accounts yet.')),
        lines.length ? card(`Budget, ${shortDay(lines[0].week_start)} – ${shortDay(lines[0].week_end)}`,
          used.length ? h('ul.hbar-list', used.map(b => {
            const over = b.spent > b.have;
            return progress({ label: b.category, pct: b.have ? (b.spent / b.have) * 100 : 100, over,
              value: `${money(b.spent)} of ${cents0(b.have)}${over ? `, over by ${money(b.spent - b.have)}` : ''}` });
          })) : h('p.muted', 'Nothing spent yet this week.'),
          unused.length ? h('p.muted.small', `Not touched yet: ${unused.map(b => `${b.category} ${cents0(b.have)}`).join(', ')}`) : null) : null,
        card(`Upcoming bills & subscriptions · ${cents0(upTotal)}`, upcoming.length
          ? h('ul.mini-list', upcoming.slice(0, 10).map(u => h('li', h('a', { href: u.href }, h('span.mini-title', u.name),
              h('span.mini-sub.mini-end', { class: u.late ? 'mini-sub mini-end late' : 'mini-sub mini-end' }, `${u.late ? 'Overdue, ' : ''}${shortDay(u.on)}${u.auto ? ' · autopay' : ''}`),
              h('span.amt', money(Math.abs(u.cents || 0)))))))
          : h('p.muted', 'Nothing due in the next 30 days.')),
        card('Latest transactions', txList(tx.slice(0, 7)))),
      monthSection(charges, inMonth),
      h('section.dash-sec', h('h3', 'Trends'), h('div.dash-grid',
        card(null, pace('Spending so far', cur.slice(0, monthDays(month)).map((v, i) => (i < day ? v : null)), last.slice(0, monthDays(prev)),
          [monthName(month, { month: 'long' }), monthName(prev, { month: 'long' })], { fmt: cents0 })),
        card(null, pairs('Cash flow by month', shown.map((m, i) => ({ label: monthName(m), a: flow.get(m).a, b: flow.get(m).b, tick: tick(m, i, shown.length) })),
          [{ name: 'Money in', color: 'var(--pos)' }, { name: 'Money out', color: 'var(--chart-2)' }], { fmt: cents0 })),
        card(null, line('Net worth, month end', shown.map((m, i) => ({ label: monthName(m), value: net[i], tick: tick(m, i, shown.length) })), { fmt: cents0, color: 'var(--chart-1)' })),
        goals.length ? card('Savings goals', h('ul.hbar-list', goals.map(g => progress({ label: g.name,
          pct: g.target_amount_cents ? (g.saved_amount_cents / g.target_amount_cents) * 100 : 0,
          value: `${cents0(g.saved_amount_cents || 0)}${g.target_amount_cents ? ` of ${cents0(g.target_amount_cents)}` : ''}${g.target_date ? ` by ${date(g.target_date, { month: 'short', year: 'numeric' })}` : ''}` })))) : null)));
    if (!accts.length && !tx.length) emptyNote(body, 'accounts or transactions');
  }

  // Where one month's money went; ‹ › step through the months, a category opens its transactions.
  function monthSection(charges, inMonth) {
    const title = h('h3', { 'aria-live': 'polite' }), grid = h('div.dash-grid');
    const step = (n, label, ic) => h('button.icon-btn.sm', { type: 'button', 'aria-label': label, onClick: () => { picked = addMonths(picked, n); show(); } }, icon(ic, 16));
    const back = step(-1, 'Previous month', 'left'), next = step(1, 'Next month', 'right');
    const oldest = charges.at(-1)?.transaction_date.slice(0, 7) || month;
    const group = (rows, key) => { const m = new Map(); for (const t of rows) { const k = key(t), g = m.get(k) || m.set(k, { value: 0, n: 0, first: t }).get(k); g.value -= t.amount_cents; g.n++; } return [...m].map(([label, g]) => ({ label, ...g })).sort((a, b) => b.value - a.value); };
    const show = () => {
      const rows = inMonth(charges, picked), ym = picked;
      title.textContent = `${monthName(ym)} · ${cents0(sum(rows, t => -t.amount_cents))} spent`;
      back.disabled = ym <= oldest; next.disabled = ym >= month;
      clear(grid,
        card(null, hbars('By category', group(rows, t => t.category?.name || 'Uncategorized'), { fmt: cents0, max: 12,
          onPick: r => openTransactions(nav, { category_id: r.first.category_id ?? 'null', transaction_date: ym }) })),
        card(null, hbars('Top places', group(rows, name).map(g => ({ ...g, label: g.n > 1 ? `${g.label} × ${g.n}` : g.label })), { fmt: cents0, max: 8 })),
        card('Biggest charges', txList([...rows].sort((a, b) => a.amount_cents - b.amount_cents).slice(0, 7))));
    };
    show();
    return h('section.dash-sec', h('div.month-step', title, h('span.spacer'), back, next), grid);
  }

  load();
  onSynced(root, load);
  return root;
}

// ───────────── Accounts: pick one to open its details; its transactions fill the table ─────────────
// tablePage comes from pages.js (it owns the generic table).
export function accountsPage(mod, page, nav, tablePage) {
  const cards = h('div.acct-cards', { role: 'group', 'aria-label': 'Accounts' }, h('p.muted', 'Loading accounts…'));
  const heading = h('h3', 'All transactions');
  const all = h('button.btn.ghost.sm', { type: 'button', hidden: true, onClick: () => { pick(null); if (hashAccount()) nav('#/money/accounts'); } }, 'Show all accounts');
  const tx = tablePage(mod, { ...page.tx, key: page.key }, nav, { hide: ['account_id'] });
  const hashAccount = () => /^#\/money\/accounts\/account:(\d+)/.exec(location.hash)?.[1] || null;
  let picked = null, rows = [];
  const mark = () => {
    cards.querySelectorAll('.acct-card').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.id === picked)));
    const a = rows.find(x => String(x.id) === picked);
    heading.textContent = picked == null ? 'All transactions' : `Transactions · ${a?.name || 'this account'}`;
    all.hidden = picked == null;
  };
  function pick(id) {
    if (id === picked) return;
    picked = id; mark();
    tx.setFixed(id == null ? {} : { account_id: `eq.${id}` });
  }
  // The address decides (a card, a link from the Overview, search, Back). Closing the details keeps the table on that account.
  const follow = () => { const id = hashAccount(); if (id) pick(id); };
  const loadCards = async () => {
    try {
      ({ data: rows } = await select('accounts', { select: 'id,code,name,institution,account_type,mask,current_balance_cents,balance_updated_at,status', order: 'status.asc,account_type.asc,name.asc' }));
      if (!rows.length) { clear(cards, h('p.muted', 'No accounts yet.')); return; }
      clear(cards, rows.map(a => h('button.acct-card', { type: 'button', 'aria-pressed': 'false', dataset: { id: a.id }, class: a.status === 'closed' ? 'acct-card closed' : 'acct-card',
        onClick: () => nav(`#/${mod.key}/${page.key}/account:${a.id}`) },
        h('span.acct-name', a.name),
        h('span.acct-meta', [a.institution, a.account_type, a.mask ? `••${a.mask}` : null].filter(Boolean).join(' · ')),
        h('span.acct-bal', isDebt(a) ? [money(Math.abs(a.current_balance_cents || 0)), h('span.acct-owed', ' owed')] : money(a.current_balance_cents)),
        h('span.acct-meta', a.status === 'closed' ? 'Closed' : a.balance_updated_at ? `Updated ${shortDay(a.balance_updated_at)}` : ''))));
      mark();
    } catch (e) { clear(cards, h('p.error', 'Could not load accounts.'), h('p.muted', e.message)); }
  };
  loadCards();
  follow();
  window.addEventListener('hashchange', follow);
  const root = h('div.page.page-accounts', h('h2.page-title', 'Accounts'), h('p.muted.dash-sub', 'Pick an account to see its details and transactions.'),
    cards, bankCard(() => { loadCards(); tx.reload(); }), h('div.month-step', heading, h('span.spacer'), all), tx);
  root.addEventListener('page:leave', () => window.removeEventListener('hashchange', follow));
  onSynced(root, loadCards);
  return root;
}

// ───────────── an account in the record panel: what's in it, how it moved, its latest transactions ─────────────
export async function accountDetails(a, nav) {
  const [{ data: tx }, { data: snaps }] = await Promise.all([
    select('transactions', { select: 'id,transaction_date,merchant,description,amount_cents,pending', account_id: `eq.${a.id}`, removed_at: 'is.null', order: 'transaction_date.desc,id.desc', limit: 1000 }),
    select('balance_snapshots', { select: 'captured_on,balance_cents', account_id: `eq.${a.id}`, captured_on: `gte.${daysAgo(90)}`, order: 'captured_on.asc' })
  ]);
  const debt = isDebt(a), since = daysAgo(30), recent = tx.filter(t => t.transaction_date >= since);
  const out = recent.filter(t => t.amount_cents < 0), come = recent.filter(t => t.amount_cents > 0);
  const bal = Math.abs(a.current_balance_cents || 0);
  const every = Math.ceil(snaps.length / 4) || 1;
  return h('section.block.acct-details',
    kpis([
      { label: debt ? 'Owed' : 'Balance', value: money(debt ? bal : a.current_balance_cents), sub: a.balance_updated_at ? `updated ${ago(a.balance_updated_at)}` : null },
      a.available_balance_cents != null ? { label: 'Available', value: money(a.available_balance_cents) } : null,
      debt && a.credit_limit_cents ? { label: 'Limit used', value: `${Math.round((bal / a.credit_limit_cents) * 100)}%`, sub: `of ${cents0(a.credit_limit_cents)}` } : null,
      { label: 'Out, 30 days', value: cents0(-sum(out, t => t.amount_cents)), sub: `${out.length} charge${out.length === 1 ? '' : 's'}` },
      { label: debt ? 'Paid in, 30 days' : 'In, 30 days', value: cents0(sum(come, t => t.amount_cents)) }].filter(Boolean)),
    snaps.length > 1 ? line(debt ? 'Owed, last 90 days' : 'Balance, last 90 days', snaps.map((s, i) => ({ label: date(s.captured_on), value: debt ? Math.abs(s.balance_cents) : s.balance_cents,
      tick: i % every === 0 ? date(s.captured_on, { month: 'numeric', day: 'numeric' }) : '' })), { fmt: cents0, color: 'var(--chart-1)' }) : null,
    h('h3', 'Latest transactions'), txList(tx.slice(0, 10), '#/money/accounts'),
    tx.length > 10 ? h('div.row-actions', h('button.btn.ghost.sm', { type: 'button', onClick: () => openTransactions(nav, { account_id: String(a.id) }) }, 'All its transactions')) : null);
}
