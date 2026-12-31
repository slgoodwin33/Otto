// Calendar (TD-00161; Samuel, Dec 31: "OTTO is my calendar, like Google or Apple Calendar"): Day, Week (Monday to Sunday),
// Month and List; events made and edited here (table calendar_events, source 'otto'); tasks in the same views (todos: a timed
// block from scheduled_start / scheduled_end, or "Tasks due" for an open task with only a due date). Each calendar (table
// calendars) has a colour (an accent name from tokens.css), can be shown or hidden, renamed and recoloured.
// Times are New York time (TIME_ZONE), whatever the device's zone. An all-day event is stored from New York midnight to the
// next midnight (end exclusive, like iCalendar and calendar-sync), so its dates never shift. A repeat is an iCalendar RRULE
// (recurrence) expanded here for the dates on screen; a skipped date ("delete this one") is in recurrence_exceptions.
import { h, clear, icon, toast, localToday } from '../util.js';
import { select, insert, update, remove } from '../api.js';
import { TIME_ZONE } from '../config.js';
import { ACCENTS } from '../theme.js';

// ───────────── dates and times in New York ─────────────
const parts = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
// an instant → its New York date (YYYY-MM-DD) and minutes since midnight
export function zoned(t) {
  const p = Object.fromEntries(parts.formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
const wall = (d, min) => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd, 0, min); };
// a New York date and time → the instant (ISO, UTC), right across the clock changes
export function instant(d, min = 0) {
  const guess = wall(d, min);
  const offset = t => { const z = zoned(t); return wall(z.date, z.min) - t; };
  let t = guess - offset(guess);
  t = guess - offset(t);
  return new Date(t).toISOString();
}
const utc = d => new Date(`${d}T12:00:00Z`);
export const addDays = (d, n) => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
export const dow = d => (utc(d).getUTCDay() + 6) % 7;            // Monday 0 … Sunday 6
export const monday = d => addDays(d, -dow(d));
const fmt = (d, opts) => utc(d).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });
const hm = m => { const hh = Math.floor(m / 60) % 24, mm = m % 60; return `${hh % 12 || 12}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${hh < 12 ? 'AM' : 'PM'}`; };
const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const span = (a, b) => (Math.floor(a / 720) === Math.floor(b / 720) && b < 1440 ? `${hm(a).replace(/ (AM|PM)$/, '')} – ${hm(b)}` : `${hm(a)} – ${hm(b % 1440)}`);
const nowMin = () => zoned(Date.now()).min;

// ───────────── repeats (iCalendar RRULE) ─────────────
const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function parseRule(s) {
  if (!s) return null;
  const o = {};
  for (const p of String(s).replace(/^RRULE:/i, '').split(';')) { const [k, v] = p.split('='); if (k && v) o[k.trim().toUpperCase()] = v.trim().toUpperCase(); }
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(o.FREQ)) return null;
  let until = null;
  const u = /^(\d{4})(\d{2})(\d{2})(T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(o.UNTIL || '');
  if (u) until = u[4] && u[8] ? zoned(Date.UTC(+u[1], u[2] - 1, +u[3], +u[5], +u[6], +u[7])).date : `${u[1]}-${u[2]}-${u[3]}`;
  const byday = o.BYDAY ? o.BYDAY.split(',').map(d => BYDAY.indexOf(d.slice(-2))).filter(i => i >= 0) : [];
  return { freq: o.FREQ, interval: Math.max(1, parseInt(o.INTERVAL, 10) || 1), byday, until, count: o.COUNT ? parseInt(o.COUNT, 10) : null };
}
function matches(r, start, d) {
  if (d < start) return false;
  const [ys, ms, ds] = start.split('-').map(Number), [y, m, dd] = d.split('-').map(Number);
  switch (r.freq) {
    case 'DAILY': return daysBetween(start, d) % r.interval === 0;
    case 'WEEKLY': return (r.byday.length ? r.byday : [dow(start)]).includes(dow(d)) && (daysBetween(monday(start), monday(d)) / 7) % r.interval === 0;
    case 'MONTHLY': return dd === ds && ((y - ys) * 12 + m - ms) % r.interval === 0;
    case 'YEARLY': return dd === ds && m === ms && (y - ys) % r.interval === 0;
  }
  return false;
}
// the start dates of a series that touch [from, to): a date is skipped if it is in its exceptions
export function occurrences(startDate, rule, exceptions, from, to, spanDays = 0) {
  const r = typeof rule === 'string' ? parseRule(rule) : rule;
  if (!r) return startDate < to && addDays(startDate, spanDays) >= from ? [startDate] : [];
  const skip = new Set(exceptions || []), out = [];
  const last = r.until && r.until < addDays(to, -1) ? r.until : addDays(to, -1);
  let d = r.count ? startDate : (addDays(from, -spanDays) > startDate ? addDays(from, -spanDays) : startDate), n = 0;
  for (let guard = 0; d <= last && guard < 40000; guard++, d = addDays(d, 1)) {
    if (!matches(r, startDate, d)) continue;
    if (r.count && ++n > r.count) break;
    if (!skip.has(d) && addDays(d, spanDays) >= from) out.push(d);
  }
  return out;
}

// the Repeat choices of the editor and their rules
const REPEATS = [['none', 'Never'], ['daily', 'Every day'], ['weekdays', 'Every weekday'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['yearly', 'Every year']];
function repeatOf(rule) {
  const r = parseRule(rule);
  if (!r) return { kind: rule ? 'custom' : 'none', days: [], until: null };
  const plain = r.interval === 1 && !r.count;
  if (plain && r.freq === 'DAILY') return { kind: 'daily', days: [], until: r.until };
  if (plain && r.freq === 'WEEKLY' && r.byday.join() === '0,1,2,3,4') return { kind: 'weekdays', days: r.byday, until: r.until };
  if (plain && r.freq === 'WEEKLY') return { kind: 'weekly', days: r.byday, until: r.until };
  if (plain && r.freq === 'MONTHLY' && !r.byday.length) return { kind: 'monthly', days: [], until: r.until };
  if (plain && r.freq === 'YEARLY' && !r.byday.length) return { kind: 'yearly', days: [], until: r.until };
  return { kind: 'custom', days: [], until: r.until };
}
export function ruleOf(kind, days, until) {
  const u = until ? `;UNTIL=${until.replace(/-/g, '')}` : '';
  switch (kind) {
    case 'daily': return `FREQ=DAILY${u}`;
    case 'weekdays': return `FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR${u}`;
    case 'weekly': return `FREQ=WEEKLY;BYDAY=${days.map(i => BYDAY[i]).join(',')}${u}`;
    case 'monthly': return `FREQ=MONTHLY${u}`;
    case 'yearly': return `FREQ=YEARLY${u}`;
  }
  return null;
}
const repeatWords = rule => {
  const { kind, days, until } = repeatOf(rule);
  const base = kind === 'weekly' ? `Every week on ${days.map(i => DAY_NAMES[i].slice(0, 3)).join(', ')}` : kind === 'custom' ? 'Repeats' : REPEATS.find(([k]) => k === kind)?.[1];
  return until ? `${base}, until ${fmt(until, { month: 'short', day: 'numeric', year: 'numeric' })}` : base;
};

// ───────────── data ─────────────
const EV_COLS = 'id,code,source,calendar_id,calendar_name,title,starts_at,ends_at,all_day,location,notes,url,status,recurrence,recurrence_exceptions,is_recurring';
const TASK_COLS = 'id,code,title,status,due_date,scheduled_start,scheduled_end,effort_minutes';
const CAL_COLS = 'id,code,name,color,sort,visible,source';
const COLORS = ACCENTS.map(([k, l]) => [k, l]);
const isMissing = e => /does not exist|schema cache|could not find the/i.test(e?.message || '');

function calOf(cals, ev) {
  return cals.find(c => c.id === ev.calendar_id) || cals.find(c => ev.calendar_name && c.name.toLowerCase() === ev.calendar_name.toLowerCase())
    || { id: null, name: ev.calendar_name || 'Other', color: 'slate', visible: true };
}
// every event occurrence and task touching [from, to) (New York dates, `to` exclusive)
function itemsFor(events, timed, due, cals, from, to) {
  const lo = Date.parse(instant(from)), hi = Date.parse(instant(to)), out = [], seen = new Set();
  for (const ev of events) {
    if (seen.has(ev.id) || ev.status === 'cancelled') continue;
    seen.add(ev.id);
    const cal = calOf(cals, ev);
    if (!cal.visible) continue;
    const st = zoned(ev.starts_at);
    if (ev.all_day) {
      const endEx = ev.ends_at ? zoned(ev.ends_at).date : addDays(st.date, 1);
      const days = Math.max(1, daysBetween(st.date, endEx));
      for (const d of occurrences(st.date, ev.recurrence, ev.recurrence_exceptions, from, to, days - 1))
        out.push({ kind: 'event', key: `e${ev.id}:${d}`, ev, cal, title: ev.title, allDay: true, occ: d, sd: d, ed: addDays(d, days) });
    } else {
      const endMs = ev.ends_at && Date.parse(ev.ends_at) > Date.parse(ev.starts_at) ? Date.parse(ev.ends_at) : Date.parse(ev.starts_at) + 3600000;
      const en = zoned(endMs), spanDays = daysBetween(st.date, en.date);
      for (const d of occurrences(st.date, ev.recurrence, ev.recurrence_exceptions, from, to, spanDays)) {
        const s = instant(d, st.min), e = instant(addDays(d, spanDays), en.min);
        if (Date.parse(s) < hi && Date.parse(e) > lo) out.push(timedItem({ kind: 'event', key: `e${ev.id}:${d}`, ev, cal, title: ev.title, occ: d }, s, e));
      }
    }
  }
  const tseen = new Set();
  for (const t of timed) {
    if (tseen.has(t.id) || !t.scheduled_start || t.status === 'cancelled') continue;
    tseen.add(t.id);
    const s = Date.parse(t.scheduled_start);
    let e = t.scheduled_end ? Date.parse(t.scheduled_end) : s + (t.effort_minutes || 30) * 60000;
    if (!(e > s)) e = s + 30 * 60000;
    if (s < hi && e > lo) out.push(timedItem({ kind: 'task', key: `t${t.id}`, task: t, title: t.title }, new Date(s).toISOString(), new Date(e).toISOString()));
  }
  for (const t of due) {
    if (tseen.has(t.id) || t.scheduled_start || t.status !== 'open' || !t.due_date || t.due_date < from || t.due_date >= to) continue;
    tseen.add(t.id);
    out.push({ kind: 'due', key: `d${t.id}`, task: t, title: t.title, sd: t.due_date });
  }
  return out;
}
function timedItem(it, s, e) {
  const a = zoned(s), b = zoned(e);
  return { ...it, allDay: false, start: s, end: e, sd: a.date, sm: a.min, ed: b.date, em: b.min };
}
// the part of a timed item on day d, in minutes (null if none)
function segment(it, d) {
  if (d < it.sd || d > it.ed) return null;
  const top = d === it.sd ? it.sm : 0, bot = d === it.ed ? it.em : 1440;
  return bot > top ? { top, bot } : null;
}
const onDay = (items, d) => ({
  allDay: items.filter(i => i.allDay && i.sd <= d && i.ed > d),
  timed: items.filter(i => !i.allDay && i.kind !== 'due' && segment(i, d)).sort((a, b) => (segment(a, d).top - segment(b, d).top) || a.title.localeCompare(b.title)),
  due: items.filter(i => i.kind === 'due' && i.sd === d)
});

// ───────────── the page ─────────────
const LS_VIEW = 'otto.next.cal.view', LS_CAL = 'otto.next.cal.last';
const VIEWS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['list', 'List']];
const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const phone = () => matchMedia('(max-width: 899px)').matches;
const canDrag = () => matchMedia('(min-width: 900px) and (pointer: fine)').matches;

export function renderCalendar(nav) {
  const st = { view: read(LS_VIEW, phone() ? 'list' : 'week'), anchor: localToday(), cals: [], loadSeq: 0 };
  if (!VIEWS.some(([k]) => k === st.view)) st.view = 'week';
  const title = h('h2.page-title.cal-title', { 'aria-live': 'polite' });
  const prev = h('button.icon-btn.cal-step', { type: 'button', onClick: () => step(-1) }, icon('left', 20));
  const next = h('button.icon-btn.cal-step', { type: 'button', onClick: () => step(1) }, icon('right', 20));
  const todayBtn = h('button.btn.ghost.sm', { type: 'button', onClick: () => { st.anchor = localToday(); draw(); } }, 'Today');
  const viewBtns = VIEWS.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(st.view === k), dataset: { view: k }, onClick: () => setView(k) }, l));
  const newBtn = h('button.btn.primary.sm', { type: 'button', 'aria-label': 'New event', onClick: () => openEditor(null, defaultStart()) }, icon('plus', 16), h('span', 'New event'));
  const calsBtn = h('button.btn.ghost.sm', { type: 'button', 'aria-label': 'Calendars', 'aria-haspopup': 'dialog', onClick: () => openCalendars() }, icon('calendar', 16), h('span', 'Calendars'));
  const bar = h('div.toolbar.cal-bar',
    h('div.cal-nav', prev, todayBtn, next, title),
    h('div.cal-tools', h('div.cal-views', { role: 'group', 'aria-label': 'View' }, viewBtns), newBtn, calsBtn));
  const body = h('div.cal-body', h('p.muted', 'Loading…'));
  const dialogs = h('div');
  const root = h('div.page.page-cal', bar, body, dialogs);
  let timer = null, scrollTo = null;
  root.addEventListener('page:leave', () => { clearInterval(timer); });

  function setView(k) { st.view = k; keep(LS_VIEW, k); viewBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === k))); draw(); }
  function range() {
    const a = st.anchor;
    if (st.view === 'day') return [a, addDays(a, 1)];
    if (st.view === 'month') { const first = a.slice(0, 8) + '01', s = monday(first); return [s, addDays(s, 42)]; }
    const s = monday(a); return [s, addDays(s, 7)];
  }
  function step(n) {
    const a = st.anchor;
    if (st.view === 'day') st.anchor = addDays(a, n);
    else if (st.view === 'month') { const [y, m] = a.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1, 12)); st.anchor = t.toISOString().slice(0, 10); }
    else st.anchor = addDays(a, 7 * n);
    draw();
  }
  function defaultStart() {
    const [from, to] = range(), today = localToday();
    if (st.view === 'day') return { date: st.anchor, min: st.anchor === today ? Math.min(23 * 60, (Math.floor(nowMin() / 60) + 1) * 60) : 9 * 60 };
    if (today >= from && today < to) return { date: today, min: Math.min(23 * 60, (Math.floor(nowMin() / 60) + 1) * 60) };
    return { date: st.view === 'month' ? st.anchor.slice(0, 8) + '01' : from, min: 9 * 60 };
  }
  function heading() {
    const [from, to] = range(), last = addDays(to, -1), unit = { day: 'day', week: 'week', list: 'week', month: 'month' }[st.view];
    prev.setAttribute('aria-label', `Previous ${unit}`); prev.title = `Previous ${unit}`;
    next.setAttribute('aria-label', `Next ${unit}`); next.title = `Next ${unit}`;
    if (st.view === 'day') return fmt(from, phone() ? { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' } : { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    if (st.view === 'month') return fmt(st.anchor, { month: 'long', year: 'numeric' });
    const sameMonth = from.slice(0, 7) === last.slice(0, 7), sameYear = from.slice(0, 4) === last.slice(0, 4);
    return `${fmt(from, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} – ${fmt(last, { ...(sameMonth ? {} : { month: 'short' }), day: 'numeric', year: 'numeric' })}`;
  }

  async function loadCalendars() {
    const { data } = await select('calendars', { select: CAL_COLS, order: 'sort.asc,id.asc' });
    st.cals = data || [];
  }
  async function loadItems(from, to) {
    const e = instant(to), back = instant(addDays(from, -62));
    const [one, rep, timed, due] = await Promise.all([
      select('calendar_events', { select: EV_COLS, recurrence: 'is.null', and: `(starts_at.lt.${e},starts_at.gte.${back})`, order: 'starts_at.asc', limit: 2000 }),
      select('calendar_events', { select: EV_COLS, recurrence: 'not.is.null', starts_at: `lt.${e}`, order: 'starts_at.asc', limit: 1000 }),
      select('todos', { select: TASK_COLS, status: 'neq.cancelled', and: `(scheduled_start.lt.${e},scheduled_start.gte.${instant(addDays(from, -2))})`, order: 'scheduled_start.asc', limit: 1000 }),
      select('todos', { select: TASK_COLS, status: 'eq.open', scheduled_start: 'is.null', and: `(due_date.gte.${from},due_date.lt.${to})`, order: 'due_date.asc,id.asc', limit: 1000 })
    ]);
    return itemsFor([...(one.data || []), ...(rep.data || [])], timed.data || [], due.data || [], st.cals, from, to);
  }

  async function draw() {
    const seq = ++st.loadSeq, [from, to] = range();
    title.textContent = heading();
    root.dataset.view = st.view;
    try {
      if (!st.cals.length) await loadCalendars();
      const items = await loadItems(from, to);
      if (seq !== st.loadSeq) return;
      clearInterval(timer); timer = null;
      const view = st.view === 'month' ? monthView(from, items) : st.view === 'list' ? listView(from, to, items) : gridView(from, to, items);
      const words = { day: 'today', week: 'this week', list: 'this week', month: 'this month' }[st.view];
      const thisRange = localToday() >= from && localToday() < to;
      const none = !items.length ? h('p.empty-note.cal-empty', `Nothing scheduled ${thisRange ? words : st.view === 'day' ? 'this day' : st.view === 'month' ? 'in this month' : 'in this week'}.`) : null;
      clear(body, none, view);
      scrollTo?.();
    } catch (e) {
      if (seq !== st.loadSeq) return;
      clear(body, isMissing(e) ? h('p.muted', 'The calendar needs a database update that has not been applied yet.')
        : [h('p.error', 'Could not load the calendar.'), h('p.muted', e.message)]);
    }
  }

  // ── an event or task in a list or grid
  const dotOf = it => h('span.cal-dot', { 'aria-hidden': 'true', class: it.kind === 'event' ? 'cal-dot cal-c' : 'cal-dot is-task', 'data-accent': it.cal?.color || null });
  const dueText = t => (t.due_date ? `Due ${fmt(t.due_date, { month: 'short', day: 'numeric' })}` : null);
  function openItem(it) {
    if (it.kind === 'event') openEditor(it);
    else nav(`#/plan/calendar/task:${it.task.id}`);
  }
  function itemEl(it, d, { compact = false } = {}) {
    const isTask = it.kind !== 'event', seg = !it.allDay && it.kind !== 'due' ? segment(it, d) : null;
    const time = it.allDay ? (compact ? null : 'All day') : it.kind === 'due' ? (compact ? null : 'Due') : span(seg.top, seg.bot);
    const sub = isTask ? [it.task.status === 'done' ? 'Done' : null, it.kind === 'task' && it.task.due_date && it.task.due_date !== d ? dueText(it.task) : null, 'Task'].filter(Boolean).join(' · ')
      : [it.ev.location, it.cal.name, it.ev.recurrence ? 'Repeats' : null].filter(Boolean).join(' · ');
    const cls = ['cal-item', it.kind === 'event' ? 'cal-c' : 'is-task', it.allDay ? 'is-allday' : '', it.task?.status === 'done' ? 'is-done' : ''].filter(Boolean).join(' ');
    const kids = [h('span.cal-it-title', it.title), time ? h('span.cal-it-time', time) : null, h('span.sr-only', `, ${sub}`)];
    const attrs = { class: cls, 'data-accent': it.kind === 'event' ? it.cal.color : null, dataset: { key: it.key } };
    return isTask ? h('a', { ...attrs, href: `#/plan/calendar/task:${it.task.id}` }, kids)
      : h('button', { ...attrs, type: 'button', onClick: e => { if (dragged) { dragged = false; e.preventDefault(); return; } openItem(it); } }, kids);
  }

  // ── List: each day of the week, in time order (the phone view)
  function listView(from, to, items) {
    const today = localToday(), days = [];
    for (let d = from; d < to; d = addDays(d, 1)) days.push(d);
    return h('div.cal-list', days.map(d => {
      const { allDay, timed, due } = onDay(items, d);
      const row = (it, when, sub) => h('li', h(it.kind === 'event' ? 'button' : 'a', {
        class: `cal-arow${it.task?.status === 'done' ? ' is-done' : ''}`, type: it.kind === 'event' ? 'button' : null,
        href: it.kind === 'event' ? null : `#/plan/calendar/task:${it.task.id}`, dataset: { key: it.key },
        onClick: it.kind === 'event' ? () => openItem(it) : null },
      h('span.cal-awhen', when), dotOf(it), h('span.cal-amain', h('span.cal-it-title', it.title), sub ? h('span.cal-asub', sub) : null)));
      const lis = [
        ...allDay.map(it => row(it, 'All day', [it.ev.location, it.cal.name].filter(Boolean).join(' · '))),
        ...timed.map(it => { const s = segment(it, d); return row(it, hm(s.top), it.kind === 'event'
          ? [`Until ${hm(s.bot % 1440)}`, it.ev.location, it.cal.name].filter(Boolean).join(' · ')
          : [`Task until ${hm(s.bot % 1440)}`, it.task.status === 'done' ? 'Done' : null, it.task.due_date && it.task.due_date !== d ? dueText(it.task) : null].filter(Boolean).join(' · ')); })];
      return h('section.cal-aday', { class: d === today ? 'cal-aday is-today' : 'cal-aday', dataset: { date: d } },
        h('h3.cal-ahead', h('span', fmt(d, { weekday: 'long', month: 'short', day: 'numeric' })), d === today ? h('span.cal-today-tag', 'Today') : null),
        lis.length ? h('ul.cal-alist', lis) : h('p.cal-anone', 'Nothing scheduled'),
        due.length ? h('div.cal-adue', h('h4', 'Tasks due'), h('ul.cal-alist', due.map(it => row(it, 'Due', 'Task')))) : null);
    }));
  }

  // ── Month: six weeks; a day opens in Day
  function monthView(from, items) {
    const today = localToday(), month = st.anchor.slice(0, 7), cells = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(from, i), { allDay, timed, due } = onDay(items, d), all = [...allDay, ...timed, ...due], shown = all.slice(0, 3);
      cells.push(h('button.cal-mday', { type: 'button', class: ['cal-mday', d.slice(0, 7) !== month ? 'is-other' : '', d === today ? 'is-today' : ''].filter(Boolean).join(' '),
        dataset: { date: d }, 'aria-label': `${fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}: ${all.length ? `${all.length} ${all.length === 1 ? 'item' : 'items'}` : 'nothing scheduled'}`,
        onClick: () => { st.anchor = d; setView('day'); } },
      h('span.cal-mnum', String(Number(d.slice(8)))),
      shown.map(it => h('span', { class: `cal-mitem ${it.kind === 'event' ? 'cal-c' : 'is-task'}${it.allDay ? ' is-allday' : ''}`, 'data-accent': it.cal?.color || null }, it.title)),
      all.length > 3 ? h('span.cal-mmore', `+${all.length - 3} more`) : null));
    }
    return h('div.cal-month',
      h('div.cal-mhead', { 'aria-hidden': 'true' }, DAY_NAMES.map(n => h('span', n.slice(0, 3)))),
      h('div.cal-mgrid', cells));
  }

  // ── Day and Week: an all-day strip, tasks due, then the hours
  let dragged = false;
  function gridView(from, to, items) {
    const today = localToday(), days = [];
    for (let d = from; d < to; d = addDays(d, 1)) days.push(d);
    const week = days.length > 1;
    const per = days.map(d => onDay(items, d));
    const cols = h('div.cal-cols', { style: { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` } });
    const headCells = days.map(d => h(week ? 'button' : 'div', { class: `cal-dhead${d === today ? ' is-today' : ''}`, type: week ? 'button' : null,
      onClick: week ? () => { st.anchor = d; setView('day'); } : null, 'aria-label': week ? `${fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}, open the day` : null },
    h('span.cal-dname', fmt(d, { weekday: 'short' })), h('span.cal-dnum', String(Number(d.slice(8))))));
    const strip = (label, key) => per.some(p => p[key].length) ? h('div.cal-strip', { class: `cal-strip is-${key}` },
      h('div.cal-gut-label', label),
      h('div.cal-strip-cols', { style: { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` } },
        days.map((d, i) => h('div.cal-strip-cell', { role: 'group', 'aria-label': `${label}, ${fmt(d, { weekday: 'long', month: 'short', day: 'numeric' })}` },
          per[i][key].map(it => itemEl(it, d, { compact: true })))))) : null;
    const hours = h('div.cal-hours', { 'aria-hidden': 'true' }, Array.from({ length: 24 }, (_, i) => h('span', { style: { top: `calc(var(--cal-hour-h) * ${i})` } }, i ? hm(i * 60) : '')));
    days.forEach((d, i) => {
      const col = h('div.cal-col', { role: 'group', 'aria-label': fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }), dataset: { date: d }, class: `cal-col${d === today ? ' is-today' : ''}` });
      layout(per[i].timed, d).forEach(({ it, top, bot, lane, lanes }) => {
        const el = itemEl(it, d);
        el.style.top = `calc(var(--cal-hour-h) * ${top / 60})`;
        el.style.height = `calc(var(--cal-hour-h) * ${(bot - top) / 60})`;
        el.style.left = `${(lane / lanes) * 100}%`;
        el.style.width = `${100 / lanes}%`;
        if (bot - top <= 45) el.classList.add('is-short');
        if (it.kind === 'event' && !it.ev.recurrence && it.sd === it.ed) {
          el.append(h('span.cal-resize', { 'aria-hidden': 'true' }));
          draggable(el, it, col);
        }
        col.append(el);
      });
      if (d === today) {
        const line = h('div.cal-now', { 'aria-hidden': 'true' });
        const place = () => { line.style.top = `calc(var(--cal-hour-h) * ${nowMin() / 60})`; };
        place(); col.append(line);
        timer = setInterval(() => { if (localToday() !== today) draw(); else place(); }, 60000);
      }
      col.addEventListener('click', e => {
        if (e.target !== col) return;
        const r = col.getBoundingClientRect(), min = Math.max(0, Math.min(23 * 60 + 30, Math.floor(((e.clientY - r.top) / r.height) * 48) * 30));
        openEditor(null, { date: d, min });
      });
      cols.append(col);
    });
    const scroll = h('div.cal-scroll', h('div.cal-hgrid', hours, cols));
    const showFrom = days.includes(today) ? Math.max(0, Math.floor(nowMin() / 60) - 1) : Math.max(0, Math.min(7, ...per.flatMap(p => p.timed.map(it => Math.floor(segment(it, days[per.indexOf(p)]).top / 60)))));
    scrollTo = () => { scrollTo = null; const hourPx = scroll.querySelector('.cal-cols').getBoundingClientRect().height / 24; scroll.scrollTop = Math.max(0, hourPx * (showFrom - 0.25)); };
    return h('div.cal-grid', { class: `cal-grid ${week ? 'is-week' : 'is-day'}` },
      h('div.cal-heads', h('div.cal-gut-label'), h('div.cal-head-cols', { style: { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` } }, headCells)),
      strip('All day', 'allDay'), strip('Tasks due', 'due'), scroll);
  }
  // side by side when they overlap (each cluster of overlapping items shares the width)
  function layout(list, d) {
    const segs = list.map(it => ({ it, ...segment(it, d) })), out = [];
    let cluster = [], end = -1;
    const flush = () => { const lanes = Math.max(1, ...cluster.map(s => s.lane + 1)); cluster.forEach(s => out.push({ ...s, lanes })); cluster = []; };
    for (const s of segs) {
      if (s.top >= end && cluster.length) flush();
      const busy = new Set(cluster.filter(c => c.bot > s.top).map(c => c.lane));
      let lane = 0; while (busy.has(lane)) lane++;
      cluster.push({ ...s, lane }); end = Math.max(end, s.bot);
    }
    if (cluster.length) flush();
    return out;
  }
  // wide screens: drag an event to move it (another day in Week), drag its bottom edge to change when it ends; 15-minute steps
  function draggable(el, it, col) {
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !canDrag()) return;
      const resize = e.target.classList.contains('cal-resize');
      const cols = [...col.parentElement.children], ci = cols.indexOf(col);
      const hourPx = col.getBoundingClientRect().height / 24, colW = col.getBoundingClientRect().width;
      const x0 = e.clientX, y0 = e.clientY, dur = it.em - it.sm;
      let moved = false, dm = 0, dd = 0;
      const onMove = ev => {
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true; el.classList.add('is-dragging');
        dm = Math.round((dy / hourPx) * 4) * 15;
        if (resize) { dm = Math.max(15 - dur, Math.min(1440 - it.em, dm)); el.style.height = `calc(var(--cal-hour-h) * ${(dur + dm) / 60})`; return; }
        dm = Math.max(-it.sm, Math.min(1440 - it.em, dm));
        dd = Math.max(-ci, Math.min(cols.length - 1 - ci, Math.round(dx / colW)));
        el.style.transform = `translate(${dd * colW}px, ${(dm / 60) * hourPx}px)`;
      };
      const onUp = async () => {
        el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp);
        if (!moved) return;
        dragged = true; setTimeout(() => { dragged = false; }, 400);
        const day = addDays(it.sd, dd), sm = resize ? it.sm : it.sm + dm, em = resize ? it.em + dm : it.em + dm;
        try {
          await update('calendar_events', it.ev.id, { starts_at: instant(day, sm), ends_at: instant(day, em), updated_at: new Date().toISOString() });
          toast(resize ? `Now ends at ${hm(em)}.` : `Moved to ${fmt(day, { weekday: 'short', month: 'short', day: 'numeric' })}, ${hm(sm)}.`);
        } catch (err) { toast(`Not moved: ${err.message}`, { error: true }); }
        draw();
      };
      el.setPointerCapture?.(e.pointerId);
      el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
    });
  }

  // ───────────── the event editor ─────────────
  let seq = 0;
  function openEditor(it, at) {
    const ev = it?.ev || null, n = ++seq, id = k => `ce${n}-${k}`, from = document.activeElement;
    const cals = st.cals.length ? st.cals : [{ id: null, name: 'Calendar', color: 'blue' }];
    const lastCal = Number(read(LS_CAL, '')) || null;
    const cal = ev ? calOf(st.cals, ev) : cals.find(c => c.id === lastCal && c.visible) || cals.find(c => c.visible) || cals[0];
    // what the form starts with: this occurrence's dates (a repeat moves as a whole by the same amount)
    let sDate, sMin, eDate, eMin;
    if (it?.allDay) { sDate = it.sd; eDate = addDays(it.ed, -1); sMin = 9 * 60; eMin = 10 * 60; }
    else if (it) { sDate = it.sd; sMin = it.sm; eDate = it.ed; eMin = it.em; }
    else { sDate = at.date; sMin = at.min; const end = Math.min(at.min + 60, 1440); eDate = end === 1440 ? addDays(at.date, 1) : at.date; eMin = end % 1440; }
    const rep = repeatOf(ev?.recurrence);
    const inp = (k, attrs) => h('input', { id: id(k), name: k, ...attrs });
    const field = (k, label, control, extra = '') => h('div.form-field', { class: `form-field ${extra}` }, h('label.form-label', { for: id(k) }, label), control);
    const titleIn = inp('title', { type: 'text', required: true, value: ev?.title || '', autocomplete: 'off', placeholder: 'New event' });
    const calIn = h('select', { id: id('calendar'), name: 'calendar' }, cals.map(c => h('option', { value: c.id ?? '', selected: c === cal || c.id === cal.id }, c.name)));
    const allDayIn = inp('all_day', { type: 'checkbox', checked: !!ev?.all_day });
    const sd = inp('start_date', { type: 'date', required: true, value: sDate }), stime = inp('start_time', { type: 'time', step: 300, value: hhmm(sMin) });
    const ed = inp('end_date', { type: 'date', required: true, value: eDate }), etime = inp('end_time', { type: 'time', step: 300, value: hhmm(eMin) });
    const repIn = h('select', { id: id('repeat'), name: 'repeat' }, [...REPEATS, ...(rep.kind === 'custom' ? [['custom', 'Keep its own repeat']] : [])]
      .map(([k, l]) => h('option', { value: k, selected: k === rep.kind }, l)));
    const startDow = () => dow(sd.value || sDate);
    const dayBoxes = DAY_NAMES.map((name, i) => h('label.cal-daybox', h('input', { type: 'checkbox', name: 'byday', value: String(i), checked: rep.kind === 'weekly' ? rep.days.includes(i) : false }), h('span', { 'aria-hidden': 'true' }, name.slice(0, 2)), h('span.sr-only', name)));
    const days = h('fieldset.cal-days', h('legend.form-label', 'On'), dayBoxes);
    const untilIn = inp('until', { type: 'date', value: rep.until || '' });
    const until = field('until', 'Ends on (optional)', untilIn);
    const locIn = inp('location', { type: 'text', value: ev?.location || '', autocomplete: 'off' });
    const notesIn = h('textarea', { id: id('notes'), name: 'notes', rows: 3 }, ev?.notes || '');
    const msg = h('p.form-msg', { role: 'alert' });
    const timesShown = () => { stime.hidden = etime.hidden = allDayIn.checked; stime.disabled = etime.disabled = allDayIn.checked; };
    const repShown = () => {
      days.hidden = repIn.value !== 'weekly'; until.hidden = repIn.value === 'none';
      if (repIn.value === 'weekly' && !dayBoxes.some(l => l.firstChild.checked)) dayBoxes[startDow()].firstChild.checked = true;
    };
    allDayIn.addEventListener('change', timesShown); repIn.addEventListener('change', repShown);
    sd.addEventListener('change', () => { if (ed.value && ed.value < sd.value) ed.value = sd.value; });
    const saveBtn = h('button.btn.primary', { type: 'submit' }, 'Save');
    const cancel = () => dlg.close();
    const actions = h('div.row-actions.cal-actions', saveBtn, h('button.btn.ghost', { type: 'button', onClick: cancel }, 'Cancel'),
      ev && ev.source === 'otto' ? h('button.btn.ghost.danger.cal-del', { type: 'button', onClick: () => askDelete() }, icon('trash', 16), 'Delete') : null);
    const confirmBox = h('div.cal-confirm', { hidden: true, role: 'group', 'aria-label': 'Delete' });
    const form = h('form.cal-form', { 'aria-label': ev ? 'Edit event' : 'New event', novalidate: true, onSubmit: e => { e.preventDefault(); save(); } },
      h('div.cal-form-head', h('h2', ev ? 'Edit event' : 'New event'), h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onClick: cancel }, icon('close', 20))),
      field('title', 'Title', titleIn, 'wide'),
      field('calendar', 'Calendar', calIn),
      h('label.check-field', { for: id('all_day') }, allDayIn, 'All day'),
      h('div.cal-when', field('start_date', 'Starts', h('div.cal-dt', sd, stime)), field('end_date', 'Ends', h('div.cal-dt', ed, etime))),
      h('label.sr-only', { for: id('start_time') }, 'Start time'), h('label.sr-only', { for: id('end_time') }, 'End time'),
      field('repeat', 'Repeat', repIn), days, until,
      ev?.recurrence ? h('p.form-hint', 'Changes apply to every event in the series.') : null,
      field('location', 'Location', locIn, 'wide'), field('notes', 'Notes', notesIn, 'wide'),
      msg, actions, confirmBox);
    const dlg = h('dialog.cal-editor', { 'aria-label': ev ? 'Edit event' : 'New event' }, form);
    dlg.addEventListener('close', () => { dlg.remove(); if (from?.isConnected) from.focus(); });
    timesShown(); repShown();
    dialogs.append(dlg);
    dlg.showModal();
    if (!ev) titleIn.focus();

    async function save() {
      const t = titleIn.value.trim();
      if (!t) { msg.textContent = 'Give the event a title.'; titleIn.focus(); return; }
      if (!sd.value || !ed.value) { msg.textContent = 'Pick when it starts and ends.'; return; }
      const allDay = allDayIn.checked, toMin = v => { const [a, b] = (v || '00:00').split(':').map(Number); return a * 60 + b; };
      let s, e, startDate = sd.value;
      if (allDay) {
        if (ed.value < sd.value) { msg.textContent = 'It ends before it starts.'; return; }
        s = instant(sd.value, 0); e = instant(addDays(ed.value, 1), 0);
      } else {
        s = instant(sd.value, toMin(stime.value)); e = instant(ed.value, toMin(etime.value));
        if (Date.parse(e) <= Date.parse(s)) { msg.textContent = 'It ends before it starts.'; return; }
      }
      const picked = dayBoxes.filter(l => l.firstChild.checked).map(l => Number(l.firstChild.value));
      if (repIn.value === 'weekly' && !picked.length) { msg.textContent = 'Pick at least one day for it to repeat on.'; return; }
      if (untilIn.value && repIn.value !== 'none' && untilIn.value < startDate) { msg.textContent = 'The repeat ends before the event starts.'; return; }
      let recurrence = repIn.value === 'custom' ? ev.recurrence : ruleOf(repIn.value, picked, repIn.value === 'none' ? null : untilIn.value || null);
      // a repeat edited from one of its days moves as a whole, by the days the form was moved
      if (ev?.recurrence && recurrence && it) {   // (made a one-off: it stays on the day in the form)
        const shift = daysBetween(it.occ, startDate), first = addDays(zoned(ev.starts_at).date, shift), len = Date.parse(e) - Date.parse(s);
        s = allDay ? instant(first, 0) : instant(first, toMin(stime.value));
        e = new Date(Date.parse(s) + len).toISOString();
        if (allDay) e = instant(addDays(first, Math.round(len / 86400000)), 0);
      }
      const c = cals.find(x => String(x.id ?? '') === calIn.value) || cal;
      const row = { title: t, calendar_id: c.id, calendar_name: c.id ? c.name : ev?.calendar_name ?? null, all_day: allDay, starts_at: s, ends_at: e,
        location: locIn.value.trim() || null, notes: notesIn.value.trim() || null, recurrence: recurrence || null, is_recurring: !!recurrence, updated_at: new Date().toISOString() };
      saveBtn.disabled = true;
      try {
        if (ev) await update('calendar_events', ev.id, row);
        else await insert('calendar_events', { ...row, source: 'otto', recurrence_exceptions: [] });
        if (c.id) keep(LS_CAL, String(c.id));
        toast(ev ? 'Event saved.' : 'Event added.');
        dlg.close(); draw();
      } catch (err) { msg.textContent = `Not saved: ${err.message}`; saveBtn.disabled = false; }
    }
    function askDelete() {
      actions.hidden = true; confirmBox.hidden = false;
      const back = () => { confirmBox.hidden = true; actions.hidden = false; actions.querySelector('.cal-del').focus(); };
      const btns = ev.recurrence
        ? [h('button.btn.danger', { type: 'button', onClick: () => drop('one') }, 'This event'), h('button.btn.danger', { type: 'button', onClick: () => drop('all') }, 'All events')]
        : [h('button.btn.danger', { type: 'button', onClick: () => drop('all') }, 'Delete')];
      clear(confirmBox, h('p.cal-confirm-q', ev.recurrence ? 'Delete only this event, or every event in the series?' : `Delete “${ev.title}”?`),
        h('div.row-actions', btns, h('button.btn.ghost', { type: 'button', onClick: back }, 'Keep it')));
      btns[0].focus();
    }
    async function drop(which) {
      try {
        if (which === 'one') await update('calendar_events', ev.id, { recurrence_exceptions: [...new Set([...(ev.recurrence_exceptions || []), it.occ])].sort(), updated_at: new Date().toISOString() });
        else await remove('calendar_events', ev.id);
        toast(which === 'one' ? 'That day is deleted.' : 'Event deleted.');
        dlg.close(); draw();
      } catch (err) { msg.textContent = `Not deleted: ${err.message}`; }
    }
  }

  // ───────────── calendars: show / hide, rename, colour, add ─────────────
  function openCalendars() {
    const from = document.activeElement, msg = h('p.form-msg', { role: 'alert' });
    const list = h('ul.cal-cals');
    const colorSelect = (cid, value) => h('select', { id: cid, name: 'color' }, COLORS.map(([k, l]) => h('option', { value: k, selected: k === value }, l)));
    const changed = async () => { await loadCalendars(); drawList(); draw(); };
    const editRow = (c, li) => {
      const nid = `cal-name-${c?.id ?? 'new'}`, cid = `cal-color-${c?.id ?? 'new'}`;
      const name = h('input', { id: nid, name: 'name', type: 'text', value: c?.name || '', required: true, autocomplete: 'off' });
      const color = colorSelect(cid, c?.color || COLORS[(st.cals.length) % COLORS.length][0]);
      const swatch = h('span.cal-dot.cal-c', { 'aria-hidden': 'true', 'data-accent': color.value });
      color.addEventListener('change', () => swatch.setAttribute('data-accent', color.value));
      const f = h('form.cal-calform', { 'aria-label': c ? `Edit ${c.name}` : 'Add calendar', onSubmit: async e => {
        e.preventDefault();
        const v = name.value.trim();
        if (!v) { msg.textContent = 'Give the calendar a name.'; return; }
        if (st.cals.some(x => x.id !== c?.id && x.name.toLowerCase() === v.toLowerCase())) { msg.textContent = `There is already a calendar called ${v}.`; return; }
        try {
          if (c) await update('calendars', c.id, { name: v, color: color.value, updated_at: new Date().toISOString() });
          else await insert('calendars', { name: v, color: color.value, visible: true, source: 'otto', sort: Math.max(0, ...st.cals.map(x => x.sort || 0)) + 10 });
          msg.textContent = ''; toast(c ? 'Calendar saved.' : 'Calendar added.'); await changed();
          list.querySelector(c ? `[data-cal="${c.id}"] .cal-cal-edit` : '.cal-cal-edit')?.focus();
          if (!c) addBtn.focus();
        } catch (err) { msg.textContent = `Not saved: ${err.message}`; }
      } },
      h('div.form-field', h('label.form-label', { for: nid }, 'Name'), name),
      h('div.form-field', h('label.form-label', { for: cid }, 'Colour'), h('div.cal-colorpick', swatch, color)),
      h('div.row-actions', h('button.btn.primary.sm', { type: 'submit' }, 'Save'), h('button.btn.ghost.sm', { type: 'button', onClick: () => { drawList(); (c ? list.querySelector(`[data-cal="${c.id}"] .cal-cal-edit`) : addBtn)?.focus(); } }, 'Cancel')));
      clear(li, f); name.focus();
    };
    const drawList = () => clear(list, st.cals.map(c => {
      const cid = `cal-show-${c.id}`;
      const box = h('input', { id: cid, type: 'checkbox', checked: !!c.visible, onChange: async () => {
        try { await update('calendars', c.id, { visible: box.checked, updated_at: new Date().toISOString() }); c.visible = box.checked; draw(); }
        catch (err) { box.checked = !box.checked; msg.textContent = `Not changed: ${err.message}`; }
      } });
      const li = h('li.cal-cal', { dataset: { cal: c.id } },
        h('label.check-field.cal-cal-show', { for: cid }, box, h('span.cal-dot.cal-c', { 'aria-hidden': 'true', 'data-accent': c.color }), h('span', c.name)),
        h('button.icon-btn.cal-cal-edit', { type: 'button', 'aria-label': `Edit ${c.name}`, onClick: () => editRow(c, li) }, icon('edit', 18)));
      return li;
    }));
    const addSlot = h('div');
    const addBtn = h('button.btn.ghost.sm', { type: 'button', onClick: () => editRow(null, addSlot) }, icon('plus', 16), 'Add calendar');
    const dlg = h('dialog.cal-editor.cal-calsdlg', { 'aria-label': 'Calendars' },
      h('div.cal-form-head', h('h2', 'Calendars'), h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onClick: () => dlg.close() }, icon('close', 20))),
      h('p.muted.small', 'Untick a calendar to hide its events.'), list, addSlot, h('div.row-actions', addBtn), msg,
      h('div.row-actions', h('button.btn.primary', { type: 'button', onClick: () => dlg.close() }, 'Done')));
    dlg.addEventListener('close', () => { dlg.remove(); if (from?.isConnected) from.focus(); });
    drawList();
    dialogs.append(dlg);
    dlg.showModal();
    list.querySelector('input')?.focus();
  }

  draw();
  return root;
}
