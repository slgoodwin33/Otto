// Shared left-panel parts (Samuel's spec, Dec 19: "same parts everywhere"; layout Dec 20 after his GIS app screenshots).
// The Layers panel and the Work panel are both built from these, top to bottom:
//   • a title bar with the collapse arrow
//   • the saved-set picker (Layers › saved views, Work › workspaces) with a ⋯ menu (save as new, update, delete);
//     a dot marks a set whose layers were changed since it was saved
//   • a count row (Layers: "2 of 5 layers on"; Work: "Show on the map" for every work layer) and "Add layer"
//   • collapsible groups (asset class, else the source's area), each with a tick for the whole group and on/total
//   • a row per layer: tick · symbol · name + what it shows (its conditions) · count · style (sliders) · ⋯ (zoom, table, remove)
import { h, clear, icon, toast, money, groupIcon } from '../util.js';
import { select, insert, update, remove } from '../api.js';
import * as M from '../map.js';
import { SOURCES, OPS, opsFor, valueOf, ageDays, isRelDate, relDateWords } from '../sources.js';
import { openAttributeTable } from './attribute-table.js';
import { openAddPage, kindFor, GROUP_ORDER } from './addlayer.js';
import { valuesOf } from '../libraries.js';
import { liveNote } from '../live.js';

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
              type: ['date', 'datetime'].includes(field.type) ? (isRelDate(c.value) ? 'text' : 'date') : ['num', 'money'].includes(field.type) ? 'number' : 'text',
              placeholder: field.type === 'money' ? 'dollars' : 'value',
              onChange: e => { c.value = e.target.value; onChange(list); } });
        const dl = field.type === 'choice' || field.from ? h('datalist', { id: `${id}-dl` }) : null;
        const rel = ['date', 'datetime'].includes(field.type) && !['empty', 'filled'].includes(c.op)
          ? h('button.btn.ghost.sm.rel-btn', { type: 'button', title: 'A rolling date, e.g. today-30 for 30 days ago',
              onClick: () => { c.value = isRelDate(c.value) ? '' : 'today-30'; draw(); onChange(list); } }, isRelDate(c.value) ? 'Pick a date' : 'Rolling date') : null;
        if (dl) choicesFor(source, field).then(vs => vs.forEach(v => dl.append(h('option', { value: v }))));
        if (field.type === 'bool' && c.value == null) c.value = 'true';
        return h('div.cond', i ? h('span.cond-and', 'and') : h('span.cond-and', 'where'),
          h('select', { 'aria-label': 'Field', onChange: e => { c.field = e.target.value; c.value = ''; draw(); onChange(list); } },
            source.fields.map(f => h('option', { value: f.key, selected: f.key === field.key }, f.label))),
          h('select', { 'aria-label': 'Test', onChange: e => { c.op = e.target.value; draw(); onChange(list); } },
            ops.map(o => h('option', { value: o, selected: o === c.op }, OPS[o]))),
          valueIn, dl, rel,
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Remove condition ${i + 1}`, onClick: () => { list.splice(i, 1); draw(); onChange(list); } }, icon('close', 14)));
      }),
      h('button.btn.ghost.sm', { type: 'button', onClick: () => { list.push({ field: source.fields[0].key, op: opsFor(source.fields[0])[0], value: '' }); draw(); onChange(list); } },
        icon('plus', 14), 'Add condition'));
  };
  draw();
  return root;
}

// ───────────── colour by a field: classes worked out from the layer's rows ─────────────
const BY_SIZES = [0.7, 0.85, 1, 1.2, 1.45];
const nice = v => { if (!v) return 0; const m = 10 ** Math.max(0, Math.floor(Math.log10(Math.abs(v))) - 1); return Math.round(v / m) * m; };
export function autoBy(l, fieldKey) {
  const src = SOURCES[l.source], f = src?.fields.find(x => x.key === fieldKey);
  if (!f) return null;
  const rows = M.layerData(l.key)?.rows || [];
  if (['num', 'money', 'date', 'datetime'].includes(f.type)) {
    const age = ['date', 'datetime'].includes(f.type);
    let vals = rows.map(r => valueOf(r, fieldKey)).filter(v => v != null && v !== '').map(v => (age ? ageDays(v) : Number(v))).filter(Number.isFinite);
    const abs = f.type === 'money' && vals.filter(v => v < 0).length > vals.length / 2;   // spending is stored as negative cents
    if (abs) vals = vals.map(Math.abs);
    vals.sort((a, b) => a - b);
    const q = p => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))];
    const breaks = vals.length > 4 ? [...new Set([0.2, 0.4, 0.6, 0.8].map(p => nice(q(p))))].filter((b, i, a) => b > (a[i - 1] ?? -Infinity)) : [];
    const colors = M.RAMP.slice(0, breaks.length + 1);
    return { mode: 'graduated', field: fieldKey, ...(abs ? { abs } : {}), ...(age ? { age } : {}), breaks,
      colors: age ? [...colors].reverse() : colors,   // dates: recent = hot
      sizes: BY_SIZES.slice(0, breaks.length + 1) };
  }
  const counts = new Map();
  for (const r of rows) { const v = valueOf(r, fieldKey); const k = v == null || v === '' ? null : String(v); if (k) counts.set(k, (counts.get(k) || 0) + 1); }
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
  return { mode: 'unique', field: fieldKey, values: Object.fromEntries(top.map(([k], i) => [k, M.PALETTE[i % M.PALETTE.length]])), other: M.OTHER_COLOR };
}
function byValueText(v, by, src) {
  const f = src?.fields.find(x => x.key === by.field);
  if (by.age) return `${Math.abs(v)} ${Math.abs(v) === 1 ? 'day' : 'days'}${v < 0 ? ' ahead' : ''}`;
  if (f?.type === 'money') return money(v).replace(/^[−-]/, '');
  return Number(v).toLocaleString();
}
export function legend(l) {
  const src = SOURCES[l.source], items = M.legendFor(l, (v, by) => byValueText(v, by, src));
  if (!items.length) return null;
  const f = src?.fields.find(x => x.key === l.style.by.field);
  return h('div.legend', { role: 'group', 'aria-label': `${l.title} legend` },
    h('p.legend-head', `Colour by ${f?.label || l.style.by.field}${l.style.by.age ? ' (age)' : ''}`),
    h('ul', items.map(it => h('li', h('span.lg-dot', { 'aria-hidden': 'true', style: { background: it.color, width: `${Math.round(10 * (it.size || 1))}px`, height: `${Math.round(10 * (it.size || 1))}px` } }), it.label))));
}
export const rampSwatch = by => {
  const cols = by.mode === 'unique' ? Object.values(by.values || {}).slice(0, 6) : by.colors || [];
  return h('span.swatch.ramp', { 'aria-hidden': 'true', style: { background: cols.length > 1
    ? (by.mode === 'unique' ? `conic-gradient(${cols.join(', ')})` : `linear-gradient(135deg, ${cols.join(', ')})`) : cols[0] || M.OTHER_COLOR } });
};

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
      h('label.form-label', { for: `${nameId}-by` }, 'Colour by'),
      h('div.form-row', h('select', { id: `${nameId}-by`, onChange: e => {
        const by = e.target.value ? autoBy(l, e.target.value) : null;
        const { by: _old, ...rest } = l.style;
        save({ definition: { style: by ? { ...rest, by } : rest } });
      } }, h('option', { value: '' }, 'One colour'),
        src.fields.filter(f => f.type !== 'text' || f.from).map(f => h('option', { value: f.key, selected: l.style.by?.field === f.key },
          `${f.label}${['num', 'money'].includes(f.type) ? ' (graduated)' : ['date', 'datetime'].includes(f.type) ? ' (by age)' : ' (by value)'}`)))),
      l.style.by ? legend(l) : null,
      l.style.by ? null : h('p.form-label', 'Colour'),
      l.style.by ? null : h('div.swatches', { role: 'radiogroup', 'aria-label': 'Colour' }, M.PALETTE.map((c, i) => h('button.color-opt', { type: 'button', role: 'radio',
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

// ───────────── ⋯ menus ─────────────
// items() is built each time the menu opens: [{ label, icon, onClick, danger }] (falsy entries are skipped)
function menuButton(label, items) {
  const wrap = h('div.menu-wrap');
  let menu = null;
  const outside = e => { if (!wrap.contains(e.target)) close(); };
  const close = focus => {
    if (!menu) return;
    menu.remove(); menu = null; btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    if (focus) btn.focus();
  };
  const open = () => {
    menu = h('ul.pop-menu', { role: 'menu', 'aria-label': label, onKeydown: e => {
      const its = [...menu.querySelectorAll('[role=menuitem]')], i = its.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); its[(i + (e.key === 'ArrowDown' ? 1 : -1) + its.length) % its.length].focus(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); its[e.key === 'Home' ? 0 : its.length - 1].focus(); }
      else if (e.key === 'Tab') close();
    } }, items().filter(Boolean).map(it => h('li', { role: 'none' },
      h(it.danger ? 'button.pop-item.danger' : 'button.pop-item', { type: 'button', role: 'menuitem', tabindex: '-1',
        onClick: () => { close(true); it.onClick(); } }, it.icon ? icon(it.icon, 16) : h('span.pop-gap'), it.label))));
    wrap.append(menu); btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    menu.querySelector('[role=menuitem]')?.focus();
  };
  const btn = h('button.icon-btn.sm.more-btn', { type: 'button', 'aria-label': label, title: label, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    onClick: () => (menu ? close(true) : open()) }, icon('more', 18));
  wrap.append(btn);
  return wrap;
}

// ───────────── saved sets: the picker (map views + workspaces) ─────────────
// One list (Samuel, Dec 21): ready-made map views and workspaces, and "save a workspace from how the map is arranged":
// a saved workspace keeps every layer that is on (map and work layers), the camera, the basemap and 3D.
function setPicker() {
  const LS = 'otto.next.set';
  const root = h('div.lp-pick');
  let rows = [], saving = false, cur = '';
  try { cur = localStorage.getItem(LS) || localStorage.getItem('otto.next.set.view') || ''; } catch { /* ignore */ }
  const remember = v => { cur = v ? String(v) : ''; try { localStorage.setItem(LS, cur); } catch { /* ignore */ } };
  const current = () => rows.find(r => String(r.id) === cur);
  const onNow = () => M.getCatalog().filter(l => M.isEnabled(l.key)).map(l => l.key);
  const changed = r => { const now = new Set(onNow()), saved = (r.definition?.layers || []).filter(k => M.getLayer(k)); return now.size !== saved.length || saved.some(k => !now.has(k)); };
  const arrangement = () => ({ layers: onNow(), camera: M.getCamera(), basemap: M.getBasemap(), pitch: M.isPitched() });
  const apply = async r => {
    const d = r.definition || {};
    const keys = (d.layers || []).filter(k => M.getLayer(k));
    M.onlyLayers(keys);
    if (d.basemap && d.basemap !== M.getBasemap()) M.setBasemap(d.basemap);
    toast(`${r.name}: ${keys.length} ${keys.length === 1 ? 'layer' : 'layers'} on`);
    if (d.camera) M.setCamera(d.camera);
    else if (d.fit !== false) {   // ready-made ones have no saved camera: zoom to what they show
      await Promise.all(keys.map(k => (M.layerData(k) ? null : M.loadLayer(k))));
      M.fitKeys(keys);
    }
    if (d.pitch != null && d.pitch !== M.isPitched()) document.dispatchEvent(new CustomEvent('otto:pitch', { detail: d.pitch }));
  };
  const allRows = () => rows;
  const load = async () => {
    try { ({ data: rows } = await select('map_sets', { select: 'id,code,kind,name,definition', kind: 'in.(view,workspace)', order: 'sort.asc,id.asc' })); } catch { rows = []; }
    if (cur && !current()) remember('');
    draw();
  };
  const selId = uid('set'), nameId = uid('sv');
  const draw = () => {
    const r = current();
    // a view or workspace whose layers are all archived would turn nothing on: it leaves the list (and comes back with its layers)
    const have = new Set(M.getCatalog().map(l => l.key));
    const rows = allRows().filter(x => x === r || !(x.definition?.layers || []).length || x.definition.layers.some(k => have.has(k)));
    const mine = rows.filter(x => x.kind === 'workspace' && !x.definition?.preset && x.definition?.camera);
    const ready = k => rows.filter(x => x.kind === k && !mine.includes(x));
    const opts = list => list.map(x => h('option', { value: x.id, selected: String(x.id) === cur }, x.name));
    clear(root,
      h('div.pick-line',
        h('label.sr-only', { for: selId }, 'Workspace'),
        h('div.pick-box', { class: r ? 'pick-box on' : 'pick-box' }, icon('map', 18),
          h('select.pick-sel', { id: selId, onChange: e => { remember(e.target.value); const x = current(); if (x) apply(x); draw(); } },
            h('option', { value: '' }, rows.length ? 'Choose a workspace or view' : 'No saved workspaces yet'),
            mine.length ? h('optgroup', { label: 'My workspaces' }, opts(mine)) : null,
            ready('workspace').length ? h('optgroup', { label: 'Workspaces' }, opts(ready('workspace'))) : null,
            ready('view').length ? h('optgroup', { label: 'Map views' }, opts(ready('view'))) : null),
          r && changed(r) ? h('span.pick-dot', { title: 'Changed since it was saved' }, h('span.sr-only', `${r.name} changed since it was saved`)) : null,
          h('span.pick-caret', icon('down', 16))),
        menuButton('Workspace options', () => [
          { label: 'Save the map as a new workspace', icon: 'save', onClick: () => { saving = true; draw(); root.querySelector('.pick-save input')?.focus(); } },
          r ? { label: `Update "${r.name}" with the map as it is`, icon: 'layers', onClick: async () => {
            try { await update('map_sets', r.id, { definition: { ...r.definition, ...arrangement() } }); toast(`Updated ${r.name}`); load(); }
            catch (e) { toast(`Could not update: ${e.message}`, { error: true }); }
          } } : null,
          r ? { label: `Delete "${r.name}"`, icon: 'trash', danger: true, onClick: async () => {
            if (!confirm(`Delete "${r.name}"? Its layers stay.`)) return;
            try { await remove('map_sets', r.id); remember(''); toast(`Deleted ${r.name}`); load(); } catch (e) { toast(e.message, { error: true }); }
          } } : null])),
      saving ? h('form.pick-save', { onSubmit: async e => {
        e.preventDefault();
        const input = e.target.querySelector('input'); const name = input.value.trim();
        if (!name) return input.focus();
        try {
          const made = await insert('map_sets', { kind: 'workspace', name, sort: -1, definition: arrangement() });
          const row = Array.isArray(made) ? made[0] : made;
          if (row?.id != null) remember(row.id);
          saving = false; toast(`Saved ${name}`); load();
        } catch (err) { toast(`Could not save: ${err.message}`, { error: true }); }
      } }, h('label.sr-only', { for: nameId }, 'Name for the new workspace'),
        h('input', { id: nameId, placeholder: 'Workspace name', onKeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); saving = false; draw(); } } }),
        h('button.btn.primary.sm', { type: 'submit' }, 'Save'),
        h('button.btn.ghost.sm', { type: 'button', onClick: () => { saving = false; draw(); } }, 'Cancel')) : null);
  };
  root.refresh = draw;
  load();
  return root;
}

// What a layer shows, in words: "Tasks where Activity is Repair and Asset is ZZ Jetta"
function describe(l) {
  const src = SOURCES[l.source];
  if (!src) return '';
  const conds = (l.where || []).map(c => {
    const f = src.fields.find(x => x.key === c.field);
    const v = ['empty', 'filled'].includes(c.op) ? '' : ` ${c.value === true || c.value === 'true' ? 'yes' : c.value === false || c.value === 'false' ? 'no' : isRelDate(c.value) ? relDateWords(c.value) : f?.type === 'money' ? `$${c.value}` : c.value}`;
    return `${f?.label || c.field} ${OPS[c.op] || c.op}${v}`;
  });
  return (conds.length ? `${src.label} where ${conds.join(' and ')}` : src.label) + (src.spatial ? '' : ' · table only');
}

// a map layer's own conditions ("where Town is Beverly"), leaving out the feature class its heading already names
function conditionsOf(l) {
  const src = SOURCES[l.source];
  const where = (l.where || []).filter(c => !(c.field === 'asset_class' && c.op === 'eq'));
  if (!src || !where.length) return src && !src.spatial ? 'table only' : '';
  return describe({ ...l, where }).replace(/^.*? where /, 'where ');
}

// ───────────── the panel ─────────────
// One panel for map layers and work layers (Samuel, Dec 21: "merge Layers and Work into one Layers button").
const LS_COLLAPSED = 'otto.next.collapsed';
let collapsed;
try { collapsed = new Set(JSON.parse(localStorage.getItem(LS_COLLAPSED) || '[]')); } catch { collapsed = new Set(); }
const saveCollapsed = () => { try { localStorage.setItem(LS_COLLAPSED, JSON.stringify([...collapsed])); } catch { /* ignore */ } };

// Every base layer is always in the panel (Samuel, Dec 27: "have every base system layer already on the panel"): one per asset
// class with assets, and one per layer type in js/sources.js. One he hasn't made yet shows unticked; ticking it makes it.
let classLoad = null;
function assetClasses() {
  if (!classLoad) classLoad = Promise.all([
    select('asset_classes', { select: 'id,name,color,sort', order: 'sort.asc,name.asc' }),
    select('v_asset_inventory', { select: 'asset_class', limit: 5000 })])
    .then(([{ data: cls }, { data: inv }]) => {
      const n = new Map(); for (const r of inv || []) n.set(r.asset_class, (n.get(r.asset_class) || 0) + 1);
      return (cls || []).filter(c => n.get(c.name)).map(c => ({ ...c, n: n.get(c.name) }));
    }).catch(() => { classLoad = null; return []; });
  return classLoad;
}
const classOf = l => (l.where || []).find(c => c.field === 'asset_class' && c.op === 'eq')?.value;
function baseLayers(classes, layers) {
  const out = [];
  for (const c of classes) if (!layers.some(l => l.source === 'assets' && classOf(l) === c.name))
    out.push({ id: `cls:${c.name}`, section: 'assets', group: c.name, title: c.name, source: 'assets', where: [{ field: 'asset_class', op: 'eq', value: c.name }], color: c.color, sort: c.sort });
  for (const s of Object.values(SOURCES)) {
    if (s.key === 'assets' || s.hidden || layers.some(l => l.source === s.key)) continue;
    out.push({ id: `src:${s.key}`, section: kindFor(s.key) === 'work_layer' ? 'work' : 'map', group: s.group || 'Other', title: s.label, source: s.key, where: [] });
  }
  return out;
}

export function layerPanel({ nav, title = 'Layers' }) {
  const root = h('div.lp');
  const picker = setPicker();
  let editing = null, classes = [];
  assetClasses().then(c => { classes = c; draw(); });
  // Samuel, Dec 28: "on the layer panel everything is organized by the feature class", and only what he has uploaded:
  // one Layers section grouped by feature class (in the Feature classes list's order); the Work layers below stay as they were
  const SECTIONS = [['map', 'Layers'], ['work', 'Work layers']];
  const sectionOf = l => (l.kind === 'work_layer' ? 'work' : 'map');
  // Samuel, Dec 28: "they should all be called layers but be separated clearly by feature class": each map layer sits under
  // its own feature class (Land › Parcels under its own heading, not folded into Land), in the Feature classes list's order
  const ranks = new Map();
  const headingOf = l => {
    const vals = valuesOf('feature_classes', { all: true }), v = l.featureClass && vals.find(x => x.code === l.featureClass);
    if (!v || l.featureClass === 'imported') return l.group;
    const p = v.parent_id && vals.find(x => x.id === v.parent_id);
    const head = p ? `${p.label} › ${v.label}` : v.label;
    ranks.set(head, p ? (Number(p.sort) || 0) * 1000 + (Number(v.sort) || 0) + 1 : (Number(v.sort) || 0) * 1000);
    return head;
  };
  const rankOf = (sec, g) => {
    if (sec === 'work') return GROUP_ORDER.indexOf(g) + 1 || 999;
    if (ranks.has(g)) return ranks.get(g);
    const v = valuesOf('feature_classes', { all: true }).find(x => x.label === g && !x.parent_id);
    return v ? (Number(v.sort) || 0) * 1000 : 1e6 + (GROUP_ORDER.indexOf(g) + 1 || 999);
  };
  const draw = () => {
    const layers = M.getCatalog();
    const on = layers.filter(l => M.isEnabled(l.key)).length;
    const groups = new Map();   // "section|group" → layers and base layers not made yet
    const put = (k, x) => (groups.get(k) || groups.set(k, []).get(k)).push(x);
    for (const l of layers) put(`${sectionOf(l)}|${sectionOf(l) === 'map' ? headingOf(l) : l.group}`, l);
    for (const b of baseLayers(classes, layers)) if (b.section === 'work') put(`${b.section}|${b.group}`, { base: b });   // built-in suggestions: Work only (Add layer has the rest)
    const order = [...groups.keys()].sort((a, b) => { const [sa, ga] = a.split('|'), [sb, gb] = b.split('|'); return rankOf(sa, ga) - rankOf(sb, gb) || ga.localeCompare(gb); });
    const sorted = new Map(order.map(k => [k, groups.get(k)]));
    groups.clear(); for (const [k, v] of sorted) groups.set(k, v);
    const groupKeys = [...groups.keys()].map(k => `g:${k}`);
    const allClosed = groupKeys.length > 0 && groupKeys.every(k => collapsed.has(k));
    picker.refresh();
    clear(root,
      h('div.lp-bar', h('h2.lp-title', title),
        h('button.icon-btn.sm.lp-collapse', { type: 'button', 'aria-label': `Close ${title}`, title: `Close ${title}`,
          onClick: () => root.dispatchEvent(new CustomEvent('side:close', { bubbles: true })) }, icon('left', 18))),
      h('div.lp-scroll',
        picker,
        h('div.lp-count', h('span.lp-n', layers.length ? `${on} of ${layers.length} ${layers.length === 1 ? 'layer' : 'layers'} on` : 'No layers'),
          h('span.spacer'),
          groupKeys.length ? h('button.btn.ghost.sm.collapse-all', { type: 'button', onClick: () => {
            if (allClosed) groupKeys.forEach(k => collapsed.delete(k)); else groupKeys.forEach(k => collapsed.add(k));
            saveCollapsed(); draw();
          } }, icon(allClosed ? 'down' : 'up', 14), allClosed ? 'Expand all' : 'Collapse all') : null,
          h('button.btn.sm.add-btn', { type: 'button', 'aria-haspopup': 'dialog', onClick: () => openAddPage(nav) }, icon('plus', 16), 'Add layer')),
        SECTIONS.map(([sk, label]) => {
          const gs = [...groups].filter(([k]) => k.startsWith(`${sk}|`));
          if (!gs.length) return null;
          return [h('h3.layer-head', label, h('span.head-n', String(gs.reduce((n, [, ls]) => n + ls.length, 0)))),
            gs.map(([k, ls]) => groupSection(k, ls))];
        })));
  };
  const groupSection = (gk, items) => {
    const g = gk.split('|').slice(1).join('|');
    const key = `g:${gk}`, open = !collapsed.has(key);
    const ls = items.filter(x => !x.base), bases = items.filter(x => x.base).map(x => x.base);
    const n = ls.filter(l => M.isEnabled(l.key)).length;
    const gid = uid('grp');
    const box = h('input', { type: 'checkbox', checked: !bases.length && n === ls.length, 'aria-label': `Show all ${g}`, onChange: async e => {
      M.setLayers(ls.map(l => l.key), e.target.checked);
      if (e.target.checked) for (const b of bases) await makeBase(b);
    } });
    box.indeterminate = n > 0 && (n < ls.length || bases.length > 0);
    return h('section.layer-group',
      h('div.layer-class', box,
        h('button.group-toggle', { type: 'button', 'aria-expanded': String(open), 'aria-controls': gid,
          onClick: () => { if (open) collapsed.add(key); else collapsed.delete(key); saveCollapsed(); draw(); } },
          h('span.group-icon', icon(groupIcon(g.split(' › ')[0]), 16)),
          h('span.group-name', g.includes(' › ') ? [h('span.group-parent', `${g.split(' › ')[0]} › `), g.split(' › ').slice(1).join(' › ')] : g),
          h('span.group-n', `${n}/${items.length}`), icon(open ? 'down' : 'right', 16))),
      h('div.group-list', { id: gid, hidden: !open }, items.map(x => x.base ? baseRow(x.base) : row(x))));
  };
  // a base layer not made yet: ticking it saves it as a layer (map_sets) and turns it on
  const makeBase = async b => {
    try {
      const key = await M.addLayer(kindFor(b.source), { name: b.title, source: b.source, where: b.where, style: b.color ? { color: b.color } : undefined });
      if (key) M.setLayer(key, true);
    } catch (err) { toast(`Could not add ${b.title}: ${err.message}`, { error: true }); draw(); }
  };
  const baseRow = b => {
    const id = uid('base'), src = SOURCES[b.source];
    return h('div.layer-row.base-row', { dataset: { base: b.id } },
      h('input', { type: 'checkbox', id, onChange: e => { e.target.disabled = true; makeBase(b); } }),
      h('label', { for: id }, src?.spatial ? M.symbolSwatch('circle', b.color || M.OTHER_COLOR, 16) : h('span.swatch.table-only', { 'aria-hidden': 'true' }, icon('table', 14)),
        h('span.layer-text', h('span.layer-name', b.title))),
      h('span.layer-n'), h('span.lp-gap'), h('span.lp-gap'));   // keeps the columns of a made layer's row
  };
  const row = l => {
    const fc = M.layerData(l.key);
    const n = M.isEnabled(l.key) && l.geometry_type !== 'raster' ? (l.spatial && l.kind !== 'work_layer' && !l.assetLayer ? fc?.features?.length : fc?.rows?.length) : null;   // work and asset layers count every matching record
    const noLoc = l.assetLayer && fc?.rows ? fc.rows.length - (fc.features?.length || 0) : 0;
    const id = uid('lyr');
    const open = editing === l.key;
    const sub = l.kind === 'work_layer' ? describe(l) : [conditionsOf(l), noLoc ? `${noLoc} with no location` : '', M.isEnabled(l.key) ? liveNote(l.key) : ''].filter(Boolean).join(' · ');
    return [h('div.layer-row', { dataset: { layer: l.key } },
      h('input', { type: 'checkbox', id, checked: M.isEnabled(l.key), onChange: e => M.setLayer(l.key, e.target.checked) }),
      h('label', { for: id }, !l.spatial ? h('span.swatch.table-only', { 'aria-hidden': 'true' }, icon('table', 14)) : l.style.by ? rampSwatch(l.style.by) : M.symbolSwatch(l.style.symbol, l.style.color, 16),
        h('span.layer-text', h('span.layer-name', l.title, l.layerType === 'asset' && l.kind !== 'work_layer' ? h('span.badge.layer-type', 'Asset') : null), sub ? h('span.layer-sub', { title: sub }, sub) : null)),
      h('span.layer-n', fc?.zoomIn && M.isEnabled(l.key) ? { title: `Zoom in to see it (from zoom ${fc.zoomIn})` } : {}, fc?.error ? '!' : fc?.zoomIn && M.isEnabled(l.key) ? h('span.small', `zoom ${fc.zoomIn}+`) : n != null ? String(n) + (fc?.more ? '+' : '') : ''),
      h('button.icon-btn.sm.disclose', { type: 'button', 'aria-expanded': String(open), 'aria-label': `${l.title}: style and filter`, title: 'Style and filter',
        onClick: () => { editing = open ? null : l.key; draw(); } }, icon('sliders', 18)),
      menuButton(`More for ${l.title}`, () => [
        l.spatial ? { label: 'Zoom to layer', icon: 'fit', onClick: () => { M.ensureLayers([l.key]); setTimeout(() => M.fitKeys([l.key]), 300); } } : null,
        { label: 'Attribute table', icon: 'table', onClick: () => { M.ensureLayers([l.key]); openAttributeTable(l.key, nav); } },
        { label: 'Remove layer', icon: 'trash', danger: true, onClick: async () => {
          if (!confirm(`Remove the layer "${l.title}"? Only the layer goes; the records stay.`)) return;
          try { await M.removeLayer(l.key); toast(`Removed ${l.title}`); } catch (e) { toast(e.message, { error: true }); }
        } }])),
      open ? editor(l, () => { editing = null; draw(); }) : null];
  };
  draw();
  // Redraw on every layer change, except while he is typing in the panel; keep focus on the same control.
  M.onLayersChange(() => {
    const a = document.activeElement;
    if (root.contains(a) && (a.matches('input:not([type=checkbox]), select, textarea') || a.closest('.pop-menu'))) return;
    const label = root.contains(a) ? a.getAttribute('aria-label') : null;
    draw();
    if (label) [...root.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === label)?.focus({ preventScroll: true });
  });
  return root;
}
