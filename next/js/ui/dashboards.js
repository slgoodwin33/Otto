// Overview dashboards (charts and key numbers) for the data-heavy modules (Money's is in money.js, Body's in body.js) and Plan's Today page.
// Everything is read with the user's own session (RLS), aggregated here in the browser.
import { h, clear, money, date, localToday } from '../util.js';
import { select, countRows } from '../api.js';
import { hbars, kpis } from './charts.js';

export const hm = min => (min == null || min === '' ? '' : `${Math.floor(Number(min) / 60)}h ${String(Math.round(Number(min) % 60)).padStart(2, '0')}m`);
export const miles = m => (m == null || m === '' ? '' : (Number(m) / 1609.344).toFixed(Number(m) < 16093 ? 2 : 1));
export const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
const n0 = v => (v == null ? '–' : Math.round(v).toLocaleString());
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const cents0 = v => (v == null ? '–' : (Number(v) < 0 ? '−' : '') + usd0.format(Math.abs(Number(v)) / 100));

export function shell(title, sub) {
  const body = h('div.dash-body', h('p.muted', 'Loading…'));
  return { root: h('div.page.page-dash', h('h2.page-title', title), sub ? h('p.muted.dash-sub', sub) : null, body), body };
}
export const card = (title, ...kids) => h('section.dash-card', title ? h('h3', title) : null, ...kids);
export function fail(body, e) { clear(body, h('p.error', 'Could not load this overview.'), h('p.muted', e.message)); }
export function emptyNote(body, what) {
  body.append(h('p.empty-note', `No ${what} yet.`));
}

export function renderDashboard(name, nav) {
  const fn = { kitchen: kitchenDash, assets: assetsDash }[name];
  return fn ? fn(nav) : h('p.muted', 'No dashboard.');
}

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
  const { root, body } = shell('Assets', 'Portfolio › Feature class › Asset group › Asset type › Asset');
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
        { label: 'Feature classes', value: n0(new Set(assets.map(a => a.asset_group)).size) }, { label: 'Portfolios', value: n0(portfolios) }]),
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

