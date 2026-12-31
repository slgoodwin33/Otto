// Home (Samuel, Dec 31, TD-00208: "Home (a new dashboard)"): one glance at the day, in the order he checks things (TD-00079):
// money first, then what's on today, then health and the car. Every card taps through to its module. Each card loads on its own,
// so a slow or missing table never blanks the others. Read with his own session (RLS); nothing is written here.
import { h, clear, money, date, localToday } from '../util.js';
import { select } from '../api.js';
import { TIME_ZONE } from '../config.js';
import { daysAgo, hm } from './dashboards.js';

const n0 = v => (v == null ? '–' : Math.round(Number(v)).toLocaleString());
const time = iso => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE });
const dayOf = iso => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(iso)) : null);
const optional = p => p.catch(() => ({ data: [] }));
// a day as words: Today, Yesterday, or the date
const when = d => (!d ? '' : d === localToday() ? 'Today' : d === daysAgo(1) ? 'Yesterday' : date(d));

// a card: a heading that links to the module, a few lines, then "Open …"
function homeCard(id, title, href, nav) {
  const body = h('div.home-body', h('p.muted.small', 'Loading…'));
  const el = h('section.dash-card.home-card', { dataset: { card: id }, 'aria-labelledby': `home-${id}` },
    h('h3', { id: `home-${id}` }, h('a.home-head', { href, onClick: e => { e.preventDefault(); nav(href); } }, title)), body);
  return { el, body };
}
const stat = (label, value, sub, tone) => h('div.home-stat', { class: tone ? `home-stat ${tone}` : 'home-stat' },
  h('span.home-stat-label', label), h('span.home-stat-value', value), sub ? h('span.home-stat-sub', sub) : null);
const failed = (body, what, e) => clear(body, h('p.muted.small', `Couldn't load ${what}${e?.message ? `: ${e.message}` : ''}.`));

// ───────────── Money: cash on hand, left to spend this week, the next bill ─────────────
async function moneyCard(body) {
  try {
    const today = localToday();
    const [{ data: accts }, { data: budget }, { data: bills }, { data: banks }] = await Promise.all([
      select('accounts', { select: 'id,name,account_type,current_balance_cents,status', status: 'neq.closed' }),
      optional(select('v_weekly_budget', { select: 'category_type,planned_cents,spent_cents', week_start: `lte.${today}`, week_end: `gte.${today}` })),
      optional(select('v_bill_status', { select: 'name,amount_cents,next_due_on,status', next_due_on: `gte.${daysAgo(7)}`, order: 'next_due_on.asc', limit: 3 })),
      optional(select('v_bank_connections', { select: 'last_synced_at' }))
    ]);
    const cash = (accts || []).filter(a => ['checking', 'savings', 'cash'].includes(a.account_type)).reduce((s, a) => s + (Number(a.current_balance_cents) || 0), 0);
    const lines = (budget || []).filter(b => b.category_type === 'expense');
    const left = lines.reduce((s, b) => s + (Number(b.planned_cents) || 0) - (Number(b.spent_cents) || 0), 0);
    const next = (bills || []).find(b => b.status !== 'paid');
    const synced = (banks || []).map(b => b.last_synced_at).filter(Boolean).sort().at(-1);
    clear(body,
      h('div.home-stats',
        stat('Cash', money(cash)),
        lines.length ? stat('Left this week', money(left), null, left < 0 ? 'warn' : 'pos') : null),
      next ? h('p.home-line', h('span.home-line-label', 'Next bill'), `${next.name} · ${money(Math.abs(next.amount_cents || 0))} · ${when(next.next_due_on)}`) : null,
      synced ? h('p.muted.small', `Banks synced ${new Date(synced).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE })}`) : null);
  } catch (e) { failed(body, 'money', e); }
}

// ───────────── Today: events and tasks (the calendar module has the full week) ─────────────
async function todayCard(body, nav) {
  try {
    const today = localToday(), tomorrow = daysAgo(-1);
    const [{ data: events }, { data: due }, { data: timed }] = await Promise.all([
      optional(select('calendar_events', { select: 'id,title,starts_at,ends_at,all_day,calendar_name', starts_at: `gte.${daysAgo(1)}T00:00:00`, and: `(starts_at.lt.${daysAgo(-2)}T00:00:00)`, order: 'starts_at.asc' })),
      select('todos', { select: 'id,code,title,due_date', status: 'eq.open', due_date: `lte.${today}`, order: 'due_date.asc', limit: 6 }),
      optional(select('todos', { select: 'id,code,title,scheduled_start', status: 'eq.open', scheduled_start: `gte.${today}T00:00:00`, and: `(scheduled_start.lt.${tomorrow}T12:00:00)`, order: 'scheduled_start.asc' }))
    ]);
    const todays = (events || []).filter(e => (e.all_day ? String(e.starts_at).slice(0, 10) : dayOf(e.starts_at)) === today);
    const blocks = (timed || []).filter(t => dayOf(t.scheduled_start) === today);
    const items = [
      ...todays.map(e => ({ at: e.all_day ? '' : e.starts_at, label: e.all_day ? 'All day' : time(e.starts_at), title: e.title, sub: e.calendar_name, href: '#/plan/calendar' })),
      ...blocks.map(t => ({ at: t.scheduled_start, label: time(t.scheduled_start), title: t.title, sub: 'Task', href: `#/plan/tasks/task:${t.id}` }))
    ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const late = (due || []).filter(t => t.due_date < today);
    clear(body,
      items.length ? h('ul.home-list', items.map(i => h('li', h('a.home-item', { href: i.href, onClick: e => { e.preventDefault(); nav(i.href); } },
        h('span.home-item-time', i.label), h('span.home-item-title', i.title), i.sub ? h('span.home-item-sub', i.sub) : null))))
        : h('p.muted.small', 'Nothing scheduled today.'),
      (due || []).length ? h('div.home-due', h('h4.home-sub', `Tasks due${late.length ? ` · ${late.length} late` : ''}`),
        h('ul.home-list', due.map(t => h('li', h('a.home-item', { href: `#/plan/tasks/task:${t.id}`, onClick: e => { e.preventDefault(); nav(`#/plan/tasks/task:${t.id}`); } },
          h('span.home-item-time', { class: t.due_date < today ? 'home-item-time late' : 'home-item-time' }, when(t.due_date)), h('span.home-item-title', t.title)))))) : null);
  } catch (e) { failed(body, 'today', e); }
}

// ───────────── Health: steps, resting heart rate, sleep, last workout ─────────────
async function healthCard(body) {
  try {
    const [{ data: days }, { data: nights }, { data: works }] = await Promise.all([
      optional(select('daily_activity', { select: 'activity_date,steps,resting_hr_bpm', activity_date: `gte.${daysAgo(14)}`, order: 'activity_date.desc', limit: 14 })),
      optional(select('sleep_nights', { select: 'sleep_date,asleep_min', order: 'sleep_date.desc', limit: 1 })),
      optional(select('workouts', { select: 'id,activity_type,start_time', order: 'start_time.desc', limit: 1 }))
    ]);
    const steps = (days || []).find(d => d.steps != null), hr = (days || []).find(d => d.resting_hr_bpm != null);
    const sleep = nights?.[0], work = works?.[0];
    const since = work ? Math.round((Date.parse(localToday()) - Date.parse(dayOf(work.start_time))) / 86400000) : null;
    clear(body, h('div.home-stats',
      stat('Steps', n0(steps?.steps), steps ? when(steps.activity_date) : 'No data'),
      stat('Resting HR', hr ? `${hr.resting_hr_bpm} bpm` : '–', hr ? when(hr.activity_date) : 'No data'),
      stat('Sleep', sleep ? hm(sleep.asleep_min) : '–', sleep ? when(sleep.sleep_date) : 'No data'),
      stat('Last workout', since == null ? '–' : since === 0 ? 'Today' : `${since} ${since === 1 ? 'day' : 'days'} ago`, work ? String(work.activity_type || '').replace(/_/g, ' ') : 'None logged')));
  } catch (e) { failed(body, 'health', e); }
}

// ───────────── Vehicle: the car, its miles ─────────────
async function vehicleCard(body) {
  try {
    const { data: cars } = await select('v_assets_vehicles', { select: 'id,item,make,vehicle_model,year,odometer_miles,odometer_on,place', status: 'eq.owned', order: 'id.asc', limit: 3 });
    if (!cars?.length) { clear(body, h('p.muted.small', 'No car added yet.')); return; }
    clear(body, h('ul.home-list', cars.map(c => h('li.home-car',
      h('span.home-item-title', [c.year, c.make, c.vehicle_model].filter(Boolean).join(' ') || c.item),
      h('span.home-item-sub', [c.odometer_miles != null ? `${n0(c.odometer_miles)} mi` : null, c.odometer_on ? `read ${when(c.odometer_on)}` : null, c.place].filter(Boolean).join(' · '))))));
  } catch (e) { failed(body, 'the car', e); }
}

export function renderHome(nav) {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: TIME_ZONE });
  const cards = [
    ['money', 'Money', '#/money', moneyCard],
    ['today', 'Today', '#/plan/calendar', todayCard],
    ['health', 'Health', '#/body', healthCard],
    ['vehicle', 'Vehicle', '#/vehicle', vehicleCard]
  ].map(([id, title, href, fill]) => { const c = homeCard(id, title, href, nav); fill(c.body, nav); return c.el; });
  return h('div.page.page-home', h('h2.page-title', 'Home'), h('p.muted.dash-sub', today), h('div.dash-grid.home-grid', cards));
}
