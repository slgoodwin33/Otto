// Attribute table (ArcGIS-style), opened from the bottom for any layer, including record types with no
// location (tasks, bills). Columns are the source's fields; "Map extent" keeps only rows on screen.
// Click a row → zoom to it (when it has a place) and open its record in the right panel.
import { h, clear, icon, money, date, dateTime, toast } from '../util.js';
import * as M from '../map.js';
import { SOURCES, titleOf, valueOf } from '../sources.js';
import { routeFor } from '../modules.js';

let current = null;
let unsub = [];
let extentOnly = false;
let sort = null;   // { key, dir }

export function openAttributeTable(key, nav) {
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
  document.body.classList.remove('attr-open');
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

function draw(drawer, nav) {
  if (!current) return;
  const layer = M.getLayer(current);
  if (!layer) { closeAttributeTable(); return; }
  const src = SOURCES[layer.source];
  const fc = M.layerData(current);
  const geoms = new Map((fc?.features || []).map(f => [String(f.id), f.geometry]));
  let rows = fc?.rows || [];
  if (extentOnly && layer.spatial) rows = rows.filter(r => M.inView(geoms.get(String(r.id))));
  if (sort) {
    const f = src.fields.find(x => x.key === sort.key);
    rows = [...rows].sort((a, b) => {
      const x = valueOf(a, sort.key), y = valueOf(b, sort.key);
      if (x == null) return 1; if (y == null) return -1;
      const c = ['num', 'money'].includes(f?.type) ? Number(x) - Number(y) : String(x).localeCompare(String(y));
      return sort.dir === 'asc' ? c : -c;
    });
  }
  const cols = src.fields.filter(f => f.key !== src.title);
  const sel = h('select', { 'aria-label': 'Layer', onChange: e => openAttributeTable(e.target.value, nav) },
    M.getCatalog().map(l => h('option', { value: l.key, selected: l.key === current }, `${l.kind === 'work_layer' ? 'Work › ' : ''}${l.title}`)));
  const total = fc?.rows?.length ?? 0;
  const count = fc?.error ? `Could not load: ${fc.error}` : !fc ? 'Loading…'
    : extentOnly && layer.spatial ? `${rows.length} of ${total} in the map extent` : `${total} ${total === 1 ? 'row' : 'rows'}${total >= 2000 ? ' (first 2,000)' : ''}`;
  const th = (key, label, type) => {
    const on = sort?.key === key;
    return h('th', { scope: 'col', class: ['num', 'money'].includes(type) ? 'num' : '', 'aria-sort': on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('button.sort', { type: 'button', onClick: () => { sort = { key, dir: on && sort.dir === 'asc' ? 'desc' : 'asc' }; draw(drawer, nav); } }, label));
  };
  const extId = 'attrExtent';
  clear(drawer,
    h('div.attr-head',
      icon('table', 16), sel,
      h('span.count', { 'aria-live': 'polite' }, count),
      h('span.spacer'),
      layer.spatial ? h('label.attr-toggle', { for: extId },
        h('input', { type: 'checkbox', id: extId, checked: extentOnly, onChange: e => { extentOnly = e.target.checked; draw(drawer, nav); } }), 'Map extent') : h('span.muted.small', 'No location: table only'),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close attribute table', onClick: closeAttributeTable }, icon('close', 16))),
    h('div.attr-body', rows.length
      ? h('table.data.dense', { 'aria-label': `${layer.title} attributes` },
          h('thead', h('tr', th(src.title, src.fields.find(f => f.key === src.title)?.label || 'Name'), cols.map(f => th(f.key, f.label, f.type)))),
          h('tbody', rows.slice(0, 500).map(r => {
            const g = geoms.get(String(r.id));
            const tr = h('tr.clickable', { tabindex: '0', dataset: { id: r.id } },
              h('td', titleOf(src, r)),
              cols.map(f => h('td', { class: ['num', 'money'].includes(f.type) ? 'num' : '' }, fmt(f.type, valueOf(r, f.key)))));
            const go = () => {
              if (g) { const c = centerOf(g); if (c) M.flyTo(c[0], c[1]); M.highlight(g); }
              const route = routeFor(layer.entity, r.id);
              if (route) {
                const [, mod, page] = location.hash.split('/');
                nav(mod && page ? `#/${mod}/${page}/${layer.entity}:${r.id}` : route);
              } else toast('This record has no page yet');
            };
            tr.addEventListener('click', go);
            tr.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
            return tr;
          })))
      : h('p.muted.pad', !fc ? 'Loading…' : extentOnly ? 'Nothing in the map extent. Move the map or turn off "Map extent".' : 'No rows match this layer.'))
  );
}
