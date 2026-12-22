// Body › Overview: the 3D body (muscles coloured by logged sets, tap one for its details) with the latest Apple Watch / Health
// numbers beside it, then the trends. Also the chart above the Sleep table. Read-only; calculations are in js/body-data.js.
// The model is models/body-male.glb (Z-Anatomy, CC BY-SA 4.0: the credit line on the page is part of its licence).
import { h, clear, date, icon, localToday } from '../util.js';
import { select } from '../api.js';
import { TIME_ZONE } from '../config.js';
import { tokens, token } from '../tokens.js';
import { bars, line, kpis, lastDays, dayTick } from './charts.js';
import { shell, card, hm, daysAgo } from './dashboards.js';
import { loadLib, modelUrl, openViewer } from './viewer3d.js';
import { MUSCLES, WINDOWS, muscleWork, needsWork, bestWindow, unlogged, dayGap, ramp } from '../body-data.js';

const MODEL = { name: 'Body', file_path: 'app:models/body-male.glb', file_bytes: 2250000 };
const VIEWS = { front: '0deg 86deg 105%', back: '180deg 86deg 105%' };
const RAMP = ['--muscle-0', '--muscle-1', '--muscle-2', '--muscle-3', '--muscle-4'];
const n0 = v => (v == null ? '–' : Math.round(v).toLocaleString());
const avg = a => { const v = a.filter(x => x != null).map(Number); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const short = d => date(d, { month: 'short', day: 'numeric' });
const dayOf = iso => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(iso));
const ago = n => (n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const failed = (box, what) => e => clear(box, h('p.error', `Could not load ${what}.`), h('p.muted', e.message));
const latest = (table, cols, col, extra = {}) => select(table, { select: cols, [col]: 'not.is.null', order: `${extra.by || col}.desc`, limit: 1 }).then(r => r.data[0] || null);

export function renderBody() {
  const { root, body } = shell('Body');
  const hero = h('div.body-hero'), muscles = h('section.dash-card.muscle-card', { 'aria-label': 'Muscles' }, h('p.muted', 'Loading…')), trends = h('div', h('p.muted', 'Loading…'));
  clear(body, h('div.body-top', h('div', hero, credit()), muscles), trends);
  const figure = drawFigure(hero);
  drawVitals(hero);
  drawMuscles(muscles, figure);
  drawTrends(trends);
  return root;
}

const credit = () => h('p.body-credit', 'Model adapted from ', h('a', { href: 'https://github.com/Z-Anatomy/Models-of-human-anatomy', target: '_blank', rel: 'noopener' }, 'Z-Anatomy'),
  ' / BodyParts3D © DBCLS, ', h('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', target: '_blank', rel: 'noopener' }, 'CC BY-SA 4.0'));

// ───────────── the 3D body ─────────────
// Returns { paint(heatByMuscle, selected), face(side), onPick(fn), onTheme(fn) }; works before the model has loaded (it catches up).
function drawFigure(hero) {
  const status = h('p.v3d-status', { role: 'status' }, 'Loading 3D body…');
  let heat = new Map(), selected = null, pick = () => {}, themeChanged = () => {};
  const live = new Set();   // the viewers showing the body: this one, and the full-screen one while it is open
  const paintOne = mv => {
    const steps = tokens(...RAMP), other = { other: steps[0], tendon: token('--muscle-tendon'), bone: token('--muscle-bone') }, chosen = token('--map-select');
    for (const m of mv.model?.materials || []) m.pbrMetallicRoughness.setBaseColorFactor(other[m.name] || (m.name === selected ? chosen : ramp(steps, heat.get(m.name) || 0)));
  };
  const paint = () => live.forEach(mv => (mv.isConnected ? paintOne(mv) : live.delete(mv)));
  const adopt = mv => {
    live.add(mv); mv.exposure = 0.85; paintOne(mv);
    let down = null;   // a tap picks a muscle, a drag turns the body
    mv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    mv.addEventListener('click', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) return;
      const name = mv.materialFromPoint(e.clientX, e.clientY)?.name;
      pick(MUSCLES.some(m => m.key === name) ? name : null);
    });
  };
  const face = side => {
    const mv = hero.querySelector('model-viewer');
    if (!mv) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    mv.cameraOrbit = VIEWS[side];
    hero.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });   // on the iPhone the list is below the body
    if (still) mv.jumpCameraToGoal();
  };
  // colours follow the theme while the page is open
  const recolour = () => { paint(); themeChanged(); };
  const themed = new MutationObserver(() => (hero.isConnected ? recolour() : themed.disconnect()));
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const device = matchMedia('(prefers-color-scheme: dark)');
  const onDevice = () => (hero.isConnected ? recolour() : device.removeEventListener('change', onDevice));
  device.addEventListener('change', onDevice);

  hero.append(status);
  Promise.all([modelUrl(MODEL), loadLib()]).then(([src]) => {
    const mv = document.createElement('model-viewer');
    // pan-y: on the iPhone a sideways drag turns the body and an up/down drag still scrolls the page
    Object.entries({ src, alt: '3D body, muscles coloured by how recently they were worked. The list of muscles has the same information.', 'camera-controls': '', 'disable-zoom': '',
      'disable-pan': '', 'touch-action': 'pan-y', 'interaction-prompt': 'none', 'shadow-intensity': '1', 'environment-image': 'neutral', 'camera-orbit': VIEWS.front }).forEach(([k, v]) => mv.setAttribute(k, v));
    mv.addEventListener('load', () => { status.remove(); adopt(mv); hero.dataset.loaded = 'true'; });
    mv.addEventListener('error', () => { status.textContent = 'The 3D body could not be shown.'; status.classList.add('error'); });
    hero.prepend(mv);
    hero.append(h('div.body-turn', h('button.btn.sm.ghost', { type: 'button', onClick: () => face('front') }, 'Front'), h('button.btn.sm.ghost', { type: 'button', onClick: () => face('back') }, 'Back')),
      h('button.btn.sm.hero-open', { type: 'button', 'aria-label': 'Full screen', onClick: () => openViewer(MODEL, { onLoad: adopt }) }, icon('expand', 16)));
  }).catch(e => { status.textContent = `Could not load the 3D body: ${e.message}`; status.classList.add('error'); });
  return { face, onPick: fn => { pick = fn; }, onTheme: fn => { themeChanged = fn; }, paint: (h2, sel) => { heat = h2; selected = sel; paint(); } };
}

// ───────────── latest Apple Watch / Health numbers, each with its date ─────────────
function drawVitals(hero) {
  const today = localToday();
  const chip = (cls, label, href, load) => {
    const value = h('span.vital-value', '…'), sub = h('span.vital-sub');
    hero.append(h(href ? 'a' : 'div', { class: `vital ${cls}`, href }, h('span.vital-label', label), value, sub));
    load().then(([v, on]) => { value.textContent = v; sub.textContent = on ? (on === today ? 'Today' : short(on)) : 'No data'; })
      .catch(() => { value.textContent = '–'; sub.textContent = 'Not loaded'; });
  };
  chip('head', 'Sleep', '#/body/sleep', () => latest('sleep_nights', 'sleep_date,asleep_min', 'asleep_min', { by: 'sleep_date' })
    .then(r => (r && dayGap(r.sleep_date, today) < 7 ? [hm(r.asleep_min), r.sleep_date] : ['–', null])));
  chip('heart', 'Resting HR', '#/body/daily', () => latest('daily_activity', 'activity_date,resting_hr_bpm', 'resting_hr_bpm', { by: 'activity_date' }).then(r => [r ? `${r.resting_hr_bpm} bpm` : '–', r?.activity_date]));
  chip('waist', 'Weight', null, () => latest('body_measurements', 'measured_at,weight_lb', 'weight_lb', { by: 'measured_at' }).then(r => [r ? `${Number(r.weight_lb)} lb` : '–', r && dayOf(r.measured_at)]));
  chip('feet', 'Steps', '#/body/daily', () => latest('daily_activity', 'activity_date,steps', 'steps', { by: 'activity_date' }).then(r => [n0(r?.steps), r?.activity_date]));
}

// ───────────── muscles: window, the picked one, the list (what needs work first) ─────────────
function drawMuscles(box, figure) {
  const today = localToday();
  Promise.all([
    select('workout_sets', { select: 'id,workout_id,performed_on,is_warmup,exercise:exercises(name,primary_muscle,secondary_muscles)', order: 'performed_on.desc,id.desc', limit: 1000 }),
    select('workouts', { select: 'id,activity_type,started_at:start_time', start_time: `gte.${daysAgo(90)}`, order: 'start_time.desc' })
  ]).then(([{ data: sets }, { data: workouts }]) => {
    let days = bestWindow(sets, today), selected = null;
    const windows = h('div.vehicle-pick', { role: 'group', 'aria-label': 'Period' }), note = h('p.muted.small'), detail = h('div.muscle-detail', { 'aria-live': 'polite' }), list = h('ul.muscle-list');
    const draw = () => {
      const work = muscleWork(sets, today, days), steps = tokens(...RAMP);
      clear(windows, WINDOWS.map(d => h('button.size-opt', { type: 'button', 'aria-pressed': String(d === days), onClick: () => { days = d; draw(); windows.querySelector('[aria-pressed=true]').focus(); } }, `${d} days`)));
      const missing = unlogged(workouts, sets, today, days, dayOf), any = work.some(m => m.heat > 0);
      note.textContent = [any ? null : `No sets logged in the last ${days} days, so nothing is coloured.`,
        missing ? `${plural(missing, 'strength workout')} from the watch ${missing === 1 ? 'has' : 'have'} no sets logged. The watch doesn’t record which muscles you used.` : null].filter(Boolean).join(' ');
      note.hidden = !note.textContent;
      drawDetail(detail, work.find(m => m.key === selected), days);
      clear(list, needsWork(work).map(m => {
        const dot = h('span.muscle-dot', { style: { '--c': ramp(steps, m.heat) } });
        return h('li', h('button.muscle-row', { type: 'button', 'data-muscle': m.key, 'aria-pressed': String(m.key === selected), onClick: () => choose(m.key === selected ? null : m.key, true) },
          dot, h('span.muscle-name', m.label), h('span.muscle-when', m.since == null ? 'Never logged' : ago(m.since))));
      }));
      figure.paint(new Map(work.map(m => [m.key, m.heat])), selected);
    };
    const choose = (key, fromList) => {
      selected = key; draw();
      if (fromList) { list.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true }); if (key) figure.face(MUSCLES.find(m => m.key === key).side); }
    };
    figure.onPick(key => choose(key, false));
    figure.onTheme(() => { const steps = tokens(...RAMP); for (const m of muscleWork(sets, today, days)) list.querySelector(`[data-muscle=${m.key}] .muscle-dot`)?.style.setProperty('--c', ramp(steps, m.heat)); });
    clear(box, h('h3', 'Muscles worked'), detail, windows,   // the picked muscle first: on the iPhone it shows right under the body
      h('div.muscle-legend', h('span', 'None'), h('span.muscle-ramp', { 'aria-hidden': 'true' }), h('span', '8+ sets, recent')), note, h('h4.muscle-sub', 'Needs work first'), list);
    draw();
  }).catch(failed(box, 'your workouts'));
}

function drawDetail(box, m, days) {
  if (!m) return clear(box, h('p.muted', 'Tap a muscle to see its last workout.'));
  const work = [m.main ? plural(m.main, 'set') : null, m.helped ? `${plural(m.helped, 'set')} as a helper` : null].filter(Boolean).join(', ');
  clear(box, h('h4', m.label),
    h('p', m.lastOn ? `Last worked ${short(m.lastOn)}, ${ago(m.since)}.` : 'Never logged.', ' ', h('span.muted', `Last ${days} days: ${work || 'no sets'}.`)),
    m.exercises.length ? h('ul.muscle-ex', m.exercises.map(x => h('li', h('span', x.name), h('span.muted', `${plural(x.sets, 'set')}${x.helped ? ', helper' : ''}`)))) : null);
}

// ───────────── trends ─────────────
function drawTrends(box) {
  Promise.all([
    select('daily_activity', { select: 'on_date:activity_date,steps,active_energy_kcal,resting_hr_bpm,hrv_ms', activity_date: `gte.${daysAgo(89)}`, order: 'activity_date.asc' }),
    select('sleep_nights', { select: 'night_of:sleep_date,asleep_min', order: 'sleep_date.desc', limit: 14 }),
    select('workouts', { select: 'id,activity_type,started_at:start_time,duration_s:duration_seconds', order: 'start_time.desc', limit: 60 })
  ]).then(([{ data: daily }, { data: sleep }, { data: wk }]) => {
    const d30 = lastDays(30), d90 = lastDays(90), byDay = new Map(daily.map(d => [d.on_date, d]));
    const week = d30.slice(-7).map(d => byDay.get(d)?.steps), have = week.filter(x => x != null).length;
    const last = key => byDay.get([...d90].reverse().find(d => byDay.get(d)?.[key] != null));
    const hrv = last('hrv_ms'), kcal = last('active_energy_kcal'), recent = wk.filter(w => dayOf(w.started_at) >= d30[0]);
    const trend = (title, key, color) => { const n = daily.filter(d => d[key] != null).length;
      return n ? line(title, d90.map((d, i) => ({ label: date(d), value: byDay.get(d)?.[key] ?? null, tick: dayTick(d, 21, i, 90) })), { fmt: v => String(Math.round(v)), ...(color ? { color } : {}) })
        : [h('h3', title), h('p.muted', 'No readings in the last 90 days. They need the Apple Watch.')]; };
    clear(box,
      kpis([{ label: 'Steps, 7-day average', value: n0(avg(week)), sub: have < 7 ? `${have} of 7 days have data` : null },
        { label: 'Active energy', value: kcal ? `${n0(kcal.active_energy_kcal)} kcal` : '–', sub: kcal ? short(kcal.on_date) : 'needs the watch' },
        { label: 'HRV', value: hrv ? `${n0(hrv.hrv_ms)} ms` : '–', sub: hrv ? short(hrv.on_date) : 'needs the watch' },
        { label: 'Workouts, 30 days', value: String(recent.length), sub: recent.length ? hm(recent.reduce((s, w) => s + Number(w.duration_s || 0), 0) / 60) : wk[0] ? `last one ${short(dayOf(wk[0].started_at))}` : null }]),
      h('div.dash-grid',
        card(null, bars('Steps, last 30 days', d30.map((d, i) => ({ label: date(d), value: byDay.get(d)?.steps ?? 0, tick: dayTick(d, 7, i, 30) })), { fmt: n0 })),
        card(null, trend('Resting heart rate, last 90 days', 'resting_hr_bpm')),
        card(null, trend('HRV (ms), last 90 days', 'hrv_ms', 'var(--chart-3)')),
        card(null, sleepChart(sleep)),
        card('Latest workouts', wk.length ? h('ul.mini-list', wk.slice(0, 6).map(w => h('li', h('a', { href: `#/body/workouts/workout:${w.id}` },
          h('span.mini-title', (w.activity_type || 'Workout').replace(/_/g, ' ')), h('span.mini-sub', `${short(dayOf(w.started_at))} · ${hm(Number(w.duration_s || 0) / 60)}`))))) : h('p.muted', 'Nothing yet.'))));
  }).catch(failed(box, 'your trends'));
}

// sleep = the latest nights, newest first. Samuel doesn't wear the watch at night, so an empty fortnight says so instead of drawing nothing.
function sleepChart(sleep) {
  const nights = lastDays(14), by = new Map(sleep.map(s => [s.night_of, s.asleep_min]));
  if (!nights.some(n => by.get(n))) return [h('h3', 'Sleep, last 14 nights'), h('p.muted', 'No sleep recorded. It needs the Apple Watch on at night.', sleep[0] ? ` Last night recorded: ${date(sleep[0].night_of)}.` : '')];
  return bars('Sleep, last 14 nights (hours asleep)', nights.map((d, i) => ({ label: `Night of ${date(d)}`, value: (by.get(d) || 0) / 60, tick: dayTick(d, 2, i, nights.length) })),
    { fmt: v => hm(v * 60), goal: 8, color: 'var(--chart-3)' });
}

// Above the Sleep table: the last 14 nights.
export function sleepAbove() {
  const box = h('div.above', h('p.muted', 'Loading…'));
  select('sleep_nights', { select: 'night_of:sleep_date,asleep_min,deep_min,rem_min', order: 'sleep_date.desc', limit: 14 }).then(({ data }) => {
    const from = lastDays(14)[0], recent = data.filter(s => s.night_of >= from);
    clear(box, recent.length ? h('div.above-grid', sleepChart(data),
      kpis([['Average asleep', 'asleep_min'], ['Average deep', 'deep_min'], ['Average REM', 'rem_min']].map(([label, k]) => ({ label, value: hm(avg(recent.map(s => s[k]))) || '–' })))) : sleepChart(data));
  }).catch(() => box.remove());
  return box;
}
