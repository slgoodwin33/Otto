// Small SVG charts for the Overview dashboards. No library: bars, a line and horizontal bars.
// Every chart is role="img" with a summary label, plus a visually hidden table of its values
// so a screen reader gets the numbers too.
import { h } from '../util.js';

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  kids.flat().forEach(k => k != null && el.append(k instanceof Node ? k : document.createTextNode(String(k))));
  return el;
}

function srTable(title, points, fmt) {
  return h('table.sr-only', h('caption', title),
    h('tbody', points.map(p => h('tr', h('th', { scope: 'row' }, p.label), h('td', fmt(p.value))))));
}

// Vertical bars: points = [{ label, value, tick? }], tick = short x-axis label (shown for some bars).
export function bars(title, points, { fmt = v => String(v), height = 120, color = 'var(--chart-1)', goal = null, summary } = {}) {
  const W = Math.max(points.length * 18, 240), H = height, padB = 18, padT = 14;
  const max = Math.max(1, goal || 0, ...points.map(p => Math.abs(p.value || 0)));
  const bw = W / Math.max(points.length, 1);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'chart-svg', 'aria-hidden': 'true' });
  svg.append(s('line', { x1: 0, x2: W, y1: H - padB, y2: H - padB, class: 'chart-axis' }));
  if (goal) {
    const gy = H - padB - (goal / max) * (H - padB - padT);
    svg.append(s('line', { x1: 0, x2: W, y1: gy, y2: gy, class: 'chart-goal' }));
  }
  points.forEach((p, i) => {
    const v = Math.abs(p.value || 0);
    const bh = (v / max) * (H - padB - padT);
    svg.append(s('rect', { x: i * bw + bw * 0.18, y: H - padB - bh, width: bw * 0.64, height: Math.max(bh, v ? 1 : 0), rx: 2,
      fill: p.color || color }, s('title', `${p.label}: ${fmt(p.value)}`)));
  });
  const ticks = h('div.chart-ticks', points.map(p => h('span', p.tick ?? '')));
  return h('figure.chart', { role: 'img', 'aria-label': summary || title },
    h('figcaption.chart-title', title), svg, ticks, srTable(title, points, fmt));
}

// A line over time: points = [{ label, value, tick? }]; gaps (null values) break the line.
export function line(title, points, { fmt = v => String(v), height = 110, color = 'var(--chart-2)', summary } = {}) {
  const W = 300, H = height, padB = 18, padT = 12;
  const vals = points.map(p => p.value).filter(v => v != null);
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const x = i => (points.length < 2 ? W / 2 : (i / (points.length - 1)) * (W - 8) + 4);
  const y = v => H - padB - ((v - min) / span) * (H - padB - padT);
  let d = '';
  points.forEach((p, i) => { if (p.value == null) return; d += `${d && points[i - 1]?.value != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
    if (points[i - 1]?.value == null && points[i + 1]?.value == null) d += 'h0'; });   // a reading with none beside it: a dot
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'chart-svg', 'aria-hidden': 'true' },
    s('line', { x1: 0, x2: W, y1: H - padB, y2: H - padB, class: 'chart-axis' }),
    vals.length ? s('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }) : null);
  const ticks = h('div.chart-ticks', points.map(p => h('span', p.tick ?? '')));
  return h('figure.chart', { role: 'img', 'aria-label': summary || title },
    h('figcaption.chart-title', title, vals.length ? h('span.chart-range', ` ${fmt(min)} – ${fmt(max)}`) : null),
    svg, ticks, srTable(title, points.filter(p => p.value != null), fmt));
}

// Two bars per period (e.g. money in vs out): points = [{ label, a, b, tick? }], series = [{ name, color }, { name, color }].
export function pairs(title, points, series, { fmt = v => String(v), height = 130, summary } = {}) {
  const W = Math.max(points.length * 26, 240), H = height, padB = 18, padT = 12;
  const max = Math.max(1, ...points.flatMap(p => [Math.abs(p.a || 0), Math.abs(p.b || 0)]));
  const bw = W / Math.max(points.length, 1), one = bw * 0.34;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'chart-svg', 'aria-hidden': 'true' },
    s('line', { x1: 0, x2: W, y1: H - padB, y2: H - padB, class: 'chart-axis' }));
  points.forEach((p, i) => ['a', 'b'].forEach((k, j) => {
    const v = Math.abs(p[k] || 0), bh = (v / max) * (H - padB - padT);
    svg.append(s('rect', { x: i * bw + bw * 0.14 + j * (one + bw * 0.04), y: H - padB - bh, width: one, height: Math.max(bh, v ? 1 : 0), rx: 2,
      fill: series[j].color }, s('title', `${p.label}, ${series[j].name}: ${fmt(p[k] || 0)}`)));
  }));
  const ticks = h('div.chart-ticks', points.map(p => h('span', p.tick ?? '')));
  const legend = h('div.chart-legend', { 'aria-hidden': 'true' }, series.map(x => h('span', h('i', { style: { background: x.color } }), x.name)));
  const table = h('table.sr-only', h('caption', title),
    h('thead', h('tr', h('th', { scope: 'col' }, 'Period'), series.map(x => h('th', { scope: 'col' }, x.name)))),
    h('tbody', points.map(p => h('tr', h('th', { scope: 'row' }, p.label), h('td', fmt(p.a || 0)), h('td', fmt(p.b || 0))))));
  return h('figure.chart', { role: 'img', 'aria-label': summary || title }, h('figcaption.chart-title', title), legend, svg, ticks, table);
}

// Running totals, this month against last: two arrays of values by day (null = not there yet). Move over it to read a day.
export function pace(title, cur, prev, names, { fmt = v => String(v), height = 130, color = 'var(--chart-1)' } = {}) {
  const n = Math.max(cur.length, prev.length), W = 300, H = height, padB = 6, padT = 8;
  const max = Math.max(1, ...cur, ...prev);
  const x = i => (i / Math.max(1, n - 1)) * (W - 4) + 2, y = v => H - padB - (v / max) * (H - padB - padT);
  const path = v => v.map((p, i) => (p == null ? '' : `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p).toFixed(1)}`)).join('');
  const rule = s('line', { y1: 0, y2: H - padB, class: 'chart-goal', visibility: 'hidden' });
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'chart-svg', 'aria-hidden': 'true' },
    s('line', { x1: 0, x2: W, y1: H - padB, y2: H - padB, class: 'chart-axis' }), rule,
    s('path', { d: path(prev), fill: 'none', stroke: 'var(--border-control)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }),
    s('path', { d: path(cur), fill: 'none', stroke: color, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }));
  const now = Math.max(0, cur.filter(v => v != null).length - 1);
  const vals = [h('span'), h('span')];
  const read = i => { vals[0].textContent = `${names[0]} ${cur[i] == null ? '–' : fmt(cur[i])}`; vals[1].textContent = `${names[1]} ${prev[i] == null ? '–' : fmt(prev[i])}`; day.textContent = `by day ${i + 1}`; };
  const day = h('span');
  read(now);
  const at = e => { const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))));
    rule.setAttribute('x1', x(i)); rule.setAttribute('x2', x(i)); rule.setAttribute('visibility', 'visible'); read(i); };
  svg.addEventListener('pointermove', at); svg.addEventListener('pointerdown', at);
  svg.addEventListener('pointerleave', () => { rule.setAttribute('visibility', 'hidden'); read(now); });
  const ticks = h('div.chart-ticks', Array.from({ length: n }, (_, i) => h('span', i % 7 === 0 ? String(i + 1) : '')));
  return h('figure.chart', { role: 'img', 'aria-label': `${title}: ${names[0]} ${fmt(cur[now] || 0)}, ${names[1]} ${fmt(prev[now] || 0)} by day ${now + 1}` },
    h('figcaption.chart-title', title),
    h('div.chart-legend', { 'aria-hidden': 'true' }, h('span', h('i', { style: { background: color } }), vals[0]), h('span', h('i', { style: { background: 'var(--border-control)' } }), vals[1]), day),
    svg, ticks, h('table.sr-only', h('caption', title), h('thead', h('tr', ['Day', ...names].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', Array.from({ length: n }, (_, i) => h('tr', h('th', { scope: 'row' }, String(i + 1)), h('td', cur[i] == null ? '' : fmt(cur[i])), h('td', prev[i] == null ? '' : fmt(prev[i])))))));
}

// Horizontal bars for categories: rows = [{ label, value }], biggest first. Clickable when onPick is given.
export function hbars(title, rows, { fmt = v => String(v), color = 'var(--chart-1)', onPick, max: n = 8 } = {}) {
  const list = rows.slice(0, n);
  const max = Math.max(1, ...list.map(r => Math.abs(r.value || 0)));
  return h('figure.chart.hbars', { 'aria-label': title },
    h('figcaption.chart-title', title),
    list.length ? h('ul.hbar-list', list.map(r => {
      const inner = [h('span.hbar-label', r.label), h('span.hbar-val', fmt(r.value)),
        h('span.hbar-track', { 'aria-hidden': 'true' }, h('span.hbar-fill', { style: { width: `${(Math.abs(r.value || 0) / max) * 100}%`, background: r.color || color } }))];
      return h('li', onPick ? h('button.hbar', { type: 'button', onClick: () => onPick(r) }, inner) : h('div.hbar', inner));
    })) : h('p.muted.chart-empty', 'Nothing yet.'));
}

// Key numbers: items = [{ label, value, sub?, tone? }]
export function kpis(items) {
  return h('div.kpis', items.map(k => h('div.kpi', { class: k.tone ? `kpi ${k.tone}` : 'kpi' },
    h('span.kpi-label', k.label), h('span.kpi-value', k.value ?? '–'), k.sub ? h('span.kpi-sub', k.sub) : null)));
}

// Day helpers for charts.
export function lastDays(n, end = new Date()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(end); d.setDate(d.getDate() - i); out.push(d.toLocaleDateString('en-CA')); }
  return out;
}
export const dayTick = (iso, every = 7, i = 0, n = 0) =>
  (i % every === 0 || (i === n - 1 && (n - 1) % every > every / 2)) ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }) : '';
