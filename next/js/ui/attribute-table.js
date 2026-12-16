// Attribute table under the map (ArcGIS-style): the features of one layer as rows.
// Click a row → zoom to the feature and open its record.
import { h, clear, icon, humanize, money } from '../util.js';
import * as M from '../map.js';
import { routeFor } from '../modules.js';

let current = null;
let unsub = null;

export function openAttributeTable(key, nav) {
  current = key;
  const drawer = document.getElementById('attrTable');
  drawer.hidden = false;
  document.body.classList.add('attr-open');
  unsub?.();
  unsub = M.onLayersChange(() => draw(drawer, nav));
  draw(drawer, nav);
}

export function closeAttributeTable() {
  const drawer = document.getElementById('attrTable');
  drawer.hidden = true; current = null; unsub?.(); unsub = null;
  document.body.classList.remove('attr-open');
}

function fmt(k, v) {
  if (v == null) return '';
  if (k.endsWith('_cents')) return money(v);
  if (typeof v === 'object') return JSON.stringify(v);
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
  const layer = M.getCatalog().find(l => l.key === current);
  const fc = M.layerData(current);
  const feats = fc?.features || [];
  const keys = [...new Set(feats.slice(0, 50).flatMap(f => Object.keys(f.properties || {})))]
    .filter(k => !['id'].includes(k)).slice(0, 10);
  const select = h('select', { 'aria-label': 'Layer', onChange: e => openAttributeTable(e.target.value, nav) },
    M.getCatalog().map(l => h('option', { value: l.key, selected: l.key === current }, l.title)));
  clear(drawer,
    h('div.attr-head',
      icon('table', 16), select,
      h('span.count', feats.length ? `${feats.length} features in view` : (M.isEnabled(current) ? 'No features in view' : 'Layer is off')),
      h('span.spacer'),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close attribute table', onClick: closeAttributeTable }, icon('close', 16))),
    h('div.attr-body', feats.length
      ? h('table.data', { 'aria-label': `${layer?.title || current} attributes` },
          h('thead', h('tr', keys.map(k => h('th', { scope: 'col' }, humanize(k))))),
          h('tbody', feats.map(f => {
            const tr = h('tr.clickable', { tabindex: '0' }, keys.map(k => h('td', fmt(k, f.properties[k]))));
            const go = () => {
              const c = centerOf(f.geometry); if (c) M.flyTo(c[0], c[1]);
              M.highlight(f.geometry);
              const r = layer?.entity && routeFor(layer.entity, f.id);
              if (r) nav(r);
            };
            tr.addEventListener('click', go);
            tr.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
            return tr;
          })))
      : h('p.muted.pad', 'Turn the layer on or move the map to see its features here.'))
  );
}
