// Attribute table (ArcGIS-style), opened from the bottom for any layer, including record types with no
// location (tasks, bills). Samuel, Dec 20: "the behaviours GIS tables have":
//   • sort: press a column header (ascending → descending → off)
//   • reorder columns: drag a header sideways (or Alt + ← / → on a header); "Columns" shows / hides and orders them
//   • tabs (Dec 21): Tasks and Projects always, then one per layer that is on, to flip between work records and asset tables
//   • drag the top edge to make the table taller or shorter (remembered)
//   • select records: the tick column (header ticks all shown rows), a row tap selects just that row,
//     Shift-tap selects a range; selected records light up yellow on the map
//   • toolbar: N selected · Zoom to selected · Show selected only · Clear · Map extent
//   • open a record: the row's Open button, or double-tap the row (opens in the right panel)
import { h, clear, icon, money, date, dateTime, toast } from '../util.js';
import { amountClass } from './amount.js';
import * as M from '../map.js';
import { SOURCES, titleOf, valueOf, buildQuery, toFeatures } from '../sources.js';
import { routeFor } from '../modules.js';
import { select } from '../api.js';
import { visible as visibleCols, moveKey, dragHeader, columnsButton } from './columns.js';

let current = null;
let unsub = [];
let extentOnly = false, selectedOnly = false;
let sort = null;   // { key, dir }
let selected = new Set();   // record ids (strings) of the current layer
let anchor = null;          // last row picked, for Shift ranges
const LS_TAB = 'otto.next.attrTab', LS_H = 'otto.next.attrH';

// Fixed tabs: every task and every project (not layers: read here, kept while the table is open)
const FIXED = [{ key: 'all:tasks', source: 'tasks', title: 'Tasks', entity: 'task' }, { key: 'all:projects', source: 'projects', title: 'Projects', entity: 'project' }];
const fixedData = new Map();
async function loadFixed(t, drawer, nav) {
  const src = SOURCES[t.source];
  fixedData.set(t.key, null);
  try {
    const { data: rows } = await select(src.table, buildQuery(src, t.source === 'tasks' ? [{ field: 'status', op: 'eq', value: 'open' }] : [], { spatialOnly: false }));
    const fc = src.spatial ? toFeatures(src, rows) : { type: 'FeatureCollection', features: [] };
    fc.rows = rows || []; fixedData.set(t.key, fc);
  } catch (e) { fixedData.set(t.key, { features: [], rows: [], error: e.message }); }
  if (current === t.key) draw(drawer, nav);
}
// A tab: a layer from the catalog, or a fixed one
function tabOf(key) {
  const f = FIXED.find(t => t.key === key);
  if (f) return { ...f, spatial: !!SOURCES[f.source].spatial, fixed: true, data: fixedData.get(key) };
  const l = M.getLayer(key);
  return l ? { key, source: l.source, title: l.title, entity: l.entity, spatial: l.spatial, kind: l.kind, data: M.layerData(key) } : null;
}
const tabs = () => [...FIXED.map(t => t.key), ...M.getCatalog().filter(l => M.isEnabled(l.key)).map(l => l.key)];

export function openAttributeTable(key, nav) {
  if (!key) { let saved = null; try { saved = localStorage.getItem(LS_TAB); } catch { /* ignore */ } key = tabs().find(k => k === saved) || M.getCatalog().find(l => M.isEnabled(l.key))?.key || FIXED[0].key; }
  if (key !== current) { selected = new Set(); anchor = null; selectedOnly = false; sort = null; }
  current = key;
  try { localStorage.setItem(LS_TAB, key); } catch { /* ignore */ }
  const drawer = document.getElementById('attrTable');
  drawer.hidden = false;
  try { const hh = Number(localStorage.getItem(LS_H)); if (hh > 80) drawer.style.height = `${hh}px`; } catch { /* ignore */ }
  document.body.classList.add('attr-open');
  unsub.forEach(f => f());
  unsub = [M.onLayersChange(() => draw(drawer, nav)), M.onViewChange(() => { if (extentOnly) draw(drawer, nav); })];
  if (key.startsWith('all:')) { if (!fixedData.get(key)) loadFixed(FIXED.find(t => t.key === key), drawer, nav); }
  else { M.ensureLayers([key]); if (!M.layerData(key)) M.loadLayer(key); }
  draw(drawer, nav);
}

export function closeAttributeTable() {
  const drawer = document.getElementById('attrTable');
  drawer.hidden = true; current = null; unsub.forEach(f => f()); unsub = [];
  selected = new Set(); M.highlight(null); fixedData.clear();
  document.body.classList.remove('attr-open');
}

// Drag the top edge (or arrow keys on it) to change the height
function resizer(drawer) {
  const stage = () => drawer.parentElement.getBoundingClientRect();
  const set = px => { const max = stage().height - 60; const v = Math.round(Math.max(120, Math.min(max, px))); drawer.style.height = `${v}px`; try { localStorage.setItem(LS_H, String(v)); } catch { /* ignore */ } bar.setAttribute('aria-valuenow', String(Math.round(100 * v / stage().height))); M.getMap()?.resize(); };
  const bar = h('div.attr-resize', { role: 'separator', tabindex: '0', 'aria-orientation': 'horizontal', 'aria-label': 'Table height', 'aria-valuemin': '15', 'aria-valuemax': '90',
    'aria-valuenow': String(Math.round(100 * drawer.getBoundingClientRect().height / Math.max(1, stage().height))), title: 'Drag to change the height',
    onKeydown: e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); set(drawer.getBoundingClientRect().height + (e.key === 'ArrowUp' ? 40 : -40)); } } }, h('span'));
  bar.addEventListener('pointerdown', e => {
    e.preventDefault(); bar.setPointerCapture(e.pointerId); drawer.classList.add('resizing');
    const move = ev => set(stage().bottom - ev.clientY);
    const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); drawer.classList.remove('resizing'); };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  });
  return bar;
}

function fmt(type, v) {
  if (v == null || v === '') return '';
  if (type === 'money') return money(v);
  if (type === 'date') return date(v);
  if (type === 'datetime') return dateTime(v);
  if (type === 'bool') return v ? 'Yes' : 'No';
  if (type === 'num') return Number(v).toLocaleString();
  if (typeof v === 'object') return v.name || v.title || '';
  return String(v);
}

function centerOf(g) {
  if (!g) return null;
  if (g.type === 'Point') return g.coordinates;
  const pts = []; const walk = a => (typeof a[0] === 'number' ? pts.push(a) : a.forEach(walk)); walk(g.coordinates);
  return pts[Math.floor(pts.length / 2)] || null;
}

// Columns: the source's fields (title first), in his order, without the ones he hid (columns.js)
const allColumns = src => [{ key: src.title, label: src.fields.find(f => f.key === src.title)?.label || 'Name', type: 'text', title: true, lock: true },
  ...src.fields.filter(f => f.key !== src.title)];

function draw(drawer, nav) {
  if (!current) return;
  let layer = tabOf(current);
  if (!layer) { current = FIXED[0].key; layer = tabOf(current); if (!fixedData.get(current)) loadFixed(FIXED[0], drawer, nav); }
  const src = SOURCES[layer.source];
  const colId = `attr.${src.key}`;
  const fc = layer.data;
  const geoms = new Map((fc?.features || []).map(f => [String(f.id), f.geometry]));
  const all = fc?.rows || [];
  for (const id of selected) if (!all.some(r => String(r.id) === id)) selected.delete(id);   // rows that left the layer
  let rows = all;
  if (extentOnly && layer.spatial) rows = rows.filter(r => M.inView(geoms.get(String(r.id))));
  if (selectedOnly) rows = rows.filter(r => selected.has(String(r.id)));
  const allCols = allColumns(src);
  const cols = visibleCols(colId, allCols);
  if (sort) {
    const f = cols.find(x => x.key === sort.key);
    rows = [...rows].sort((a, b) => {
      const x = f?.title ? titleOf(src, a) : valueOf(a, sort.key), y = f?.title ? titleOf(src, b) : valueOf(b, sort.key);
      if (x == null || x === '') return 1; if (y == null || y === '') return -1;
      const c = ['num', 'money'].includes(f?.type) ? Number(x) - Number(y) : String(x).localeCompare(String(y), undefined, { numeric: true });
      return sort.dir === 'asc' ? c : -c;
    });
  }
  const shown = rows.slice(0, 500);
  const showSelection = () => M.highlight([...selected].map(id => geoms.get(id)));
  showSelection();
  const redraw = () => {   // keep focus on the same control (or row) across the redraw
    const a = document.activeElement, inside = drawer.contains(a);
    const label = inside ? a.getAttribute('aria-label') : null, rowId = inside && a.matches('tr') ? a.dataset.id : null;
    draw(drawer, nav);
    if (rowId) drawer.querySelector(`tr[data-id="${CSS.escape(rowId)}"]`)?.focus({ preventScroll: true });
    else if (label) [...drawer.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === label)?.focus({ preventScroll: true });
  };

  const pick = (id, e) => {   // a row tap: just this row; Shift: a range; ⌘/Ctrl: add or remove
    const ids = shown.map(r => String(r.id));
    if (e?.shiftKey && anchor && ids.includes(anchor)) {
      const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
      ids.slice(a, b + 1).forEach(x => selected.add(x));
    } else if (e?.metaKey || e?.ctrlKey) { if (selected.has(id)) selected.delete(id); else selected.add(id); anchor = id; }
    else { selected = new Set(selected.size === 1 && selected.has(id) ? [] : [id]); anchor = id; }
    redraw();
  };
  const open = r => {
    const g = geoms.get(String(r.id));
    if (g) { const c = centerOf(g); if (c) M.flyTo(c[0], c[1]); }
    const route = routeFor(layer.entity, r.id);
    if (!route) { toast('This record has no page yet'); return; }
    const [, mod, page] = location.hash.split('/');
    nav(mod && page ? `#/${mod}/${page}/${layer.entity}:${r.id}` : route);
  };

  // ── header row: press to sort, drag sideways to move (no grip), Alt + ← / → moves too
  const moveCol = (from, to) => {
    if (to < 0 || to >= cols.length || from === to) return;
    moveKey(colId, allCols, cols[from].key, cols[to].key); redraw();
    drawer.querySelector(`th[data-col="${CSS.escape(cols[from].key)}"] .sort`)?.focus();
  };
  const th = (c, i) => {
    const on = sort?.key === c.key;
    const cell = h('th', { scope: 'col', dataset: { col: c.key }, class: ['num', 'money'].includes(c.type) ? 'num' : '',
      'aria-sort': on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('button.sort', { type: 'button', title: 'Sort. Drag sideways (or Alt + arrow keys) to move the column.',
        onClick: () => { sort = !on ? { key: c.key, dir: 'asc' } : sort.dir === 'asc' ? { key: c.key, dir: 'desc' } : null; redraw(); },
        onKeydown: e => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); moveCol(i, i + (e.key === 'ArrowLeft' ? -1 : 1)); } } },
        c.label, h('span.sort-ind', { 'aria-hidden': 'true' }, on ? (sort.dir === 'asc' ? '▲' : '▼') : '')));
    dragHeader(cell, c.key, () => [...drawer.querySelectorAll('thead th[data-col]')], (from, to) => { moveKey(colId, allCols, from, to); redraw(); });
    return cell;
  };

  const shownIds = shown.map(r => String(r.id));
  const nSel = shownIds.filter(id => selected.has(id)).length;
  const allBox = h('input', { type: 'checkbox', 'aria-label': 'Select all shown rows', checked: shown.length > 0 && nSel === shown.length,
    onChange: e => { shownIds.forEach(id => (e.target.checked ? selected.add(id) : selected.delete(id))); redraw(); } });
  allBox.indeterminate = nSel > 0 && nSel < shown.length;

  const tabKeys = tabs(); if (!tabKeys.includes(current)) tabKeys.push(current);
  const tabBar = h('div.attr-tabs', { role: 'tablist', 'aria-label': 'Tables', onKeydown: e => {
    const ts = [...tabBar.querySelectorAll('[role=tab]')], i = ts.indexOf(document.activeElement);
    if (i < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? ts.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + ts.length) % ts.length;
    openAttributeTable(ts[j].dataset.tab, nav); drawer.querySelector(`[role=tab][data-tab="${CSS.escape(ts[j].dataset.tab)}"]`)?.focus();
  } }, tabKeys.map(k => { const t = tabOf(k); if (!t) return null; const on = k === current;
    return h('button.attr-tab', { type: 'button', role: 'tab', id: `tab-${k}`, dataset: { tab: k }, 'aria-selected': String(on), 'aria-controls': 'attrPanel', tabindex: on ? '0' : '-1',
      onClick: () => { if (!on) openAttributeTable(k, nav); } }, t.fixed ? icon(k === 'all:tasks' ? 'work' : 'layers', 14) : null, t.title); }));
  const total = all.length;
  const noLoc = layer.spatial ? all.filter(r => !geoms.has(String(r.id))).length : 0;   // asset layers list things with no location too
  const count = fc?.error ? `Could not load: ${fc.error}` : !fc ? 'Loading…'
    : [extentOnly && layer.spatial ? `${rows.length} of ${total} in the map extent` : `${total} ${total === 1 ? 'row' : 'rows'}${total >= 2000 ? ' (first 2,000)' : ''}`,
      noLoc && !extentOnly ? `${noLoc} with no location` : null, selected.size ? `${selected.size} selected` : null].filter(Boolean).join(' · ');
  const selGeoms = [...selected].map(id => geoms.get(id)).filter(Boolean);
  const extId = 'attrExtent', selOnlyId = 'attrSelOnly';
  clear(drawer,
    resizer(drawer),
    h('div.attr-top', tabBar,
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close attribute table', onClick: closeAttributeTable }, icon('close', 16))),
    h('div.attr-head',
      h('span.count', { 'aria-live': 'polite' }, count),
      h('span.spacer'),
      h('div.attr-tools', { role: 'group', 'aria-label': 'Selection' },
        h('button.btn.sm.ghost', { type: 'button', disabled: !selGeoms.length, onClick: () => M.fitGeometries(selGeoms) }, icon('fit', 14), 'Zoom to selected'),
        h('label.attr-toggle', { for: selOnlyId },
          h('input', { type: 'checkbox', id: selOnlyId, checked: selectedOnly, disabled: !selected.size && !selectedOnly, onChange: e => { selectedOnly = e.target.checked; redraw(); } }), 'Selected only'),
        h('button.btn.sm.ghost', { type: 'button', disabled: !selected.size, onClick: () => { selected = new Set(); selectedOnly = false; redraw(); } }, 'Clear')),
      layer.spatial ? h('label.attr-toggle', { for: extId },
        h('input', { type: 'checkbox', id: extId, checked: extentOnly, onChange: e => { extentOnly = e.target.checked; redraw(); } }), 'Map extent') : h('span.muted.small', 'No location: table only'),
      columnsButton(colId, allCols, () => redraw())),
    h('div.attr-body#attrPanel', { role: 'tabpanel', 'aria-labelledby': `tab-${current}` }, shown.length
      ? h('table.data.dense.gis', { 'aria-label': `${layer.title} attributes` },
          h('thead', h('tr', h('th.sel-col', { scope: 'col' }, allBox), cols.map(th), h('th.open-col', { scope: 'col' }, h('span.sr-only', 'Open')))),
          h('tbody', shown.map(r => {
            const id = String(r.id), on = selected.has(id), name = titleOf(src, r);
            const tr = h('tr.clickable', { tabindex: '0', dataset: { id }, 'aria-selected': String(on), class: on ? 'clickable is-sel' : 'clickable' },
              h('td.sel-col', h('input', { type: 'checkbox', checked: on, 'aria-label': `Select ${name}`,
                onClick: e => e.stopPropagation(),
                onChange: e => { if (e.target.checked) selected.add(id); else selected.delete(id); anchor = id; redraw(); } })),
              cols.map(c => h('td', { class: c.type === 'money' ? (layer.entity === 'transaction' ? `num ${amountClass(valueOf(r, c.key))}` : 'num') : c.type === 'num' ? 'num' : '' }, c.title ? [name, layer.spatial && !geoms.has(id) ? h('span.badge.no-loc', 'No location') : null] : fmt(c.type, valueOf(r, c.key)))),
              h('td.open-col', h('button.icon-btn.sm', { type: 'button', 'aria-label': `Open ${name}`, title: 'Open record',
                onClick: e => { e.stopPropagation(); open(r); } }, icon('right', 16))));
            tr.addEventListener('click', e => pick(id, e));
            tr.addEventListener('dblclick', () => open(r));
            tr.addEventListener('keydown', e => {
              if (e.target !== tr) return;
              if (e.key === 'Enter') open(r);
              else if (e.key === ' ') { e.preventDefault(); pick(id, { metaKey: true }); }
            });
            return tr;
          })))
      : h('p.muted.pad', !fc ? 'Loading…' : selectedOnly ? 'Nothing selected.' : extentOnly ? 'Nothing in the map extent. Move the map or turn off "Map extent".' : 'No rows match this layer.'))
  );
}
