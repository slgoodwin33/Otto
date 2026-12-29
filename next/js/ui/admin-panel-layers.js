// Admin › Layers › "On the Layers panel" (Samuel, Dec 28: "I should be able to manage the layers on the panel through
// administration"). One list of every map layer (map_sets kind 'layer'), hidden ones too, under the same feature class headings
// as the panel, in the panel's order. Per layer: shown on the panel or not, name, feature class, layer type, colour, order and
// how many features. It writes the same rows the panel reads, so the panel changes straight away. Nothing is deleted here:
// hiding keeps the layer (definition.archived, as on Dec 27); removing a layer stays on the panel's ⋯ menu, which asks first.
import { h, clear, toast, icon } from '../util.js';
import { select, update } from '../api.js';
import { SOURCES } from '../sources.js';
import * as M from '../map.js';
import { loadLibraries, valuesOf } from '../libraries.js';
import { featureClassSelect, LAYER_TYPES } from './admin-layers.js';

let seq = 0;
const uid = p => `${p}${++seq}`;
const TYPE_WORD = { asset: 'Asset', reference: 'Reference' };

// the panel's heading for a feature class code ("Land › Parcels") and its place in the Feature classes list
function headingOf(code) {
  const vals = valuesOf('feature_classes', { all: true }), v = code && vals.find(x => x.code === code);
  if (!v) return { head: 'No feature class', rank: 1e9 };
  const p = v.parent_id && vals.find(x => x.id === v.parent_id);
  return p ? { head: `${p.label} › ${v.label}`, rank: (Number(p.sort) || 0) * 1000 + (Number(v.sort) || 0) + 1 } : { head: v.label, rank: (Number(v.sort) || 0) * 1000 };
}

export function panelLayersSection() {
  const body = h('div', h('p.muted', 'Loading…'));
  let sets = [], sources = new Map(), counts = new Map();
  const load = async () => {
    try {
      await loadLibraries();
      const [{ data: ms }, { data: ls }, { data: inv }] = await Promise.all([
        select('map_sets', { select: 'id,code,name,definition,sort,feature_class', kind: 'eq.layer', order: 'sort.asc,id.asc' }),
        select('layer_sources', { select: 'id,key,label,kind,definition,min_zoom,max_zoom' }),
        select('v_asset_inventory', { select: 'asset_class', limit: 5000 })]);
      sets = ms || [];
      sources = new Map((ls || []).map(r => [r.key, r]));
      counts = new Map(); for (const r of inv || []) counts.set(r.asset_class, (counts.get(r.asset_class) || 0) + 1);
      draw();
    } catch (e) { clear(body, h('p.error', 'Could not load the layers.'), h('p.muted', e.message)); }
  };
  const save = async (s, patch, what) => {
    try { await update('map_sets', s.id, { ...patch, updated_at: new Date().toISOString() }); Object.assign(s, patch); await M.loadCatalog(); toast(what); return true; }
    catch (e) { toast(`Not saved: ${e.message}`, { error: true }); return false; }
  };
  const srcOf = s => s.definition?.source;
  const typeOf = s => srcOf(s) === 'assets' ? 'asset' : sources.get(srcOf(s))?.definition?.layer_type || 'reference';
  const classOf = s => (s.definition?.where || []).find(c => c.field === 'asset_class' && c.op === 'eq')?.value;
  const countOf = s => {
    if (srcOf(s) === 'assets') return classOf(s) ? counts.get(classOf(s)) ?? 0 : null;
    const n = Number(sources.get(srcOf(s))?.definition?.features);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const groups = () => {
    const g = new Map();
    for (const s of sets) { const { head, rank } = headingOf(s.feature_class); (g.get(head) || g.set(head, { rank, items: [] }).get(head)).items.push(s); }
    return [...g].sort((a, b) => a[1].rank - b[1].rank || a[0].localeCompare(b[0]));
  };
  // move a layer up or down among the layers under the same heading; the group's sorts are renumbered so they stay distinct
  const move = async (items, i, d) => {
    const j = i + d; if (j < 0 || j >= items.length) return;
    const base = Math.min(...items.map(x => Number(x.sort) || 0));
    const order = [...items]; [order[i], order[j]] = [order[j], order[i]];
    try {
      await Promise.all(order.map((s, k) => s.sort === base + k ? null : update('map_sets', s.id, { sort: base + k }).then(() => { s.sort = base + k; })));
      sets.sort((a, b) => (a.sort - b.sort) || a.id - b.id);
      await M.loadCatalog(); draw();
      body.querySelector(`[data-pl="${order[j].id}"] [data-move="${d < 0 ? 'up' : 'down'}"]`)?.focus();
    } catch (e) { toast(e.message, { error: true }); load(); }
  };
  const row = (s, i, items) => {
    const id = uid('pl'), src = SOURCES[srcOf(s)], lsrc = sources.get(srcOf(s));
    const shown = !s.definition?.archived, type = typeOf(s), n = countOf(s);
    const show = h('input', { type: 'checkbox', id: `${id}-on`, checked: shown, 'aria-label': `Show ${s.name} on the Layers panel`, onChange: async e => {
      const definition = { ...s.definition };
      if (e.target.checked) delete definition.archived; else definition.archived = new Date().toLocaleDateString('en-CA');
      if (!(await save(s, { definition }, e.target.checked ? `${s.name} is on the Layers panel` : `${s.name} hidden from the Layers panel (kept)`))) e.target.checked = !e.target.checked;
      draw();
    } });
    const name = h('input.pl-name', { value: s.name, 'aria-label': `Name of ${s.name}`, onChange: async e => {
      const v = e.target.value.trim();
      if (!v) { e.target.value = s.name; toast('A layer needs a name.', { error: true }); return; }
      await save(s, { name: v }, `Renamed to ${v}`);
    } });
    const fc = featureClassSelect({ 'aria-label': `Feature class of ${s.name}`, class: 'pl-fc', onChange: async e => {
      if (await save(s, { feature_class: e.target.value || null }, `${s.name} moved to ${headingOf(e.target.value).head}`)) draw();
    } }, s.feature_class);
    // the layer type lives in one place: an assets layer is always Asset; an uploaded layer's type is on its layer source
    const typeCtl = lsrc?.kind === 'gis'
      ? h('select.pl-type', { 'aria-label': `Layer type of ${s.name}`, onChange: async e => {
          try { const definition = { ...lsrc.definition, layer_type: e.target.value };
            await update('layer_sources', lsrc.id, { definition, updated_at: new Date().toISOString() }); lsrc.definition = definition;
            await M.loadCatalog(); toast(`${s.name}: ${TYPE_WORD[e.target.value]}`); draw();
          } catch (err) { toast(`Not saved: ${err.message}`, { error: true }); }
        } }, Object.entries(LAYER_TYPES).map(([k]) => h('option', { value: k, selected: k === type }, TYPE_WORD[k])))
      : h('span.pl-type-fixed', { title: srcOf(s) === 'assets' ? 'A layer of your assets is always an asset layer' : 'Set on uploaded layers' }, TYPE_WORD[type]);
    const color = h('input.pl-color', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(s.definition?.style?.color || '') ? s.definition.style.color : (M.PALETTE[s.id % M.PALETTE.length] || ''),
      'aria-label': `Colour of ${s.name}`, disabled: !!s.definition?.style?.by, title: s.definition?.style?.by ? 'Coloured by a field: change it on the panel' : 'Colour',
      onChange: e => save(s, { definition: { ...s.definition, style: { ...(s.definition?.style || {}), color: e.target.value } } }, `${s.name}: colour saved`) });
    const zoom = lsrc && (lsrc.min_zoom != null || lsrc.max_zoom != null) ? `zoom ${lsrc.min_zoom ?? 0}–${lsrc.max_zoom ?? 24}` : 'every zoom';
    return h('li.pl-row', { dataset: { pl: s.id }, class: shown ? 'pl-row' : 'pl-row is-hidden' },
      h('label.pl-on', { for: `${id}-on` }, show, h('span.sr-only', 'On the panel')),
      h('div.pl-main', name,
        h('span.pl-meta.muted.small', [src?.label || srcOf(s), n != null ? `${n.toLocaleString()} ${srcOf(s) === 'assets' ? (n === 1 ? 'thing' : 'things') : (n === 1 ? 'feature' : 'features')}` : null, src?.spatial === false ? 'table only' : zoom, shown ? null : 'hidden']
          .filter(Boolean).join(' · '))),
      fc, typeCtl, color,
      h('div.ls-order',
        h('button.icon-btn.sm', { type: 'button', dataset: { move: 'up' }, 'aria-label': `Move ${s.name} up`, disabled: i === 0, onClick: () => move(items, i, -1) }, icon('up', 16)),
        h('button.icon-btn.sm', { type: 'button', dataset: { move: 'down' }, 'aria-label': `Move ${s.name} down`, disabled: i === items.length - 1, onClick: () => move(items, i, 1) }, icon('down', 16))));
  };
  const draw = () => {
    const gs = groups(), hidden = sets.filter(s => s.definition?.archived).length;
    clear(body,
      h('p.muted.small', `${sets.length - hidden} on the panel${hidden ? `, ${hidden} hidden` : ''}. Turning a layer on or off for the map stays on the panel and is kept on each device.`),
      gs.map(([head, { items }]) => h('section.pl-group',
        h('h4.pl-head', head, h('span.head-n', String(items.length))),
        h('ul.pl-list', { 'aria-label': head }, items.map((s, i) => row(s, i, items))))));
  };
  load();
  return h('section.block.pl', h('h3', 'On the Layers panel'), body);
}
