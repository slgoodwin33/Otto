// Draws a record layout (js/layouts.js) as sections of label / value rows, each section with Edit (a readonly section has none).
// ctx = { asset, vehicle, electronics, instrument, clothing, task }: the rows the paths read from (null = no row yet).
// Save writes only what changed, to the row each field lives in; a side-table row that doesn't exist yet is created then.
import { h, clear, humanize, toast, icon, money } from '../util.js';
import { update, insert, select, downloadBlob, uploadFile } from '../api.js';
import { shrink } from '../image.js';
import { TABLES, resolveLayout, setFieldDefs } from '../layouts.js';
import { ENTITIES, routeFor } from '../modules.js';
import { evaluate } from '../calc.js';
import { loadLibraries, valuesOf, labelOf } from '../libraries.js';

// Linked-record fields (type record) hold the id of another record; options.target says which kind. These kinds can be linked to:
export const LINKABLE = ['asset', 'person', 'place', 'project', 'task', 'document', 'trip', 'account', 'card', 'subscription', 'recipe', 'food', 'course', 'zone', 'listing'];
const titleCols = e => [...new Set(['id', e.title, e.fallbackTitle].filter(Boolean))].join(',');
const titleOfRow = (e, r) => String(r[e.title] ?? (e.fallbackTitle ? r[e.fallbackTitle] : null) ?? `#${r.id}`).replace(/_/g, ' ');
const choices = new Map();   // target → Promise of [{ id, title }] (read once per panel load)
export function linkChoices(target, force = false) {
  const e = ENTITIES[target];
  if (!e) return Promise.resolve([]);
  if (!choices.has(target) || force) choices.set(target, select(e.table, { select: titleCols(e), order: `${e.title}.asc`, limit: 1000 })
    .then(({ data }) => (data || []).map(r => ({ id: r.id, title: titleOfRow(e, r) }))).catch(err => { choices.delete(target); throw err; }));
  return choices.get(target);
}
function linkShown(f, v) {
  const e = ENTITIES[f.target], href = e ? routeFor(f.target, v) : null;
  const el = href ? h('a.lv-rec', { href }, `${e.label || humanize(f.target)} #${v}`) : h('span', String(v));
  if (e) linkChoices(f.target).then(list => { const r = list.find(x => String(x.id) === String(v)); el.textContent = r ? r.title : `${e.label || humanize(f.target)} #${v} (not found)`; }).catch(() => {});
  return el;
}
// a calculated field: worked out from the record's other fields each time it is shown, never stored
export const calcValue = (f, ctx) => (f.formula && ctx ? evaluate(f.formula, k => read(ctx, k)) : null);

// The field definitions (table `fields`), read once; without it (offline, or before the table existed) the code layouts stand in.
let fieldsLoad = null;
export function loadFieldDefs(force = false) {
  if (!fieldsLoad || force) fieldsLoad = Promise.all([select('fields', { select: 'key,label,type,unit,digits,options,hidden,library_id', order: 'sort.asc' }), loadLibraries(force)])
    .then(([{ data }]) => { setFieldDefs(data); return data || []; }).catch(e => { console.warn('fields', e.message); fieldsLoad = null; return []; });
  return fieldsLoad;
}

const dig = (o, parts) => parts.reduce((a, k) => (a == null ? a : a[k]), o);
const split = path => { const [src, col, ...rest] = path.split('.'); return { src, col, rest }; };
export const read = (ctx, path) => { const { src, col, rest } = split(path); return dig(ctx[src], [col, ...rest]); };
const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length);
const NUM = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

// Photo fields: the file is in the private "closet" bucket (like the asset photo); the field holds its path.
// Location fields hold { lat, lng } (WGS 84).
const fmtLoc = v => `${Number(v.lat).toFixed(5)}, ${Number(v.lng).toFixed(5)}`;
export const isLoc = v => v && typeof v === 'object' && Number.isFinite(Number(v.lat)) && Number.isFinite(Number(v.lng));
function thumb(path, label) {
  const img = h('img.lv-photo', { alt: label, loading: 'lazy' });
  downloadBlob('closet', path).then(b => { img.src = URL.createObjectURL(b); }).catch(() => img.replaceWith(h('span.lv-empty', 'Photo not found')));
  return img;
}
export function parseLoc(raw) {
  const m = String(raw).trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) throw new Error('Type the place as latitude, longitude (e.g. 42.5584, -70.8800)');
  const lat = Number(m[1]), lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('Latitude goes up to 90 and longitude up to 180');
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

function shown(f, v, ctx) {
  if (f.type === 'calc') { v = calcValue(f, ctx); if (v != null && f.digits == null) v = Math.round(v * 100) / 100; }
  if (empty(v)) return h('span.lv-empty', '—');
  if (f.type === 'record') return linkShown(f, v);
  if (f.type === 'photo') return typeof v === 'string' ? thumb(v, f.label) : h('span.lv-empty', '—');
  if (f.type === 'location') return isLoc(v) ? fmtLoc(v) : String(v);
  if (f.type === 'bool') return v ? 'Yes' : 'No';
  if (f.type === 'choice') return humanize(String(v).replace(/_/g, ' '));
  if (f.type === 'lookup') return labelOf(f.library, v);
  if (f.type === 'datetime') { const d = new Date(v); return isNaN(d) ? String(v) : d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  if (f.type === 'usd') return money(Math.round(Number(v) * 100));
  if (f.type === 'cents') return money(Number(v));
  if (f.type === 'date') { const d = new Date(`${v}T12:00:00`); return isNaN(d) ? String(v) : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); }
  if (f.type === 'list') return h('ul.lv-list', v.map(x => h('li', String(x))));
  if (f.type === 'records') return h('ul.lv-records', v.map(r => h('li', (f.cols || []).map(([k, l], i) => r[k] == null ? null : h(i ? 'span.lv-sub' : 'strong', i ? `${l}: ${r[k]}` : String(r[k]))))));
  const n = (f.type === 'int' || f.type === 'num' || f.type === 'calc') && typeof v === 'number'
    ? (f.digits != null ? v.toLocaleString(undefined, { minimumFractionDigits: f.digits, maximumFractionDigits: Math.max(2, f.digits) }) : NUM.format(v)) : String(v);
  return f.unit ? `${n} ${f.unit}` : n;
}

// one input per field type; records and lists are edited one per line
const SEP = ' · ';
function input(f, v, id) {
  if (f.type === 'record') {
    const sel = h('select', { id }, h('option', { value: '' }, '—'), v != null && v !== '' ? h('option', { value: String(v), selected: true }, `#${v}`) : null);
    linkChoices(f.target).then(list => {
      const keep = sel.value;
      clear(sel, h('option', { value: '' }, '—'), list.map(r => h('option', { value: String(r.id), selected: String(r.id) === keep }, r.title)));
      if (keep && !list.some(r => String(r.id) === keep)) sel.append(h('option', { value: keep, selected: true }, `#${keep} (not found)`));
    }).catch(() => {});
    return sel;
  }
  if (f.type === 'choice') return h('select', { id }, [h('option', { value: '' }, '—'),
    ...[...new Set([...(f.values || []), ...(v != null && v !== '' ? [String(v)] : [])])].map(k => h('option', { value: k, selected: String(v ?? '') === k }, humanize(k.replace(/_/g, ' '))))]);
  if (f.type === 'lookup') {   // the library's active values; a retired one still shows while it's the value
    const vals = valuesOf(f.library, { all: true }).filter(x => x.active || x.code === String(v ?? ''));
    return h('select', { id }, h('option', { value: '' }, '—'), vals.map(x => h('option', { value: x.code, selected: x.code === String(v ?? '') }, x.active ? x.label : `${x.label} (retired)`)));
  }
  if (f.type === 'datetime') {
    const d = v ? new Date(v) : null, pad = n => String(n).padStart(2, '0');
    const local = d && !isNaN(d) ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
    return h('input', { id, type: 'datetime-local', value: local });
  }
  if (f.type === 'bool') return h('select', { id }, [['', '—'], ['true', 'Yes'], ['false', 'No']].map(([k, l]) => h('option', { value: k, selected: String(v ?? '') === k }, l)));
  if (f.type === 'note') return h('textarea', { id, rows: 3 }, v ?? '');
  if (f.type === 'photo') return h('span.muted', { id }, typeof v === 'string' ? 'Change the photo with its button in the panel.' : 'Add the photo with its button in the panel.');
  if (f.type === 'location') return h('input', { id, type: 'text', inputmode: 'decimal', value: isLoc(v) ? fmtLoc(v) : '', placeholder: 'latitude, longitude', autocomplete: 'off' });
  if (f.type === 'list' || f.type === 'records') {
    const lines = (v || []).map(x => f.type === 'list' ? String(x) : (f.cols || []).map(([k]) => x[k] ?? '').join(SEP));
    return h('textarea', { id, rows: Math.max(3, lines.length + 1) }, lines.join('\n'));
  }
  const money_ = f.type === 'usd' || f.type === 'cents', num = money_ || f.type === 'int' || f.type === 'num' || f.type === 'year';
  const shownV = f.type === 'cents' && v != null && v !== '' ? (Number(v) / 100).toFixed(2) : v ?? '';
  const kind = f.type === 'date' ? 'date' : num ? 'number' : f.type === 'url' ? 'url' : f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text';
  return h('input', { id, type: kind, step: f.type === 'num' ? 'any' : money_ ? '0.01' : num ? '1' : null,
    inputmode: num ? 'decimal' : null, value: shownV, autocomplete: 'off' });
}
function parse(f, el, old) {
  if (f.type === 'record') { const x = el.value; return x === '' ? null : /^\d+$/.test(x) ? Number(x) : x; }
  if (f.type === 'photo') return old;   // photos change with their own button, never by typing
  const raw = el.value.trim();
  if (f.type === 'bool') return raw === '' ? null : raw === 'true';
  if (f.type === 'choice' || f.type === 'lookup') return raw || null;
  if (f.type === 'datetime') { if (!raw) return null; const d = new Date(raw); if (isNaN(d)) throw new Error(`${f.label}: that isn't a date and time`); return d.toISOString(); }
  if (f.type === 'email' && raw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) throw new Error(`${f.label}: that isn't an email address`);
  if (f.type === 'url' && raw && !/^https?:\/\/\S+$/i.test(raw)) throw new Error(`${f.label}: start the address with https://`);
  if (f.type === 'list') { const l = raw.split('\n').map(s => s.trim()).filter(Boolean); return l.length ? l : null; }
  if (f.type === 'records') {
    const l = raw.split('\n').map(s => s.trim()).filter(Boolean).map(line => {
      const parts = line.split(SEP.trim()).map(s => s.trim()), r = {};
      (f.cols || []).forEach(([k], i) => { if (parts[i]) r[k] = parts[i]; });
      return r;
    });
    return l.length ? l : null;
  }
  if (raw === '') return null;
  if (f.type === 'location') return parseLoc(raw);
  if (['int', 'num', 'year', 'usd', 'cents'].includes(f.type)) {
    const n = Number(raw.replace(/[$,]/g, ''));
    if (!Number.isFinite(n)) throw new Error(`${f.label} must be a number`);
    return f.type === 'cents' ? Math.round(n * 100) : f.type === 'int' || f.type === 'year' ? Math.round(n) : n;
  }
  if (typeof old === 'number' && Number.isFinite(Number(raw))) return Number(raw);   // "Other specs": keep numbers numbers
  return raw;
}

// value changes → { asset: patch, vehicle: patch } (JSON columns are rewritten whole, with only the changed keys different)
function patches(ctx, changes) {
  const out = {};
  for (const [path, v] of changes) {
    const { src, col, rest } = split(path);
    const p = out[src] ||= {};
    if (!rest.length) { p[col] = v; continue; }
    const obj = p[col] ||= structuredClone(ctx[src]?.[col] || {});
    let o = obj;
    rest.slice(0, -1).forEach(k => { o = (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) ? o[k] : (o[k] = {}); });
    if (v == null) delete o[rest.at(-1)]; else o[rest.at(-1)] = v;
  }
  return out;
}

// stored JSON leaves no field names → an "Other …" section (vehicle / electronics specs, a task's details)
function others(ctx, layout, src, col) {
  const named = new Set(layout.sections.flatMap(s => s.fields.map(f => f.path)));
  const out = [];
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o || {})) {
      const p = `${path}.${k}`;
      if (named.has(p)) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, p);
      else out.push({ path: p, label: humanize(p.split('.').slice(2).join(' › ').replace(/_/g, ' ')), type: Array.isArray(v) ? 'list' : typeof v === 'boolean' ? 'bool' : 'text' });
    }
  };
  walk(ctx[src]?.[col], `${src}.${col}`);
  return out;
}

const SIDE_KEYS = new Set(['vehicle', 'electronics', 'instrument', 'clothing']);
// Save value changes ([path, value]) to the rows they live in: only what changed; a side-table row is made on its first save.
// tables: source → table (default: assets, todos and the side tables). The ctx rows are updated in place.
export async function saveChanges(ctx, changes, tables = TABLES) {
  const p = patches(ctx, changes);
  for (const [src, patch] of Object.entries(p)) {
    if (!ctx[src]?.id && SIDE_KEYS.has(src) && ctx.asset?.id) {   // first save into this class's side table: make its row
      ctx[src] = await insert(tables[src], { asset_id: ctx.asset.id, ...patch }).catch(err => {
        throw new Error(/deprecated/i.test(err.message) ? 'a new vehicle record can’t be made yet (asset_vehicles still refuses new rows)' : err.message); })
        || { asset_id: ctx.asset.id, ...patch };
      continue;
    }
    if (!ctx[src]?.id) throw new Error(`no ${tables[src] || src} row to save into`);
    const saved = await update(tables[src], ctx[src].id, patch);
    Object.assign(ctx[src], saved || patch);
  }
  return p;
}

// Edit in place (Samuel, Dec 26: "edit fields directly from the side panel"): tap a value → the input its type calls for, right
// there. Enter or leaving the field saves, Esc cancels; a failed save puts the value back and says why. Lists and records open
// their section's form instead (several lines). done(saved) redraws.
let iseq = 0;
export function editInPlace(dd, f, ctx, { tables = TABLES, done } = {}) {
  const old = read(ctx, f.path), id = `ip${++iseq}`;
  const el = input(f, old, id);
  el.setAttribute('aria-label', f.label);
  const msg = h('span.ip-msg', { role: 'alert' });
  let busy = false, finished = false;
  const finish = saved => { if (finished) return; finished = true; dd.classList.remove('saving'); done?.(saved); };
  const commit = async () => {
    if (busy || finished) return;
    let v;
    try { v = parse(f, el, old); } catch (err) { msg.textContent = err.message; el.focus(); return; }
    if (JSON.stringify(v ?? null) === JSON.stringify(old ?? null)) return finish(false);
    busy = true; dd.classList.add('saving');
    try { await saveChanges(ctx, [[f.path, v]], tables); toast(`${f.label} saved`); finish(true); }
    catch (err) { busy = false; dd.classList.remove('saving'); toast(`${f.label} not saved: ${err.message}`, { error: true }); finish(false); }
  };
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    else if (e.key === 'Enter' && el.tagName !== 'TEXTAREA') { e.preventDefault(); commit(); }
  });
  el.addEventListener('blur', () => setTimeout(() => { if (!el.isConnected || document.activeElement === el) return; commit(); }, 0));
  if (el.tagName === 'SELECT') el.addEventListener('change', commit);
  clear(dd, h('span.ip-edit', el, msg));
  el.focus();
  if (el.select && el.type !== 'date' && el.type !== 'number') el.select();
}
const MULTI = new Set(['list', 'records']);

// "Here": the phone's location, if he allows it, saved into a location field
function here(f, ctx, dd, after, tables = TABLES) {
  if (!navigator.geolocation) return toast('This device can’t share its location', { error: true });
  dd.classList.add('saving');
  navigator.geolocation.getCurrentPosition(async p => {
    try { await saveChanges(ctx, [[f.path, { lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 }]], tables); toast(`${f.label} saved`); after(); }
    catch (e) { toast(`${f.label} not saved: ${e.message}`, { error: true }); }
    dd.classList.remove('saving');
  }, e => { dd.classList.remove('saving'); toast(e.code === 1 ? 'Location is off for Otto: allow it in Settings' : `No location: ${e.message}`, { error: true }); },
  { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}

// a photo field: its picture, and a button to add / change it (old photos are kept in storage, like the asset photo)
function photoField(f, ctx, v, after, tables = TABLES) {
  const { src, col, rest } = split(f.path);
  const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': `Choose a photo for ${f.label}`, onChange: async () => {
    const file = fileIn.files[0]; if (!file) return;
    const id = ctx[src]?.id; if (!id) return toast(`Save the ${src} first`, { error: true });
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const blob = await shrink(file);
      const path = `${src}s/${id}/${[col, ...rest].join('-').replace(/[^\w-]/g, '_')}-${Date.now()}.jpg`;
      await uploadFile('closet', path, blob, 'image/jpeg');
      await saveChanges(ctx, [[f.path, path]], tables);
      toast(`${f.label} saved`); after();
    } catch (e) { toast(`${f.label} not saved: ${e.message}`, { error: true }); btn.disabled = false; btn.textContent = v ? 'Change photo' : 'Add photo'; }
  } });
  const btn = h('button.btn.ghost.sm', { type: 'button', 'aria-label': `${v ? 'Change' : 'Add'} the photo for ${f.label}`, onClick: () => fileIn.click() }, icon('camera', 14), v ? 'Change photo' : 'Add photo');
  return h('span.lv-photo-field', typeof v === 'string' ? thumb(v, f.label) : null, btn, fileIn);
}
const LINK = { url: v => v, email: v => `mailto:${v}`, phone: v => `tel:${String(v).replace(/[^\d+]/g, '')}` };
// a value that can be tapped to edit it
export function editableValue(f, ctx, opts = {}) {
  const dd = h('dd');
  const go = () => MULTI.has(f.type) && opts.openForm ? opts.openForm() : editInPlace(dd, f, ctx, { ...opts, done: saved => { draw(); if (saved) opts.onSaved?.(); } });
  const draw = () => {
    const v = read(ctx, f.path);
    if (f.type === 'calc') return clear(dd, h('span.lv-calc', { title: `Worked out: ${f.formula || 'no formula yet'}` }, shown(f, v, ctx)));
    if (f.type === 'record' && !empty(v)) return clear(dd, h('span.lv-link', shown(f, v),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': `Change ${f.label}`, title: 'Change', onClick: go }, icon('edit', 14))));
    if (f.type === 'photo') return clear(dd, photoField(f, ctx, v, () => { draw(); opts.onSaved?.(); }, opts.tables));
    if (f.type === 'location') return clear(dd, h('span.lv-loc',
      h('button.lv-value', { type: 'button', 'aria-label': `${f.label}: edit`, title: 'Tap to edit', onClick: go }, shown(f, v)),
      isLoc(v) ? h('a.btn.ghost.sm', { href: '#/map/map', 'aria-label': `Show ${f.label} on the map`, onClick: () => setTimeout(() => import('../map.js').then(M => M.flyTo(Number(v.lng), Number(v.lat), 18)), 150) }, icon('map', 14), 'Map') : null,
      h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Set ${f.label} to where I am`, onClick: () => here(f, ctx, dd, () => { draw(); opts.onSaved?.(); }, opts.tables) }, icon('locate', 14), 'Here')));
    // a link stays a link (tap opens / mails / calls); its own small button edits it
    if (LINK[f.type] && !empty(v)) return clear(dd, h('span.lv-link', h('a', { href: LINK[f.type](v), ...(f.type === 'url' ? { target: '_blank', rel: 'noopener' } : {}) }, String(v)),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': `Edit ${f.label}`, title: 'Edit', onClick: go }, icon('edit', 14))));
    clear(dd, h('button.lv-value', { type: 'button', 'aria-label': `${f.label}: edit`, title: 'Tap to edit', onClick: go }, shown(f, v)));
  };
  draw();
  return dd;
}

const JSON_COLS = [['vehicle', 'specs', 'Other specs'], ['electronics', 'specs', 'Other specs'], ['task', 'details', 'Other details']];
const used = layout => new Set(layout.sections.flatMap(s => s.fields.map(f => f.path.split('.')[0])));
let seq = 0;
// preview: read-only, nothing can be edited (Admin › Layouts shows a real record this way)
export function layoutView(stored, ctx, { onSaved, preview = false } = {}) {
  const layout = resolveLayout(stored);
  const srcs = used(layout);
  const extra = JSON_COLS.filter(([src]) => (srcs.has(src) || src === 'task') && ctx[src]).map(([src, col, title]) => ({ title, fields: others(ctx, layout, src, col) })).filter(s => s.fields.length);
  // a read-only section about a row that isn't there (no car on this task) is left out
  const sections = [...layout.sections.filter(s => !s.readonly || s.fields.some(f => ctx[split(f.path).src])), ...extra];
  const root = h('div.layout-view');
  const section = s => {
    const box = h('section.block.lv-section');
    const view = () => clear(box,
      h('div.lv-head', h('h3', s.title), preview ? null : s.readonly ? h('span.lv-note', 'From its record') :
        h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Edit ${s.title}`, onClick: edit }, icon('edit', 14), 'Edit')),
      h('dl.fields', s.fields.flatMap(f => [h('dt', f.label), s.readonly || preview ? h('dd', shown(f, read(ctx, f.path), ctx))
        : editableValue(f, ctx, { openForm: edit, onSaved: () => onSaved?.() })])));
    const edit = () => {
      const n = ++seq, els = {}, msg = h('p.form-msg', { role: 'alert' });
      const missing = s.fields.some(f => split(f.path).src === 'vehicle' && !ctx.vehicle);
      const form = h('form.lv-form', { 'aria-label': `Edit ${s.title}`, onSubmit: async e => {
        e.preventDefault();
        try {
          const changes = [];
          for (const f of s.fields) { if (f.type === 'calc' || f.type === 'photo') continue; const old = read(ctx, f.path), v = parse(f, els[f.path], old); if (JSON.stringify(v ?? null) !== JSON.stringify(old ?? null)) changes.push([f.path, v]); }
          if (!changes.length) return view();
          const p = await saveChanges(ctx, changes);
          toast(`${s.title} saved`); view(); onSaved?.(p);
        } catch (err) { msg.textContent = `Not saved: ${err.message}`; }
      } },
        h('div.lv-head', h('h3', s.title)),
        missing ? h('p.muted', 'This vehicle has no vehicle record yet, so these fields can’t be saved.') : null,
        h('div.form-grid', s.fields.map(f => {
          if (f.type === 'calc') return h('div.form-field', h('span.form-label', f.label), h('span.lv-calc', shown(f, null, ctx)), h('span.form-hint', 'Worked out from other fields'));
          const id = `lv${n}-${f.path.replace(/\W/g, '-')}`;
          els[f.path] = input(f, read(ctx, f.path), id);
          const hint = f.type === 'records' ? `One per line: ${(f.cols || []).map(c => c[1]).join(SEP)}` : f.type === 'list' ? 'One per line'
            : f.type === 'usd' || f.type === 'cents' ? 'In dollars' : f.unit ? `In ${f.unit}` : null;
          return h(`div.form-field${f.type === 'list' || f.type === 'records' ? '.wide' : ''}`, h('label.form-label', { for: id }, f.label), els[f.path], hint ? h('span.form-hint', hint) : null);
        })),
        msg, h('div.row-actions', h('button.btn.primary', { type: 'submit' }, 'Save'), h('button.btn.ghost', { type: 'button', onClick: view }, 'Cancel')));
      clear(box, form);
      form.querySelector('input, select, textarea')?.focus();
    };
    view();
    return box;
  };
  root.append(...sections.map(section));
  return root;
}
