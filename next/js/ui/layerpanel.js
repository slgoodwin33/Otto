// Shared left-panel parts (Samuel's spec, Dec 19: "same parts everywhere"; layout Dec 20 after his GIS app screenshots).
// The Layers panel and the Work panel are both built from these, top to bottom:
//   • a title bar with the collapse arrow
//   • the saved-set picker (Layers › saved views, Work › workspaces) with a ⋯ menu (save as new, update, delete);
//     a dot marks a set whose layers were changed since it was saved
//   • a count row (Layers: "2 of 5 layers on"; Work: "Show on the map" for every work layer) and "Add layer"
//   • collapsible groups (asset class, else the source's area), each with a tick for the whole group and on/total
//   • a row per layer: tick · symbol · name + what it shows (its conditions) · count · style (sliders) · ⋯ (zoom, table, remove)
import { h, clear, icon, toast, money } from '../util.js';
import { select, insert, update, remove } from '../api.js';
import * as M from '../map.js';
import { SOURCES, OPS, opsFor, valueOf, ageDays, isRelDate, relDateWords } from '../sources.js';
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
function legend(l) {
  const src = SOURCES[l.source], items = M.legendFor(l, (v, by) => byValueText(v, by, src));
  if (!items.length) return null;
  const f = src?.fields.find(x => x.key === l.style.by.field);
  return h('div.legend', { role: 'group', 'aria-label': `${l.title} legend` },
    h('p.legend-head', `Colour by ${f?.label || l.style.by.field}${l.style.by.age ? ' (age)' : ''}`),
    h('ul', items.map(it => h('li', h('span.lg-dot', { 'aria-hidden': 'true', style: { background: it.color, width: `${Math.round(10 * (it.size || 1))}px`, height: `${Math.round(10 * (it.size || 1))}px` } }), it.label))));
}
const rampSwatch = by => {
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

// ───────────── saved sets: the picker (views / workspaces) ─────────────
function setPicker(setKind, layerKind, noun) {
  const LS = `otto.next.set.${setKind}`;
  const root = h('div.lp-pick');
  let rows = [], saving = false, cur = '';
  try { cur = localStorage.getItem(LS) || ''; } catch { /* ignore */ }
  const remember = v => { cur = v ? String(v) : ''; try { localStorage.setItem(LS, cur); } catch { /* ignore */ } };
  const current = () => rows.find(r => String(r.id) === cur);
  const onNow = () => M.getCatalog(layerKind).filter(l => M.isEnabled(l.key)).map(l => l.key);
  const changed = r => { const now = new Set(onNow()), saved = (r.definition?.layers || []).filter(k => M.getLayer(k)); return now.size !== saved.length || saved.some(k => !now.has(k)); };
  const apply = async r => {
    const keys = (r.definition?.layers || []).filter(k => M.getLayer(k));
    M.onlyLayers(keys, layerKind);
    toast(`${r.name}: ${keys.length} ${keys.length === 1 ? 'layer' : 'layers'} on`);
    if (r.definition?.camera) M.setCamera(r.definition.camera);
    else if (r.definition?.fit !== false) {   // preset views have no saved camera: zoom to what they show
      await Promise.all(keys.map(k => (M.layerData(k) ? null : M.loadLayer(k))));
      M.fitKeys(keys);
    }
  };
  const load = async () => {
    try { ({ data: rows } = await select('map_sets', { select: 'id,code,name,definition', kind: `eq.${setKind}`, order: 'sort.asc,id.asc' })); } catch { rows = []; }
    if (cur && !current()) remember('');
    draw();
  };
  const selId = uid('set'), nameId = uid('sv');
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  const draw = () => {
    const r = current();
    clear(root,
      h('div.pick-line',
        h('label.sr-only', { for: selId }, Noun),
        h('div.pick-box', { class: r ? 'pick-box on' : 'pick-box' }, icon(setKind === 'view' ? 'map' : 'work', 18),
          h('select.pick-sel', { id: selId, onChange: e => { remember(e.target.value); const x = current(); if (x) apply(x); draw(); } },
            h('option', { value: '' }, rows.length ? `No ${noun} chosen` : `No saved ${noun}s yet`),
            rows.map(x => h('option', { value: x.id, selected: String(x.id) === cur }, x.name))),
          r && changed(r) ? h('span.pick-dot', { title: `Changed since the ${noun} was saved` }, h('span.sr-only', `${r.name} changed since it was saved`)) : null,
          h('span.pick-caret', icon('down', 16))),
        menuButton(`${Noun} options`, () => [
          { label: `Save what's on as a new ${noun}`, icon: 'save', onClick: () => { saving = true; draw(); root.querySelector('.pick-save input')?.focus(); } },
          r ? { label: `Update "${r.name}" with what's on`, icon: 'layers', onClick: async () => {
            try { await update('map_sets', r.id, { definition: { ...r.definition, layers: onNow(), camera: M.getCamera() } }); toast(`Updated ${r.name}`); load(); }
            catch (e) { toast(`Could not update: ${e.message}`, { error: true }); }
          } } : null,
          r ? { label: `Delete "${r.name}"`, icon: 'trash', danger: true, onClick: async () => {
            if (!confirm(`Delete the ${noun} "${r.name}"? Its layers stay.`)) return;
            try { await remove('map_sets', r.id); remember(''); toast(`Deleted ${r.name}`); load(); } catch (e) { toast(e.message, { error: true }); }
          } } : null])),
      saving ? h('form.pick-save', { onSubmit: async e => {
        e.preventDefault();
        const input = e.target.querySelector('input'); const name = input.value.trim();
        if (!name) return input.focus();
        try {
          const made = await insert('map_sets', { kind: setKind, name, sort: rows.length, definition: { layers: onNow(), camera: M.getCamera() } });
          const row = Array.isArray(made) ? made[0] : made;
          if (row?.id != null) remember(row.id);
          saving = false; toast(`Saved ${name}`); load();
        } catch (err) { toast(`Could not save: ${err.message}`, { error: true }); }
      } }, h('label.sr-only', { for: nameId }, `Name for the new ${noun}`),
        h('input', { id: nameId, placeholder: `${Noun} name`, onKeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); saving = false; draw(); } } }),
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

// ───────────── the panel ─────────────
// kind: 'layer' (Layers panel) or 'work_layer' (Work panel)
const LS_COLLAPSED = 'otto.next.collapsed';
let collapsed;
try { collapsed = new Set(JSON.parse(localStorage.getItem(LS_COLLAPSED) || '[]')); } catch { collapsed = new Set(); }
const saveCollapsed = () => { try { localStorage.setItem(LS_COLLAPSED, JSON.stringify([...collapsed])); } catch { /* ignore */ } };

export function layerPanel({ kind, title, nav, savedKind, noun }) {
  const isWork = kind === 'work_layer';
  const root = h('div.lp', { dataset: { kind } });
  const picker = setPicker(savedKind, kind, noun);
  let adding = false, editing = null;
  const draw = () => {
    const layers = M.getCatalog(kind);
    const on = layers.filter(l => M.isEnabled(l.key)).length;
    const groups = new Map();
    for (const l of layers) (groups.get(l.group) || groups.set(l.group, []).get(l.group)).push(l);
    const assetGroups = [...groups].filter(([, ls]) => ls.every(l => l.assetLayer));
    const otherGroups = [...groups].filter(([, ls]) => !ls.every(l => l.assetLayer));
    const addBtn = h('button.btn.sm.add-btn', { type: 'button', 'aria-expanded': String(adding),
      onClick: () => { adding = !adding; draw(); if (adding) root.querySelector('.add-form select')?.focus(); } },
      icon('plus', 16), isWork ? 'Add work layer' : 'Add layer');
    let showAll = null;
    if (isWork) {
      const sid = uid('show');
      const box = h('input', { type: 'checkbox', id: sid, checked: layers.length > 0 && on === layers.length, disabled: !layers.length,
        onChange: e => M.setLayers(layers.map(l => l.key), e.target.checked) });
      box.indeterminate = on > 0 && on < layers.length;
      showAll = h('label.show-all', { for: sid }, box, 'Show on the map');
    }
    picker.refresh();
    clear(root,
      h('div.lp-bar', h('h2.lp-title', title),
        h('button.icon-btn.sm.lp-collapse', { type: 'button', 'aria-label': `Close ${title}`, title: `Close ${title}`,
          onClick: () => root.dispatchEvent(new CustomEvent('side:close', { bubbles: true })) }, icon('left', 18))),
      h('div.lp-scroll',
        picker,
        h('div.lp-count', isWork ? showAll : h('span.lp-n', layers.length ? `${on} of ${layers.length} ${layers.length === 1 ? 'layer' : 'layers'} on` : 'No layers'),
          h('span.spacer'), addBtn),
        adding ? addForm(kind, key => { adding = false; if (key) editing = null; draw(); }) : null,
        layers.length ? null : h('div.empty-note', h('p', isWork
          ? 'No work layers yet. A work layer is a filter on your records, e.g. tasks where Activity is Repair and Asset is Jetta.'
          : 'No layers yet. Add one: pick an asset class (Furniture, Vehicle…) or another record type.')),
        assetGroups.length ? h('h3.layer-head', 'Assets by class', h('span.head-n', String(assetGroups.reduce((n, [, ls]) => n + ls.length, 0)))) : null,
        assetGroups.map(([g, ls]) => groupSection(g, ls)),
        otherGroups.length ? h('h3.layer-head', assetGroups.length ? 'Other layers' : 'Layers', h('span.head-n', String(otherGroups.reduce((n, [, ls]) => n + ls.length, 0)))) : null,
        otherGroups.map(([g, ls]) => groupSection(g, ls))));
  };
  const groupSection = (g, ls) => {
    const key = `${kind}:${g}`, open = !collapsed.has(key);
    const n = ls.filter(l => M.isEnabled(l.key)).length;
    const gid = uid('grp');
    const box = h('input', { type: 'checkbox', checked: n === ls.length, 'aria-label': `Show all ${g}`, onChange: e => M.setLayers(ls.map(l => l.key), e.target.checked) });
    box.indeterminate = n > 0 && n < ls.length;
    return h('section.layer-group',
      h('div.layer-class', box,
        h('button.group-toggle', { type: 'button', 'aria-expanded': String(open), 'aria-controls': gid,
          onClick: () => { if (open) collapsed.add(key); else collapsed.delete(key); saveCollapsed(); draw(); } },
          h('span.group-name', g), h('span.group-n', `${n}/${ls.length}`), icon(open ? 'down' : 'right', 16))),
      h('div.group-list', { id: gid, hidden: !open }, ls.map(l => row(l))));
  };
  const row = l => {
    const fc = M.layerData(l.key);
    const n = M.isEnabled(l.key) ? (l.spatial && l.kind !== 'work_layer' ? fc?.features?.length : fc?.rows?.length) : null;   // work layers count every matching record
    const id = uid('lyr');
    const open = editing === l.key;
    const sub = describe(l);
    return [h('div.layer-row', { dataset: { layer: l.key } },
      h('input', { type: 'checkbox', id, checked: M.isEnabled(l.key), onChange: e => M.setLayer(l.key, e.target.checked) }),
      h('label', { for: id }, !l.spatial ? h('span.swatch.table-only', { 'aria-hidden': 'true' }, icon('table', 14)) : l.style.by ? rampSwatch(l.style.by) : M.symbolSwatch(l.style.symbol, l.style.color, 16),
        h('span.layer-text', h('span.layer-name', l.title), sub ? h('span.layer-sub', { title: sub }, sub) : null)),
      h('span.layer-n', fc?.error ? '!' : n != null ? String(n) : ''),
      h('button.icon-btn.sm.disclose', { type: 'button', 'aria-expanded': String(open), 'aria-label': `${l.title}: style and filter`, title: 'Style and filter',
        onClick: () => { editing = open ? null : l.key; draw(); } }, icon('sliders', 18)),
      menuButton(`More for ${l.title}`, () => [
        l.spatial ? { label: 'Zoom to layer', icon: 'fit', onClick: () => { M.ensureLayers([l.key]); setTimeout(() => M.fitKeys([l.key]), 300); } } : null,
        { label: 'Attribute table', icon: 'table', onClick: () => { M.ensureLayers([l.key]); openAttributeTable(l.key, nav); } },
        { label: 'Remove layer', icon: 'trash', danger: true, onClick: async () => {
          if (!confirm(`Remove the layer "${l.title}"? Only the layer goes; the records stay.`)) return;
          try { await M.removeLayer(l.key); toast(`Removed ${l.title}`); } catch (e) { toast(e.message, { error: true }); }
        } }])),
      l.style.by && M.isEnabled(l.key) && !open ? legend(l) : null,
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
