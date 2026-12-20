// Attribute table (ArcGIS-style), opened from the bottom for any layer, including record types with no
// location (tasks, bills). Samuel, Dec 20: "the behaviours GIS tables have":
//   • sort: press a column header (ascending → descending → off)
//   • reorder columns: drag a header's grip (or Alt + ← / → on a header); remembered per record type
//   • select records: the tick column (header ticks all shown rows), a row tap selects just that row,
//     Shift-tap selects a range; selected records light up yellow on the map
//   • toolbar: N selected · Zoom to selected · Show selected only · Clear · Map extent
//   • open a record: the row's Open button, or double-tap the row (opens in the right panel)
//   • Columns menu: every field of the record type can be turned on (the layer loads them all); remembered per record type
import { h, clear, icon, money, date, dateTime, toast } from '../util.js';
import * as M from '../map.js';
import { SOURCES, titleOf, valueOf } from '../sources.js';
import { routeFor } from '../modules.js';
import { extraColumns, jsonText, loadOn, saveOn, columnPicker } from './columns.js';

let current = null;
let unsub = [];
let extentOnly = false, selectedOnly = false;
let sort = null;   // { key, dir }
let selected = new Set();   // record ids (strings) of the current layer
let anchor = null;          // last row picked, for Shift ranges
let pickerOpen = false;     // the Columns menu stays open across redraws
const LS_COLS = 'otto.next.cols.';

export function openAttributeTable(key, nav) {
  if (key !== current) { selected = new Set(); anchor = null; selectedOnly = false; sort = null; pickerOpen = false; }
  current = key;
  const drawer = document.getElementById('attrTable');
  drawer.hidden = false;
  document.body.classList.add('attr-open');
  unsub.forEach(f => f());
  unsub = [M.onLayersChange(() => draw(drawer, nav)), M.onViewChange(() => { if (extentOnly) draw(drawer, nav); })];
  if (!M.layerData(key)) M.loadLayer(key);
  draw(drawer, nav);
}

export function closeAttributeTable() {
  const drawer = document.getElementById('attrTable');
  drawer.hidden = true; current = null; unsub.forEach(f => f()); unsub = [];
  selected = new Set(); M.highlight(null);
  document.body.classList.remove('attr-open');
}

function fmt(type, v) {
  if (v == null || v === '') return '';
  if (type === 'money') return money(v);
  if (type === 'dollars') return money(Math.round(Number(v) * 100));
  if (type === 'date') return date(v);
  if (type === 'datetime') return dateTime(v);
  if (type === 'bool') return v ? 'Yes' : 'No';
  if (type === 'num') return Number(v).toLocaleString();
  if (type === 'json') return jsonText(v);
  if (typeof v === 'object') return v.name || v.title || jsonText(v);
  return String(v);
}

function centerOf(g) {
  if (!g) return null;
  if (g.type === 'Point') return g.coordinates;
  const pts = []; const walk = a => (typeof a[0] === 'number' ? pts.push(a) : a.forEach(walk)); walk(g.coordinates);
  return pts[Math.floor(pts.length / 2)] || null;
}

// Columns: the source's fields (title first), then every other field the rows carry; in the order he dragged them to.
// The source's fields are on by default; the Columns menu turns any other on.
function columns(src, rows) {
  const base = [{ key: src.title, label: src.fields.find(f => f.key === src.title)?.label || 'Name', type: 'text', title: true },
    ...src.fields.filter(f => f.key !== src.title)];
  const all = [...base, ...extraColumns(rows, base.concat(src.fallbackTitle ? [{ key: src.fallbackTitle }] : []), src.select)];
  let order = [];
  try { order = JSON.parse(localStorage.getItem(LS_COLS + src.key) || '[]'); } catch { /* ignore */ }
  const rank = k => { const i = order.indexOf(k); return i < 0 ? 1e3 + all.findIndex(c => c.key === k) : i; };
  return { all: all.sort((a, b) => rank(a.key) - rank(b.key)), defaults: base.filter(c => !c.title).map(c => c.key) };
}
function saveOrder(src, cols) { try { localStorage.setItem(LS_COLS + src.key, JSON.stringify(cols.map(c => c.key))); } catch { /* ignore */ } }

function draw(drawer, nav) {
  if (!current) return;
  const layer = M.getLayer(current);
  if (!layer) { closeAttributeTable(); return; }
  const src = SOURCES[layer.source];
  const fc = M.layerData(current);
  const geoms = new Map((fc?.features || []).map(f => [String(f.id), f.geometry]));
  const all = fc?.rows || [];
  for (const id of selected) if (!all.some(r => String(r.id) === id)) selected.delete(id);   // rows that left the layer
  let rows = all;
  if (extentOnly && layer.spatial) rows = rows.filter(r => M.inView(geoms.get(String(r.id))));
  if (selectedOnly) rows = rows.filter(r => selected.has(String(r.id)));
  const { all: allCols, defaults } = columns(src, all);
  const onKeys = loadOn('attr.' + src.key, defaults);
  const cols = allCols.filter(c => c.title || onKeys.includes(c.key));
  if (sort) {
    const f = cols.find(x => x.key === sort.key);
    rows = [...rows].sort((a, b) => {
      const x = f?.title ? titleOf(src, a) : valueOf(a, sort.key), y = f?.title ? titleOf(src, b) : valueOf(b, sort.key);
      if (x == null || x === '') return 1; if (y == null || y === '') return -1;
      const c = ['num', 'money', 'dollars'].includes(f?.type) ? Number(x) - Number(y) : String(x).localeCompare(String(y), undefined, { numeric: true });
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

  // ── header row: sort button + drag grip per column
  const moveCol = (from, to) => {
    if (to < 0 || to >= cols.length || from === to) return;
    const [c] = cols.splice(from, 1); cols.splice(to, 0, c);
    saveOrder(src, [...cols, ...allCols.filter(x => !cols.includes(x))]); redraw();
    drawer.querySelector(`th[data-col="${CSS.escape(c.key)}"] .sort`)?.focus();
  };
  const th = (c, i) => {
    const on = sort?.key === c.key;
    const cell = h('th', { scope: 'col', dataset: { col: c.key }, class: ['num', 'money'].includes(c.type) ? 'num' : '',
      'aria-sort': on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('span.th-in',
        h('span.col-grip', { 'aria-hidden': 'true', title: 'Drag to move this column' }, icon('grip', 14)),
        h('button.sort', { type: 'button', title: 'Sort. Alt + arrow keys move the column.',
          onClick: () => { sort = !on ? { key: c.key, dir: 'asc' } : sort.dir === 'asc' ? { key: c.key, dir: 'desc' } : null; redraw(); },
          onKeydown: e => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); moveCol(i, i + (e.key === 'ArrowLeft' ? -1 : 1)); } } },
          c.label, h('span.sort-ind', { 'aria-hidden': 'true' }, on ? (sort.dir === 'asc' ? '▲' : '▼') : ''))));
    // drag the grip sideways to move the column (pointer events: works with touch, pen and mouse)
    cell.querySelector('.col-grip').addEventListener('pointerdown', e => {
      e.preventDefault();
      const grip = e.currentTarget; grip.setPointerCapture(e.pointerId);
      const heads = [...drawer.querySelectorAll('thead th[data-col]')];
      cell.classList.add('col-dragging');
      let target = i;
      const move = ev => {
        target = heads.findIndex(x => { const r = x.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; });
        if (target < 0) target = ev.clientX < heads[0].getBoundingClientRect().left ? 0 : heads.length - 1;
        heads.forEach((x, k) => x.classList.toggle('col-drop', k === target && k !== i));
      };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
        heads.forEach(x => x.classList.remove('col-drop', 'col-dragging')); moveCol(i, target); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
    return cell;
  };

  const shownIds = shown.map(r => String(r.id));
  const nSel = shownIds.filter(id => selected.has(id)).length;
  const allBox = h('input', { type: 'checkbox', 'aria-label': 'Select all shown rows', checked: shown.length > 0 && nSel === shown.length,
    onChange: e => { shownIds.forEach(id => (e.target.checked ? selected.add(id) : selected.delete(id))); redraw(); } });
  allBox.indeterminate = nSel > 0 && nSel < shown.length;

  const sel = h('select', { 'aria-label': 'Layer', onChange: e => openAttributeTable(e.target.value, nav) },
    M.getCatalog().map(l => h('option', { value: l.key, selected: l.key === current }, `${l.kind === 'work_layer' ? 'Work › ' : ''}${l.title}`)));
  const total = all.length;
  const count = fc?.error ? `Could not load: ${fc.error}` : !fc ? 'Loading…'
    : [extentOnly && layer.spatial ? `${rows.length} of ${total} in the map extent` : `${total} ${total === 1 ? 'row' : 'rows'}${total >= 2000 ? ' (first 2,000)' : ''}`,
      selected.size ? `${selected.size} selected` : null].filter(Boolean).join(' · ');
  const selGeoms = [...selected].map(id => geoms.get(id)).filter(Boolean);
  const extId = 'attrExtent', selOnlyId = 'attrSelOnly';
  clear(drawer,
    h('div.attr-head',
      icon('table', 16), sel,
      h('span.count', { 'aria-live': 'polite' }, count),
      columnPicker({ columns: allCols.filter(c => !c.title), on: onKeys, defaults, open: pickerOpen, onToggle: o => { pickerOpen = o; },
        onChange: keys => { saveOn('attr.' + src.key, keys, defaults); redraw(); } }),
      h('span.spacer'),
      h('div.attr-tools', { role: 'group', 'aria-label': 'Selection' },
        h('button.btn.sm.ghost', { type: 'button', disabled: !selGeoms.length, onClick: () => M.fitGeometries(selGeoms) }, icon('fit', 14), 'Zoom to selected'),
        h('label.attr-toggle', { for: selOnlyId },
          h('input', { type: 'checkbox', id: selOnlyId, checked: selectedOnly, disabled: !selected.size && !selectedOnly, onChange: e => { selectedOnly = e.target.checked; redraw(); } }), 'Selected only'),
        h('button.btn.sm.ghost', { type: 'button', disabled: !selected.size, onClick: () => { selected = new Set(); selectedOnly = false; redraw(); } }, 'Clear')),
      layer.spatial ? h('label.attr-toggle', { for: extId },
        h('input', { type: 'checkbox', id: extId, checked: extentOnly, onChange: e => { extentOnly = e.target.checked; redraw(); } }), 'Map extent') : h('span.muted.small', 'No location: table only'),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close attribute table', onClick: closeAttributeTable }, icon('close', 16))),
    h('div.attr-body', shown.length
      ? h('table.data.dense.gis', { 'aria-label': `${layer.title} attributes` },
          h('thead', h('tr', h('th.sel-col', { scope: 'col' }, allBox), cols.map(th), h('th.open-col', { scope: 'col' }, h('span.sr-only', 'Open')))),
          h('tbody', shown.map(r => {
            const id = String(r.id), on = selected.has(id), name = titleOf(src, r);
            const tr = h('tr.clickable', { tabindex: '0', dataset: { id }, 'aria-selected': String(on), class: on ? 'clickable is-sel' : 'clickable' },
              h('td.sel-col', h('input', { type: 'checkbox', checked: on, 'aria-label': `Select ${name}`,
                onClick: e => e.stopPropagation(),
                onChange: e => { if (e.target.checked) selected.add(id); else selected.delete(id); anchor = id; redraw(); } })),
              cols.map(c => h('td', { class: ['num', 'money'].includes(c.type) ? 'num' : '' }, c.title ? name : fmt(c.type, valueOf(r, c.key)))),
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
