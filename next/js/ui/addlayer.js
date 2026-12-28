// Add layer: a small page over the map (Samuel, Dec 21: "a mini page organized by asset/feature class").
// Feature classes are grouped the way the app is: Assets (one tile per asset class, never all assets as one layer),
// then Places, People, Money, Plan, Docs, Body, Work. Each tile shows the saved layers for it (tick to show one)
// and "New layer…" opens a short form (name + conditions). Map records become map layers; records without a
// location (bills, subscriptions, projects…) and tasks become work layers, which also list in the table.
import { h, clear, icon, toast } from '../util.js';
import { select } from '../api.js';
import * as M from '../map.js';
import { SOURCES } from '../sources.js';
import { conditionEditor, rampSwatch } from './layerpanel.js';

export const GROUP_ORDER = ['Places', 'Land', 'Landmarks', 'Historic', 'Trails and roads', 'Water', 'Live', 'People', 'Money', 'Plan', 'Docs', 'Assets', 'Body', 'Work'];
const ORDER = GROUP_ORDER;
const WORK_SOURCES = new Set(['tasks', 'bills', 'subscriptions', 'projects', 'documents', 'vehicle_services']);
export const kindFor = srcKey => (WORK_SOURCES.has(srcKey) || !SOURCES[srcKey]?.spatial ? 'work_layer' : 'layer');

let dlg = null;
export async function openAddPage(nav) {
  dlg?.remove();
  dlg = h('dialog.add-page', { 'aria-labelledby': 'addTitle', onClose: () => { dlg?.remove(); dlg = null; } });
  const body = h('div.ap-body');
  dlg.append(
    h('div.ap-head', h('h2#addTitle', 'Add layers'),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close', onClick: () => dlg.close() }, icon('close', 18))),
    body);
  document.body.append(dlg);
  dlg.showModal();
  let classes = [];
  try {
    const [{ data: cls }, { data: inv }] = await Promise.all([
      select('asset_classes', { select: 'id,name,color,sort', order: 'sort.asc,name.asc' }),
      select('v_asset_inventory', { select: 'asset_class,lat', limit: 5000 })]);
    const n = new Map(), located = new Map();
    for (const r of inv || []) { n.set(r.asset_class, (n.get(r.asset_class) || 0) + 1); if (r.lat != null) located.set(r.asset_class, (located.get(r.asset_class) || 0) + 1); }
    classes = (cls || []).map(c => ({ ...c, n: n.get(c.name) || 0, located: located.get(c.name) || 0 })).filter(c => c.n);
  } catch { /* offline: sources only */ }
  const draw = () => {
    const tiles = [];
    // Assets: one tile per class
    tiles.push(section('Assets', 'Things you own, one layer per feature class', classes.map(c => tile({
      title: c.name, sub: `${c.n} ${c.n === 1 ? 'item' : 'items'}${c.located < c.n ? ` · ${c.located} on the map` : ''}`,
      layers: M.getCatalog('layer').filter(l => l.source === 'assets' && (l.where || []).some(w => w.field === 'asset_class' && w.op === 'eq' && w.value === c.name)),
      onNew: () => form({ source: 'assets', cls: c.name, name: c.name, color: c.color })
    }))));
    const bySection = new Map();
    for (const s of Object.values(SOURCES).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))) {
      if (s.key === 'assets' || s.hidden) continue;   // hidden in Admin › Layers: not offered (layers already made stay)
      (bySection.get(s.group) || bySection.set(s.group, []).get(s.group)).push(s);
    }
    for (const g of [...ORDER, ...[...bySection.keys()].filter(g => !ORDER.includes(g))].filter(g => bySection.has(g) && g !== 'Assets')) {   // folders made in Admin › Layers come last
      tiles.push(section(g, null, bySection.get(g).map(s => tile({
        title: s.label, sub: s.spatial && kindFor(s.key) === 'layer' ? 'On the map' : kindFor(s.key) === 'work_layer' && s.spatial ? 'Work layer · on the map' : 'Work layer · table',
        layers: M.getCatalog().filter(l => l.source === s.key),
        onNew: () => form({ source: s.key, name: s.label })
      }))));
    }
    clear(body, h('p.muted.small', 'Tick a layer to show it. Every layer you add stays in the Layers panel.'), tiles);
  };
  const section = (title, sub, items) => items.length ? h('section.ap-sec', h('h3', title), sub ? h('p.muted.small', sub) : null, h('div.ap-grid', items)) : null;
  const tile = ({ title, sub, layers, onNew }) => h('div.ap-tile',
    h('div.ap-tile-head', h('span.ap-name', title), h('span.ap-sub', sub)),
    layers.length ? h('ul.ap-layers', layers.map(l => {
      const id = `ap-${l.key}`;
      return h('li', h('input', { type: 'checkbox', id, checked: M.isEnabled(l.key), onChange: e => { M.setLayer(l.key, e.target.checked); if (e.target.checked) setTimeout(() => M.fitKeys([l.key]), 400); } }),
        h('label', { for: id }, l.style.by ? rampSwatch(l.style.by) : l.spatial ? M.symbolSwatch(l.style.symbol, l.style.color, 14) : icon('table', 14), l.title));
    })) : null,
    h('button.btn.ghost.sm.ap-new', { type: 'button', onClick: onNew, 'aria-label': `New ${title} layer` }, icon('plus', 14), layers.length ? 'New layer' : 'Add layer'));

  // step 2: name + conditions
  const form = ({ source, cls, name, color }) => {
    const src = SOURCES[source], kind = kindFor(source);
    let where = cls ? [{ field: 'asset_class', op: 'eq', value: cls }] : [];
    const nameIn = h('input#apName', { value: name, 'aria-label': 'Layer name' });
    const f = h('form.ap-form', { onSubmit: async e => {
      e.preventDefault();
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        const nm = nameIn.value.trim() || name;
        const key = await M.addLayer(kind, { name: nm, source, style: color ? { color } : undefined,
          where: where.filter(c => c.field && (['empty', 'filled'].includes(c.op) || String(c.value ?? '') !== '')) });
        toast(`Added ${nm}`);
        if (key) { M.ensureLayers([key]); setTimeout(() => M.fitKeys([key]), 500); }
        dlg.close();
      } catch (err) { toast(`Could not add the layer: ${err.message}`, { error: true }); btn.disabled = false; }
    } },
      h('button.btn.ghost.sm', { type: 'button', onClick: draw }, icon('left', 14), 'All layers'),
      h('h3', `New ${kind === 'work_layer' ? 'work layer' : 'layer'}: ${cls || src.label}`),
      h('p.muted.small', kind === 'work_layer' ? 'A work layer lists every matching record in the table and puts the ones with a location on the map.' : 'Shows the records with a location on the map.'),
      h('label.form-label', { for: 'apName' }, 'Name'), h('div.form-row', nameIn),
      h('p.form-label', 'Only rows where'),
      conditionEditor(src, where, w => { where = w; }),
      h('div.row-actions', h('button.btn.primary.sm', { type: 'submit' }, 'Add layer'), h('button.btn.ghost.sm', { type: 'button', onClick: draw }, 'Cancel')));
    clear(body, f);
    nameIn.focus();
  };
  draw();
  const off = M.onLayersChange(() => { if (dlg && !body.querySelector('.ap-form')) { const a = document.activeElement?.id; draw(); if (a) document.getElementById(a)?.focus(); } });
  dlg.addEventListener('close', off);
}
