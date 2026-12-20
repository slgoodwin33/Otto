// Shared left-panel parts (Samuel's spec, Dec 19: "same parts everywhere"). The Layers panel and the Work panel
// are both built from these:
//   • an Add form: what (a source, or an asset class) + conditions (all must hold) + name
//   • groups (asset class for asset layers, else the source's area), each with a toggle for the whole group
//   • a row per layer: toggle · symbol · name · count · table · ▸ (opens the style + filter editor)
//   • saved sets: Layers › Saved views, Work › Workspaces (which layers are on + where the map is)
import { h, clear, icon, toast } from '../util.js';
import { select, insert, remove } from '../api.js';
import * as M from '../map.js';
import { SOURCES, OPS, opsFor } from '../sources.js';
import { openAttributeTable } from './attribute-table.js';

let seq = 0;
const uid = p => `${p}${++seq}`;

// ───────────── conditions ─────────────
const choiceCache = new Map();
async function choicesFor(source, field) {
  const k = `${source.key}.${field.key}`;
  if (field.values) return field.values;
  if (choiceCache.has(k)) return choiceCache.get(k);
  const p = (async () => {
    try {
      if (field.from) {
        const { data } = await select(field.from.table, { select: field.from.col, order: `${field.from.col}.asc`, limit: 500 });
        return [...new Set(data.map(r => r[field.from.col]).filter(Boolean))];
      }
      const { data } = await select(source.table, { select: field.key, order: `${field.key}.asc`, limit: 1000, [field.key]: 'not.is.null' });
      return [...new Set(data.map(r => r[field.key]).filter(Boolean))];
    } catch { return []; }
  })();
  choiceCache.set(k, p);
  return p;
}

// Rows of "field · op · value". onChange(where) on every edit.
export function conditionEditor(source, where, onChange) {
  const list = (where || []).map(c => ({ ...c }));
  const root = h('div.cond-list', { role: 'group', 'aria-label': 'Conditions' });
  const draw = () => {
    clear(root,
      list.length ? null : h('p.muted.small', `Every ${source.label.toLowerCase()} row. Add a condition to narrow it.`),
      list.map((c, i) => {
        const field = source.fields.find(f => f.key === c.field) || source.fields[0];
        const ops = opsFor(field);
        if (!ops.includes(c.op)) c.op = ops[0];
        const id = uid('cv');
        const valueIn = ['empty', 'filled'].includes(c.op) ? null
          : field.type === 'bool' ? h('select.cond-val', { id, 'aria-label': 'Value', onChange: e => { c.value = e.target.value; onChange(list); } },
              ['true', 'false'].map(v => h('option', { value: v, selected: String(c.value) === v }, v === 'true' ? 'yes' : 'no')))
          : h('input.cond-val', { id, 'aria-label': 'Value', value: c.value ?? '', list: `${id}-dl`,
              type: ['date', 'datetime'].includes(field.type) ? 'date' : ['num', 'money'].includes(field.type) ? 'number' : 'text',
              placeholder: field.type === 'money' ? 'dollars' : 'value',
              onChange: e => { c.value = e.target.value; onChange(list); } });
        const dl = field.type === 'choice' || field.from ? h('datalist', { id: `${id}-dl` }) : null;
        if (dl) choicesFor(source, field).then(vs => vs.forEach(v => dl.append(h('option', { value: v }))));
        if (field.type === 'bool' && c.value == null) c.value = 'true';
        return h('div.cond', i ? h('span.cond-and', 'and') : h('span.cond-and', 'where'),
          h('select', { 'aria-label': 'Field', onChange: e => { c.field = e.target.value; c.value = ''; draw(); onChange(list); } },
            source.fields.map(f => h('option', { value: f.key, selected: f.key === field.key }, f.label))),
          h('select', { 'aria-label': 'Test', onChange: e => { c.op = e.target.value; draw(); onChange(list); } },
            ops.map(o => h('option', { value: o, selected: o === c.op }, OPS[o]))),
          valueIn, dl,
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Remove condition ${i + 1}`, onClick: () => { list.splice(i, 1); draw(); onChange(list); } }, icon('close', 14)));
      }),
      h('button.btn.ghost.sm', { type: 'button', onClick: () => { list.push({ field: source.fields[0].key, op: opsFor(source.fields[0])[0], value: '' }); draw(); onChange(list); } },
        icon('plus', 14), 'Add condition'));
  };
  draw();
  return root;
}

// ───────────── add form ─────────────
// Layers: pick an asset class (or any record type). Work: pick a record type and build conditions.
async function assetClasses() {
  try { const { data } = await select('asset_classes', { select: 'id,name,color,sort', order: 'sort.asc,name.asc' }); return data; } catch { return []; }
}
function addForm(kind, onDone) {
  const isWork = kind === 'work_layer';
  const st = { what: isWork ? 'tasks' : '', where: [], name: '' };
  const nameIn = h('input', { id: uid('ln'), placeholder: 'Layer name', 'aria-label': 'Layer name', onInput: e => { st.name = e.target.value; } });
  const condBox = h('div');
  const whatSel = h('select', { 'aria-label': 'What to show', onChange: e => pick(e.target.value) });
  function pick(v) {
    st.what = v;
    const [srcKey, cls] = v.split('|');
    const src = SOURCES[srcKey];
    if (!src) { clear(condBox); return; }
    st.where = cls ? [{ field: 'asset_class', op: 'eq', value: cls }] : [];
    nameIn.placeholder = cls || src.label;
    clear(condBox, h('p.form-label', 'Only rows where'), conditionEditor(src, st.where, w => { st.where = w; }));
  }
  const fill = async () => {
    const classes = isWork ? [] : await assetClasses();
    const spatial = Object.values(SOURCES).filter(s => s.spatial && s.key !== 'assets');
    const tableOnly = Object.values(SOURCES).filter(s => !s.spatial);
    clear(whatSel,
      isWork ? null : h('option', { value: '' }, 'Choose…'),
      classes.length ? h('optgroup', { label: 'Assets by class' },
        h('option', { value: 'assets' }, 'All assets'),
        classes.map(c => h('option', { value: `assets|${c.name}` }, c.name))) : h('option', { value: 'assets' }, 'Assets'),
      h('optgroup', { label: 'On the map' }, spatial.map(s => h('option', { value: s.key }, s.label))),
      h('optgroup', { label: 'Table only (no location)' }, tableOnly.map(s => h('option', { value: s.key }, s.label))));
    whatSel.value = st.what;
    pick(st.what);
  };
  fill();
  const box = h('form.add-form', { onSubmit: async e => {
    e.preventDefault();
    const [srcKey, cls] = st.what.split('|');
    if (!SOURCES[srcKey]) { toast('Choose what to show first', { error: true }); return; }
    const btn = box.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const key = await M.addLayer(kind, { name: st.name.trim() || cls || SOURCES[srcKey].label, source: srcKey,
        where: st.where.filter(c => c.field && (['empty', 'filled'].includes(c.op) || String(c.value ?? '') !== '')) });
      toast(`Added ${st.name.trim() || cls || SOURCES[srcKey].label}`);
      onDone(key);
      if (key) M.fitKeys([key]);
    } catch (err) { toast(`Could not add the layer: ${err.message}`, { error: true }); btn.disabled = false; }
  } },
    h('label.form-label', { for: nameIn.id }, isWork ? 'New work layer' : 'New layer'),
    h('div.form-row', whatSel),
    condBox,
    h('div.form-row', nameIn),
    h('div.row-actions', h('button.btn.primary.sm', { type: 'submit' }, 'Add'),
      h('button.btn.ghost.sm', { type: 'button', onClick: () => onDone(null) }, 'Cancel')));
  return box;
}

// ───────────── style + filter editor (the ▸ on a row) ─────────────
function editor(l, close) {
  const src = SOURCES[l.source];
  let where = l.where, name = l.title;
  const save = async patch => { try { await M.updateLayer(l.key, patch); } catch (e) { toast(`Could not save: ${e.message}`, { error: true }); } };
  const colorIn = h('input', { type: 'color', value: l.style.color, 'aria-label': 'Custom colour',
    onChange: e => save({ definition: { style: { ...l.style, color: e.target.value } } }) });
  const nameId = uid('en');
  return h('div.layer-editor', { role: 'group', 'aria-label': `${l.title} style and filter` },
    h('label.form-label', { for: nameId }, 'Name'),
    h('div.form-row', h('input', { id: nameId, value: l.title, onChange: e => { name = e.target.value.trim(); if (name) save({ name }); } })),
    src?.spatial ? [
      h('p.form-label', 'Colour'),
      h('div.swatches', { role: 'radiogroup', 'aria-label': 'Colour' }, M.PALETTE.map((c, i) => h('button.color-opt', { type: 'button', role: 'radio',
        'aria-checked': String(c.toLowerCase() === l.style.color.toLowerCase()), 'aria-label': M.PALETTE_NAMES[i], title: M.PALETTE_NAMES[i], style: { '--c': c },
        onClick: () => save({ definition: { style: { ...l.style, color: c } } }) })), colorIn),
      h('p.form-label', 'Symbol'),
      h('div.swatches', { role: 'radiogroup', 'aria-label': 'Symbol' }, M.SYMBOLS.map(s => h('button.sym-opt', { type: 'button', role: 'radio',
        'aria-checked': String(s === l.style.symbol), 'aria-label': s, title: s,
        onClick: () => save({ definition: { style: { ...l.style, symbol: s } } }) }, M.symbolSwatch(s, l.style.color, 20)))),
      h('p.form-label', 'Size'),
      h('div.swatches', { role: 'radiogroup', 'aria-label': 'Size' }, [['Small', 0.75], ['Medium', 1], ['Large', 1.4]].map(([lab, k]) =>
        h('button.size-opt', { type: 'button', role: 'radio', 'aria-checked': String(Number(l.style.size) === k),
          onClick: () => save({ definition: { style: { ...l.style, size: k } } }) }, lab)))
    ] : h('p.muted.small', 'This record type has no location: it opens as a table.'),
    src ? [h('p.form-label', 'Only rows where'), conditionEditor(src, where, w => { where = w; })] : null,
    h('div.row-actions',
      src ? h('button.btn.sm', { type: 'button', onClick: () => save({ definition: { where: where.filter(c => c.field && (['empty', 'filled'].includes(c.op) || String(c.value ?? '') !== '')) } }) }, 'Apply filter') : null,
      h('button.btn.ghost.sm', { type: 'button', onClick: close }, 'Done'),
      h('span.spacer'),
      h('button.btn.ghost.sm.danger', { type: 'button', onClick: async () => {
        if (!confirm(`Remove the layer "${l.title}"? Only the layer goes; the records stay.`)) return;
        try { await M.removeLayer(l.key); toast(`Removed ${l.title}`); } catch (e) { toast(e.message, { error: true }); }
      } }, icon('trash', 14), 'Remove layer')));
}

// ───────────── saved sets (views / workspaces) ─────────────
function savedSets(setKind, layerKind, label, hint) {
  const root = h('section.saved-sets');
  let rows = [];
  const load = async () => {
    try { ({ data: rows } = await select('map_sets', { select: 'id,code,name,definition', kind: `eq.${setKind}`, order: 'sort.asc,id.asc' })); } catch { rows = []; }
    draw();
  };
  const nameId = uid('sv');
  const draw = () => clear(root,
    h('h3', label),
    rows.length ? h('ul.set-list', rows.map(r => h('li',
      h('button.set-btn', { type: 'button', onClick: () => {
        const keys = (r.definition?.layers || []).filter(k => M.getLayer(k));
        M.onlyLayers(keys, layerKind);
        if (r.definition?.camera) M.setCamera(r.definition.camera);
        toast(`${r.name}: ${keys.length} ${keys.length === 1 ? 'layer' : 'layers'} on`);
      } }, h('span', r.name), h('span.muted.small', `${(r.definition?.layers || []).length} layers`)),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': `Remove ${r.name}`, onClick: async () => {
        if (!confirm(`Remove "${r.name}"? Its layers stay.`)) return;
        try { await remove('map_sets', r.id); load(); } catch (e) { toast(e.message, { error: true }); }
      } }, icon('close', 14))))) : h('p.muted.small', hint),
    h('form.form-row.inline', { onSubmit: async e => {
      e.preventDefault();
      const input = e.target.querySelector('input'); const name = input.value.trim();
      if (!name) return input.focus();
      const layers = M.getCatalog(layerKind).filter(l => M.isEnabled(l.key)).map(l => l.key);
      try {
        await insert('map_sets', { kind: setKind, name, sort: rows.length, definition: { layers, camera: M.getCamera() } });
        input.value = ''; toast(`Saved ${name}`); load();
      } catch (err) { toast(`Could not save: ${err.message}`, { error: true }); }
    } }, h('label.sr-only', { for: nameId }, `Name for a new ${label.toLowerCase().replace(/s$/, '')}`),
      h('input', { id: nameId, placeholder: `Save what's on as…` }), h('button.btn.sm', { type: 'submit' }, icon('save', 14), 'Save')));
  load();
  return root;
}

// ───────────── the panel ─────────────
// kind: 'layer' (Layers panel) or 'work_layer' (Work panel)
export function layerPanel({ kind, title, nav, intro, savedLabel, savedKind, savedHint, extra }) {
  const root = h('div.lp', { dataset: { kind } });
  let adding = false, editing = null;
  const draw = () => {
    const layers = M.getCatalog(kind);
    const groups = new Map();
    for (const l of layers) (groups.get(l.group) || groups.set(l.group, []).get(l.group)).push(l);
    const assetGroups = [...groups].filter(([, ls]) => ls.every(l => l.assetLayer));
    const otherGroups = [...groups].filter(([, ls]) => !ls.every(l => l.assetLayer));
    clear(root,
      h('div.lp-head', h('h2.page-title', title), h('span.spacer'),
        h('button.btn.sm', { type: 'button', 'aria-expanded': String(adding), onClick: () => { adding = !adding; draw(); if (adding) root.querySelector('.add-form select')?.focus(); } },
          icon('plus', 16), 'Add')),
      intro ? h('p.muted.small', intro) : null,
      adding ? addForm(kind, key => { adding = false; if (key) editing = null; draw(); }) : null,
      layers.length ? null : h('div.empty-note', h('p', kind === 'layer'
        ? 'No layers yet. Add one: pick an asset class (Furniture, Vehicle…) or another record type. Nothing from the old map is drawn until you add it.'
        : 'No work layers yet. A work layer is a filter, e.g. tasks where Activity is Repair and Asset is Jetta.')),
      assetGroups.length ? h('h3.layer-head', 'Assets by class') : null,
      assetGroups.map(([g, ls]) => groupSection(g, ls)),
      otherGroups.length && assetGroups.length ? h('h3.layer-head', 'Other layers') : null,
      otherGroups.map(([g, ls]) => groupSection(g, ls)),
      savedSets(savedKind, kind, savedLabel, savedHint),
      extra ? extra() : null);
  };
  const groupSection = (g, ls) => {
    const all = ls.every(l => M.isEnabled(l.key)), some = ls.some(l => M.isEnabled(l.key));
    const gid = uid('grp');
    const box = h('input', { type: 'checkbox', id: gid, checked: all, 'aria-label': `All ${g} layers`, onChange: e => M.setLayers(ls.map(l => l.key), e.target.checked) });
    box.indeterminate = some && !all;
    return h('section.layer-group', h('div.layer-class', box, h('label', { for: gid }, g), h('span.layer-n', `${ls.length}`)),
      ls.map(l => row(l)));
  };
  const row = l => {
    const fc = M.layerData(l.key);
    const n = M.isEnabled(l.key) ? (l.spatial ? fc?.features?.length : fc?.rows?.length) : null;
    const id = uid('lyr');
    const open = editing === l.key;
    return [h('div.layer-row.child', { dataset: { layer: l.key } },
      h('input', { type: 'checkbox', id, checked: M.isEnabled(l.key), onChange: e => M.setLayer(l.key, e.target.checked) }),
      h('label', { for: id }, l.spatial ? M.symbolSwatch(l.style.symbol, l.style.color, 16) : h('span.swatch.table-only', { 'aria-hidden': 'true' }, icon('table', 14)),
        h('span.layer-name', l.title), l.where.length ? h('span.filter-mark', { title: `${l.where.length} condition${l.where.length > 1 ? 's' : ''}` }, icon('filter', 12)) : null),
      h('span.layer-n', fc?.error ? '!' : n != null ? String(n) : ''),
      h('button.icon-btn.sm', { type: 'button', title: `${l.title}: attribute table`, 'aria-label': `Open ${l.title} attribute table`,
        onClick: () => { M.ensureLayers([l.key]); openAttributeTable(l.key, nav); } }, icon('table', 16)),
      h('button.icon-btn.sm.disclose', { type: 'button', 'aria-expanded': String(open), 'aria-label': `${l.title}: style and filter`, title: 'Style and filter',
        onClick: () => { editing = open ? null : l.key; draw(); } }, icon(open ? 'down' : 'right', 16))),
      open ? editor(l, () => { editing = null; draw(); }) : null];
  };
  draw();
  // Redraw on every layer change, except while he is typing in the panel; keep focus on the same control.
  M.onLayersChange(() => {
    const a = document.activeElement;
    if (root.contains(a) && (a.matches('input:not([type=checkbox]), select, textarea'))) return;
    const label = root.contains(a) ? a.getAttribute('aria-label') : null;
    draw();
    if (label) [...root.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === label)?.focus({ preventScroll: true });
  });
  return root;
}
