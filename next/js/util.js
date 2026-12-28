// Small DOM + formatting helpers shared by every screen.
import { TIME_ZONE } from './config.js';

// h('div.cls#id', {attrs}, ...children) — tiny hyperscript.
export function h(tag, attrs, ...children) {
  const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(tag) || [];
  const el = document.createElement(m[1] || 'div');
  (m[2] || '').replace(/([.#])([\w-]+)/g, (_, k, v) => { k === '.' ? el.classList.add(v) : (el.id = v); });
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') for (const [p, val] of Object.entries(v)) { if (p.startsWith('--')) el.style.setProperty(p, val); else el.style[p] = val; }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, kids) {
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export function clear(el, ...children) { el.replaceChildren(); append(el, children); return el; }

const money0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export function money(cents, { sign = false } = {}) {
  if (cents == null || cents === '') return '';
  const s = money0.format(Math.abs(Number(cents)) / 100);
  if (Number(cents) < 0) return '−' + s;
  return (sign && Number(cents) > 0 ? '+' : '') + s;
}
export function date(v, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!v) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T12:00:00') : new Date(v);
  return isNaN(d) ? String(v) : d.toLocaleDateString('en-US', { timeZone: /^\d{4}-\d{2}-\d{2}$/.test(v) ? undefined : TIME_ZONE, ...opts });
}
export function dateTime(v) {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(d) ? String(v) : d.toLocaleString('en-US', { timeZone: TIME_ZONE, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export function localToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date());
}
// a few keys read differently than their column names (Samuel, Dec 28: "Feature class", not "Asset class", everywhere)
const SAID = { asset_class: 'Feature class', asset_class_id: 'Feature class', asset_classes: 'Feature classes' };
export function humanize(key) {
  if (SAID[key]) return SAID[key];
  return String(key).replace(/_cents$|_id$|_on$|_at$/, m => ({ _on: '', _at: '', _cents: '', _id: '' })[m] ?? '')
    .replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
}
export function get(obj, path) {
  return String(path).split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}
export function debounce(fn, ms = 250) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

let toastTimer;
export function toast(msg, { error = false } = {}) {
  let el = document.getElementById('toast');
  if (!el) { el = h('div#toast', { role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  el.textContent = msg; el.classList.toggle('error', error); el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 3500);
}

// Inline SVG icons (stroke = currentColor).
const ICONS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4.3-4.3',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5m5 5H9.5a5.5 5.5 0 0 0 0 11H13',
  shape: 'M4 7l6-3 10 4-2 10-9 2-5-6zM4 7v0',
  // layer groups (Samuel, Dec 27: an icon for every layer group): asset classes, then layer types
  car: 'M5 17h14v-5l-2-5H7l-2 5v5zm0-5h14M7 17v2m10-2v2M8 14.5h.01M16 14.5h.01',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  sofa: 'M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 11a2 2 0 0 1 2 2v2h14v-2a2 2 0 0 1 4 0v5H1v-5a2 2 0 0 1 2-2zm3 7v2m12-2v2',
  laptop: 'M5 5h14v10H5zM2 19h20',
  shirt: 'M8 3 3 6l2 5 3-1v11h8V10l3 1 2-5-5-3a4 4 0 0 1-8 0z',
  ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6a9 9 0 0 1 0 12.8M18.4 5.6a9 9 0 0 0 0 12.8',
  gem: 'M6 3h12l4 6-10 12L2 9l4-6zM2 9h20M12 21 8 9l4-6 4 6-4 12',
  watch: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM9 7.5 10 3h4l1 4.5M9 16.5l1 4.5h4l1-4.5M12 10v2l1.5 1',
  appliance: 'M5 3h14v18H5zM5 8h14M8 5.5h.01M12 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4V7zm0 0 9 4 9-4M12 11v10',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zm0-13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  plane: 'M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
  money: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  doc: 'M14 3H6v18h12V7l-4-4zm0 0v4h4M9 13h6m-6 4h6',
  heart: 'M12 20s-8-4.8-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.2 12 20 12 20z',
  folder: 'M3 6h6l2 2h10v11H3z',
  legend: 'M4 6h.01M4 12h.01M4 18h.01M8 6h12M8 12h12M8 18h12',
  layers: 'm12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5M3 16l9 5 9-5',
  locate: 'M12 2v3m0 14v3M2 12h3m14 0h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  close: 'M6 6l12 12M18 6 6 18',
  table: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v14',
  work: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zm0 0v14m6-12v14',
  chevron: 'm9 6 6 6-6 6',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-9 9h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  pitch: 'M3 18 12 6l9 12M7 18l5-7 5 7',
  compass: 'M12 3l4 9h-8l4-9zM8 12l4 9 4-9',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0',
  expand: 'M4 14v6h6M20 10V4h-6',
  minus: 'M5 12h14',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  dock: 'M3 4h18v16H3zM15 4v16',
  plus: 'M12 5v14M5 12h14',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  style: 'M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.8 1.2-1.7-.4-1 .3-2.3 1.5-2.3H17a4 4 0 0 0 4-4c0-5-4-10-9-10zM7.5 11h.01M10 7h.01M15 7h.01',
  filter: 'M4 5h16l-6 7v6l-4 2v-8z',
  edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  bolt: 'M13 3 5 14h6l-1 7 8-11h-6z',
  more: 'M5 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm7 0a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm7 0a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  up: 'm6 15 6-6 6 6',
  ar: 'M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M12 7l4.5 2.5v5L12 17l-4.5-2.5v-5zM12 12v5M12 12l4.5-2.5M12 12 7.5 9.5',
  columns: 'M4 5h16v14H4zM10 5v14M15 5v14',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01',
  send: 'M4 12 20 4l-6 16-3-7z',
  chat: 'M5 5h14v10H9l-4 4z',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1.5-2-3.5-2.4.6a7 7 0 0 0-1.7-1L14.5 4h-5l-.4 2.6a7 7 0 0 0-1.7 1L5 7 3 10.5 5 12l-2 1.5L5 17l2.4-.6a7 7 0 0 0 1.7 1l.4 2.6h5l.4-2.6a7 7 0 0 0 1.7-1L19 17l2-3.5z'
};
// the icon of a layer group: an asset class by its name, else the layer type (Places, Money, …); imported folders get a folder
export function groupIcon(name = '') {
  const n = String(name).toLowerCase();
  for (const [re, ic] of [[/vehicle|car|truck/, 'car'], [/music|instrument/, 'music'], [/furniture/, 'sofa'], [/electronic|computer/, 'laptop'],
    [/cloth|closet/, 'shirt'], [/sport/, 'ball'], [/jewel/, 'gem'], [/accessor/, 'watch'], [/applian/, 'appliance'], [/^assets?$/, 'box'],
    [/^land$|parcel|boundar|zoning/, 'layers'], [/place|landmark|histor|trail/, 'pin'], [/live|flight/, 'plane'], [/people|contact/, 'people'], [/money|spend|bank/, 'money'], [/plan|calendar/, 'calendar'],
    [/doc/, 'doc'], [/body|health/, 'heart'], [/work|task/, 'work']]) if (re.test(n)) return ic;
  return 'folder';
}
export function icon(name, size = 20) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', ICONS[name] || ''); svg.append(p);
  return svg;
}
