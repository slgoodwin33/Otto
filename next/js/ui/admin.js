// Administration (Samuel's spec, Dec 19; modelled on OpenGov's asset administration, one user so no roles).
//   Overview      data health: assets with no location, tasks with no activity, automations, layers, imports
//   Import        new asset types come in by import only: drop a CSV or GeoJSON, Otto guesses each column's type,
//                 he maps name / value / location and picks the asset class; the other columns become the type's fields
//   Activities    the activity library: activities down, asset classes across, tick at class level, default schedule
//   Layouts       the record panel layout of each asset class, asset type and activity (js/layouts.js format), as JSON
//   Automations   trigger · conditions · action; on/off, last/next run, run history linking what each run made
//   Import history  every import, with Undo for the whole batch
import { h, clear, date, dateTime, toast, icon } from '../util.js';
import { select, insert, insertMany, update, updateWhere, rpc, countRows, removeWhere } from '../api.js';
import { SOURCES } from '../sources.js';
import { routeFor } from '../modules.js';
import { conditionEditor } from './layerpanel.js';
import * as M from '../map.js';
import { CLASS_LAYOUTS, ACTIVITIES, layoutProblem, slimLayout, pointAtFields, storedFieldDef } from '../layouts.js';
import { loadFieldDefs } from './layout-view.js';

// A field typed in full in a layout that isn't in `fields` yet: the row to add (scope from where its value is stored)
export function newFieldRow(f, owner, sort) {
  const src = f.path.split('.')[0];
  const where = /^asset\.attributes\./.test(f.path) ? (owner.table === 'asset_types' ? 'asset_type' : 'asset_class')
    : src === 'asset' || (src === 'task' && !/^task\.details\./.test(f.path)) ? 'record'
    : src === 'task' ? 'activity' : owner.table === 'asset_types' ? 'asset_type' : owner.table === 'asset_classes' ? 'asset_class' : 'record';
  return { key: f.path, label: f.label, type: f.type || 'text', unit: f.unit ?? null, digits: f.digits ?? null,
    options: Object.fromEntries([['values', f.values], ['cols', f.cols]].filter(([, v]) => v !== undefined)), scope: where,
    entity: where === 'record' ? src : null, asset_class_id: where === 'asset_class' ? owner.id : null,
    asset_type_id: where === 'asset_type' ? owner.id : null, activity_id: where === 'activity' ? owner.id : null, sort };
}

const BATCH = 400;
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const slug = s => String(s ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1') || 'field';
let fid = 0;
const field = (label, control, hint) => {
  const id = control.id || (control.id = `af${++fid}`);
  return h('div.form-field', h('label.form-label', { for: id }, label), control, hint ? h('span.form-hint', hint) : null);
};

export function renderAdmin(mod, page, nav) {
  switch (page.view) {
    case 'overview': return overview(nav);
    case 'import': return importPage(nav);
    case 'activities': return activitiesPage();
    case 'layouts': return layoutsPage();
    case 'automations': return automationsPage(nav);
    case 'history': return historyPage();
    default: return h('p.muted', 'Nothing here yet.');
  }
}

// CSV (RFC 4180: quotes, escaped quotes, newlines inside quotes) → { columns, rows: [{col: value}] }
export function parseCSV(text) {
  const out = []; let row = [], cell = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(v => v !== '')) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(v => v !== '')) out.push(row);
  if (!out.length) return { columns: [], rows: [] };
  const columns = out[0].map((c, i) => c.trim() || `Column ${i + 1}`);
  return { columns, rows: out.slice(1).map(r => Object.fromEntries(columns.map((c, i) => [c, (r[i] ?? '').trim()]))) };
}

// GeoJSON → { columns, rows, geometries } (WGS84 only, as RFC 7946 requires)
export function parseGeoJSON(text) {
  const g = JSON.parse(text);
  const crs = g.crs?.properties?.name;
  if (crs && !/4326|CRS84/i.test(crs)) throw new Error(`This file uses ${crs}. Export it as WGS 84 (EPSG:4326) GeoJSON.`);
  const feats = g.type === 'FeatureCollection' ? g.features : g.type === 'Feature' ? [g] : [{ type: 'Feature', geometry: g, properties: {} }];
  const columns = [...new Set(feats.flatMap(f => Object.keys(f.properties || {})))];
  return { columns, rows: feats.map(f => ({ ...(f.properties || {}) })), geometries: feats.map(f => f.geometry || null) };
}

const family = t => /Point/.test(t) ? 'point' : /LineString/.test(t) ? 'line' : /Polygon/.test(t) ? 'polygon' : null;

// One value into a field type. Returns { v } or { err }.
export function coerce(f, raw) {
  const s = raw == null ? '' : String(raw).trim();
  if (s === '') return f.required ? { err: `${f.label} is required` } : { v: null };
  switch (f.type) {
    case 'number': case 'lat': case 'lng': {
      const n = Number(s.replace(/,/g, ''));
      if (!Number.isFinite(n)) return { err: `${f.label}: "${s}" is not a number` };
      if (f.type === 'lat' && Math.abs(n) > 90) return { err: `Latitude ${n} is out of range` };
      if (f.type === 'lng' && Math.abs(n) > 180) return { err: `Longitude ${n} is out of range` };
      return { v: n };
    }
    case 'money': {
      const n = Number(s.replace(/[$,\s]/g, ''));
      return Number.isFinite(n) ? { v: Math.round(n * 100) } : { err: `${f.label}: "${s}" is not an amount` };
    }
    case 'date': {
      let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
      if (m) return { v: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` };
      m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
      if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return { v: `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` }; }
      return { err: `${f.label}: "${s}" is not a date (use 2026-12-17 or 12/17/2026)` };
    }
    case 'bool': {
      if (/^(y|yes|true|1|x)$/i.test(s)) return { v: true };
      if (/^(n|no|false|0)$/i.test(s)) return { v: false };
      return { err: `${f.label}: "${s}" is not yes or no` };
    }
    case 'choice': {
      const o = (f.options || []).find(x => norm(x) === norm(s));
      return o != null ? { v: o } : { err: `${f.label}: "${s}" is not one of ${f.options.join(', ')}` };
    }
    case 'multichoice': {
      const parts = s.split(/[;,]/).map(x => x.trim()).filter(Boolean);
      const vals = parts.map(p => (f.options || []).find(x => norm(x) === norm(p)));
      return vals.every(v => v != null) ? { v: vals } : { err: `${f.label}: "${s}" has a value not in ${f.options.join(', ')}` };
    }
    default: return { v: s };
  }
}


// ───────────── Overview ─────────────
function overview() {
  const tiles = h('div.tiles');
  const recent = h('div', h('p.muted', 'Loading…'));
  const safeN = p => p.catch(() => null);
  Promise.all([
    safeN(countRows('assets')), safeN(countRows('v_asset_inventory', { lat: 'is.null' })), safeN(countRows('asset_types')),
    safeN(countRows('todos', { status: 'eq.open', activity_id: 'is.null' })), safeN(countRows('automations', { enabled: 'is.true' })),
    safeN(countRows('map_sets', { kind: 'in.(layer,work_layer)' }))
  ]).then(([assets, noLoc, types, noAct, autos, layers]) => {
    const tile = (label, href, n) => h('a.tile', { href }, h('span.tile-label', label), h('span.tile-num', n == null ? '—' : n.toLocaleString()));
    clear(tiles, tile('Assets', '#/assets/all', assets), tile('Assets with no location', '#/assets/all', noLoc),
      tile('Asset types', '#/admin/asset-types', types), tile('Open tasks with no activity', '#/plan/tasks', noAct),
      tile('Automations on', '#/admin/automations', autos), tile('Map and work layers', '#/map/layers', layers));
  });
  select('import_batches', { select: 'id,code,file_name,row_count,created_at,undone_at', order: 'created_at.desc', limit: 5 })
    .then(({ data }) => clear(recent, data.length ? h('ul.linked', data.map(i => h('li', `${i.code} · ${i.file_name || 'file'} · ${i.row_count} rows · ${dateTime(i.created_at)}${i.undone_at ? ' · undone' : ''}`)))
      : h('p.muted', 'No imports yet.')))
    .catch(() => clear(recent, h('p.muted', 'Imports unavailable.')));
  return h('div.page', h('h2.page-title', 'Administration'),
    h('p.muted', 'Load and organize your data. Otto has one user, so there are no users or roles to manage.'),
    tiles, h('section.block', h('h3', 'Last imports'), recent));
}

// ───────────── Import: a new asset type from a file ─────────────
// Guess a column's type from its values (like QGIS / ArcGIS "Add data": numbers, dates, yes/no, else text).
export function guessType(values) {
  const vs = values.map(v => String(v ?? '').trim()).filter(Boolean).slice(0, 200);
  if (!vs.length) return 'text';
  if (vs.every(v => /^-?[\d,]*\.?\d+$/.test(v.replace(/^\$/, '')))) return vs.some(v => v.startsWith('$')) ? 'money' : 'number';
  if (vs.every(v => /^\d{4}-\d{1,2}-\d{1,2}/.test(v) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(v))) return 'date';
  if (vs.every(v => /^(y|yes|n|no|true|false|0|1|x)$/i.test(v))) return 'bool';
  return 'text';
}
const TYPE_LABELS = { text: 'Text', number: 'Number', money: 'Money', date: 'Date', bool: 'Yes / no' };
const pickCol = (columns, words) => columns.find(c => words.includes(norm(c))) || '';

function importPage(nav) {
  const st = { file: null, parsed: null, types: {}, map: { name: '', value: '', lat: '', lng: '' }, classId: '', groupId: '', groupNew: '', typeName: '', busy: false };
  const body = h('div');
  const drop = h('div.drop-zone', { tabindex: '0', role: 'button', 'aria-label': 'Choose a CSV or GeoJSON file, or drop one here' },
    icon('plus', 22), h('p', h('strong', 'Drop a CSV or GeoJSON file here'), h('br'), h('span.muted', 'or press to choose one')));
  const input = h('input', { type: 'file', accept: '.csv,.geojson,.json,text/csv,application/geo+json,application/json', hidden: true, 'aria-label': 'File to import',
    onChange: e => e.target.files[0] && load(e.target.files[0]) });
  drop.addEventListener('click', () => input.click());
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) load(f); });

  let classes = [], groups = [];
  Promise.all([select('asset_classes', { select: 'id,name', order: 'sort.asc,name.asc' }), select('asset_groups', { select: 'id,name,class_id', order: 'name.asc' })])
    .then(([a, b]) => { classes = a.data; groups = b.data; draw(); }).catch(() => {});

  async function load(file) {
    try {
      const text = await file.text();
      const isGeo = /\.(geo)?json$/i.test(file.name) || /^\s*\{/.test(text);
      const parsed = isGeo ? parseGeoJSON(text) : parseCSV(text);
      if (!parsed.rows.length) throw new Error('No rows found in this file.');
      if (parsed.geometries?.some(g => g && !/Point/.test(g.type))) parsed.note = 'Lines and areas are placed at their middle point; the shape itself is not kept yet.';
      st.file = file; st.parsed = parsed;
      st.types = Object.fromEntries(parsed.columns.map(c => [c, guessType(parsed.rows.map(r => r[c]))]));
      st.map = {
        name: pickCol(parsed.columns, ['name', 'item', 'title', 'asset', 'assetname', 'id', 'assetid']) || parsed.columns[0],
        value: pickCol(parsed.columns, ['value', 'estimatedvalue', 'price', 'cost', 'replacementcost']),
        lat: parsed.geometries ? '' : pickCol(parsed.columns, ['lat', 'latitude', 'y', 'pointy']),
        lng: parsed.geometries ? '' : pickCol(parsed.columns, ['lng', 'lon', 'long', 'longitude', 'x', 'pointx'])
      };
      st.typeName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/^\w/, c => c.toUpperCase());
      draw();
    } catch (e) { toast(`Could not read the file: ${e.message}`, { error: true }); }
  }

  // Rows → asset rows + the type's field definitions; errors per row.
  function build() {
    const { parsed, map } = st;
    const fields = parsed.columns.filter(c => ![map.name, map.value, map.lat, map.lng].includes(c))
      .map(c => ({ key: slug(c), label: c, type: st.types[c] === 'money' ? 'number' : st.types[c], from: c }));
    const good = [], errors = [];
    parsed.rows.forEach((r, i) => {
      const n = i + 2;
      const name = String(r[map.name] ?? '').trim();
      if (!name) { errors.push({ n, msg: `No ${map.name}` }); return; }
      const row = { item: name, attributes: {}, location_source: 'import' };
      if (map.value) { const v = coerce({ label: map.value, type: 'money' }, r[map.value]); if (v.err) { errors.push({ n, msg: v.err }); return; } if (v.v != null) row.estimated_value = v.v / 100; }
      let lat = null, lng = null;
      if (parsed.geometries) {
        const g = parsed.geometries[i];
        const pts = []; const walk = a => (typeof a?.[0] === 'number' ? pts.push(a) : a?.forEach?.(walk)); if (g) walk(g.coordinates);
        if (pts.length) { lng = pts.reduce((s, p) => s + p[0], 0) / pts.length; lat = pts.reduce((s, p) => s + p[1], 0) / pts.length; }
      } else if (map.lat && map.lng) {
        const a = coerce({ label: 'Latitude', type: 'lat' }, r[map.lat]), b = coerce({ label: 'Longitude', type: 'lng' }, r[map.lng]);
        if (a.err || b.err) { errors.push({ n, msg: a.err || b.err }); return; }
        lat = a.v; lng = b.v;
      }
      if (lat != null && lng != null) { row.location_lat = lat; row.location_lng = lng; row.location_updated_at = new Date().toISOString(); }
      for (const f of fields) {
        const v = coerce({ label: f.label, type: f.type }, r[f.from]);
        if (v.err) { errors.push({ n, msg: v.err }); return; }
        if (v.v != null) row.attributes[f.key] = v.v;
      }
      good.push(row);
    });
    return { good, errors, fields: fields.map(({ key, label, type }) => ({ key, label, type })) };
  }

  async function run() {
    if (st.busy) return;
    const { good, errors, fields } = build();
    if (!st.classId) return toast('Pick the asset class first', { error: true });
    if (!st.groupId && !st.groupNew.trim()) return toast('Pick an asset group or name a new one', { error: true });
    if (!st.typeName.trim()) return toast('Name the new asset type', { error: true });
    if (!good.length) return toast('No rows can be imported. Fix the errors first.', { error: true });
    st.busy = true; draw();
    try {
      let groupId = st.groupId;
      if (!groupId) groupId = (await insert('asset_groups', { class_id: Number(st.classId), name: st.groupNew.trim() })).id;
      const type = await insert('asset_types', { group_id: Number(groupId), name: st.typeName.trim(), field_defs: fields });
      const batch = await insert('import_batches', { kind: 'assets', file_name: st.file.name, asset_type_id: type.id, row_count: 0,
        mapping: { name: st.map.name, value: st.map.value || null, lat: st.map.lat || null, lng: st.map.lng || null, fields: fields.map(f => f.key) } });
      let n = 0;
      for (let i = 0; i < good.length; i += BATCH) {
        n += await insertMany('assets', good.slice(i, i + BATCH).map(r => ({ ...r, asset_type_id: type.id, import_batch_id: batch.id, category: st.typeName.trim() })));
      }
      await update('import_batches', batch.id, { row_count: n });
      toast(`${n} assets imported as a new type, ${type.name} (${batch.code}).${errors.length ? ` ${errors.length} ${errors.length === 1 ? 'row' : 'rows'} skipped.` : ''}`);
      st.file = null; st.parsed = null; st.busy = false;
      draw();
      nav('#/assets/all');
    } catch (e) { st.busy = false; draw(); toast(`Import failed: ${e.message}`, { error: true }); }
  }

  function draw() {
    if (!st.parsed) { clear(body, drop, input); return; }
    const { parsed } = st;
    const opts = (cur, allowNone) => [allowNone ? h('option', { value: '' }, '— none —') : null,
      parsed.columns.map(c => h('option', { value: c, selected: c === cur }, c))];
    const sel = (key, allowNone) => h('select', { onChange: e => { st.map[key] = e.target.value; draw(); } }, opts(st.map[key], allowNone));
    const { good, errors, fields } = build();
    const classGroups = groups.filter(g => String(g.class_id) === String(st.classId));
    const typeIn = h('input', { value: st.typeName, onInput: e => { st.typeName = e.target.value; } });
    clear(body,
      h('div.import-file', h('strong', st.file.name), h('span.muted', ` · ${parsed.rows.length} rows · ${parsed.columns.length} columns${parsed.geometries ? ' · GeoJSON' : ''}`),
        h('button.btn.ghost.sm', { type: 'button', onClick: () => { st.parsed = null; draw(); } }, 'Choose another file')),
      parsed.note ? h('p.muted.small', parsed.note) : null,
      h('section.block', h('h3', '1. What the columns are'),
        h('div.form-grid',
          field('Name', sel('name')),
          field('Value (dollars)', sel('value', true)),
          parsed.geometries ? h('p.muted.small', 'Location: from each feature\'s geometry.') : [field('Latitude', sel('lat', true)), field('Longitude', sel('lng', true))])),
      h('section.block', h('h3', '2. Where it belongs'),
        h('div.form-grid',
          field('Asset class', h('select', { onChange: e => { st.classId = e.target.value; st.groupId = ''; draw(); } },
            h('option', { value: '' }, 'Choose…'), classes.map(c => h('option', { value: c.id, selected: String(c.id) === String(st.classId) }, c.name)))),
          st.classId ? field('Asset group', h('select', { onChange: e => { st.groupId = e.target.value; draw(); } },
            h('option', { value: '' }, 'New group…'), classGroups.map(g => h('option', { value: g.id, selected: String(g.id) === String(st.groupId) }, g.name)))) : null,
          st.classId && !st.groupId ? field('New group name', h('input', { value: st.groupNew, onInput: e => { st.groupNew = e.target.value; } })) : null,
          field('New asset type', typeIn, 'Each import makes a new asset type.'))),
      h('section.block', h('h3', `3. Its own fields (${fields.length})`),
        fields.length ? h('div.table-wrap', h('table.data.dense', { 'aria-label': 'Fields of the new asset type' },
          h('thead', h('tr', h('th', { scope: 'col' }, 'Column'), h('th', { scope: 'col' }, 'Field'), h('th', { scope: 'col' }, 'Type (Otto\'s guess)'), h('th', { scope: 'col' }, 'Example'))),
          h('tbody', parsed.columns.filter(c => ![st.map.name, st.map.value, st.map.lat, st.map.lng].includes(c)).map(c => h('tr',
            h('td', c), h('td', h('code', slug(c))),
            h('td', h('select', { 'aria-label': `Type of ${c}`, onChange: e => { st.types[c] = e.target.value; draw(); } },
              Object.entries(TYPE_LABELS).map(([k, l]) => h('option', { value: k, selected: st.types[c] === k }, l)))),
            h('td.muted', String(parsed.rows.find(r => r[c] !== '' && r[c] != null)?.[c] ?? ''))))))) : h('p.muted', 'Every column is mapped above.')),
      h('section.block', h('h3', '4. Check and import'),
        h('p', `${good.length} rows ready`, errors.length ? `, ${errors.length} with problems (skipped)` : '', '.'),
        errors.length ? h('ul.errors', errors.slice(0, 8).map(e => h('li', `Row ${e.n}: ${e.msg}`))) : null,
        h('div.row-actions', h('button.btn.primary', { type: 'button', disabled: st.busy || !good.length, onClick: run },
          st.busy ? 'Importing…' : `Import ${good.length} assets`))));
  }
  draw();
  return h('div.page', h('h2.page-title', 'Import'),
    h('p.muted', 'New asset types come in by import. Columns you don\'t map to name, value or location become the type\'s own fields.'), body);
}

// ───────────── Activities: activities down, asset classes across ─────────────
function activitiesPage() {
  const body = h('div', h('p.muted', 'Loading…'));
  let acts = [], classes = [], links = [];
  const load = async () => {
    try {
      [{ data: acts }, { data: classes }, { data: links }] = await Promise.all([
        select('activities', { select: 'id,code,name,default_every_months,active', order: 'sort.asc,name.asc' }),
        select('asset_classes', { select: 'id,name', order: 'sort.asc,name.asc' }),
        select('activity_asset_classes', { select: 'activity_id,asset_class_id,every_months' })]);
      draw();
    } catch (e) { clear(body, h('p.error', 'Could not load the activity library.'), h('p.muted', e.message)); }
  };
  const linkOf = (a, c) => links.find(l => l.activity_id === a.id && l.asset_class_id === c.id);
  const tick = async (a, c, on) => {
    try {
      if (on) { await insert('activity_asset_classes', { activity_id: a.id, asset_class_id: c.id, every_months: a.default_every_months || null }); }
      else await removeWhere('activity_asset_classes', { activity_id: `eq.${a.id}`, asset_class_id: `eq.${c.id}` });
      await load();
    } catch (e) { toast(e.message, { error: true }); load(); }
  };
  const nameIn = h('input', { placeholder: 'e.g. Oil change', 'aria-label': 'New activity name' });
  const monthsIn = h('input', { type: 'number', min: 1, placeholder: 'months', 'aria-label': 'Default schedule in months (optional)', class: 'short' });
  const draw = () => clear(body,
    h('form.form-row.inline', { onSubmit: async e => {
      e.preventDefault();
      const name = nameIn.value.trim(); if (!name) return nameIn.focus();
      try { await insert('activities', { name, default_every_months: monthsIn.value ? Number(monthsIn.value) : null, sort: acts.length }); nameIn.value = ''; monthsIn.value = ''; load(); }
      catch (err) { toast(err.message, { error: true }); }
    } }, nameIn, monthsIn, h('button.btn.sm', { type: 'submit' }, icon('plus', 14), 'Add activity')),
    acts.length ? h('div.table-wrap.matrix', h('table.data.dense', { 'aria-label': 'Activities by asset class' },
      h('thead', h('tr', h('th', { scope: 'col' }, 'Activity'), h('th', { scope: 'col' }, 'Every (months)'),
        classes.map(c => h('th.center', { scope: 'col' }, c.name)))),
      h('tbody', acts.map(a => h('tr',
        h('th', { scope: 'row' }, h('a', { href: routeFor('activity', a.id) }, a.name)),
        h('td', h('input.short', { type: 'number', min: 1, value: a.default_every_months ?? '', 'aria-label': `${a.name}: default schedule in months`,
          onChange: async e => { try { await update('activities', a.id, { default_every_months: e.target.value ? Number(e.target.value) : null }); load(); } catch (err) { toast(err.message, { error: true }); } } })),
        classes.map(c => {
          const l = linkOf(a, c);
          return h('td.center', h('input', { type: 'checkbox', checked: !!l, 'aria-label': `${a.name} for ${c.name}`, onChange: e => tick(a, c, e.target.checked) }),
            l ? h('input.tiny', { type: 'number', min: 1, value: l.every_months ?? '', placeholder: a.default_every_months ?? '–', title: 'Every N months for this class',
              'aria-label': `${a.name} for ${c.name}: every N months`,
              onChange: async e => { try { await updateWhereLink(a, c, e.target.value); load(); } catch (err) { toast(err.message, { error: true }); } } }) : null);
        })))))) : h('p.empty-note', 'No activities yet. Add the kinds of work you do (Oil change, Repair, Inspection), then tick the asset classes each applies to.'));
  load();
  return h('div.page', h('h2.page-title', 'Activities'),
    h('p.muted', 'Tick an activity for an asset class to say it applies there. The months are its default schedule; Automations use them.'), body);
}
function updateWhereLink(a, c, months) {
  return updateWhere('activity_asset_classes', { activity_id: `eq.${a.id}`, asset_class_id: `eq.${c.id}` }, { every_months: months ? Number(months) : null });
}

// ───────────── Automations (OpenGov-style) ─────────────
const OP_WORDS = { eq: 'is', neq: 'is not', contains: 'contains', gt: '>', lt: '<', empty: 'is empty', filled: 'is filled in' };
function describe(a, classes, acts) {
  const cls = classes.find(c => c.id === a.asset_class_id)?.name;
  const conds = (a.conditions || []).map(c => `${c.field} ${OP_WORDS[c.op] || c.op} ${c.value ?? ''}`.trim());
  return {
    trigger: a.kind === 'schedule' ? (a.trigger?.every_months ? `Every ${a.trigger.every_months} months` : 'No schedule yet') : 'When an asset is saved',
    applies: [cls ? `${cls} assets` : 'All assets', ...conds].join(' · '),
    makes: a.kind === 'schedule' ? `Task: ${a.action?.title || a.name}${a.action?.activity_id ? ` (${acts.find(x => x.id === Number(a.action.activity_id))?.name || 'activity'})` : ''}`
      : `Sets ${a.action?.set || '?'} = ${a.action?.formula || '?'}`
  };
}

function automationsPage(nav) {
  const body = h('div', h('p.muted', 'Loading…'));
  let autos = [], classes = [], acts = [], adding = false, openHist = null;
  const load = async () => {
    try {
      [{ data: autos }, { data: classes }, { data: acts }] = await Promise.all([
        select('automations', { select: '*', order: 'created_at.asc' }),
        select('asset_classes', { select: 'id,name', order: 'sort.asc,name.asc' }),
        select('activities', { select: 'id,name,default_every_months', order: 'name.asc' })]);
      draw();
    } catch (e) { clear(body, h('p.error', 'Could not load automations.'), h('p.muted', e.message)); }
  };
  const runs = async (a, box) => {
    try {
      const { data } = await select('automation_runs', { select: 'id,ran_at,status,made_table,made_id,note', automation_id: `eq.${a.id}`, order: 'ran_at.desc', limit: 50 });
      const ENT = { todos: 'task', assets: 'asset' };
      clear(box, data.length ? h('ul.linked', data.map(r => h('li', h('span.muted', `${dateTime(r.ran_at)} · `),
        r.made_id && ENT[r.made_table] ? h('a', { href: routeFor(ENT[r.made_table], r.made_id) }, r.note || `${r.made_table} #${r.made_id}`) : (r.note || r.status))))
        : h('p.muted', 'No runs yet.'));
    } catch (e) { clear(box, h('p.muted', e.message)); }
  };
  const draw = () => clear(body,
    h('div.row-actions', h('button.btn.sm', { type: 'button', 'aria-expanded': String(adding), onClick: () => { adding = !adding; draw(); } }, icon('plus', 14), 'New automation')),
    adding ? newForm() : null,
    autos.length ? h('div.table-wrap', h('table.data.dense', { 'aria-label': 'Automations' },
      h('thead', h('tr', ['On', 'Automation', 'Trigger', 'Applies to', 'What it makes', 'Last run', 'Next run', ''].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', autos.flatMap(a => {
        const d = describe(a, classes, acts);
        const hist = h('div.auto-hist');
        const tr = h('tr',
          h('td', h('input', { type: 'checkbox', checked: a.enabled, 'aria-label': `${a.name} on`,
            onChange: async e => { try { await update('automations', a.id, { enabled: e.target.checked }); load(); } catch (err) { toast(err.message, { error: true }); } } })),
          h('td', h('strong', a.name), h('div.muted.small', a.code)), h('td', d.trigger), h('td', d.applies), h('td', d.makes),
          h('td.nowrap', a.last_run_at ? dateTime(a.last_run_at) : '—'), h('td.nowrap', a.kind === 'schedule' && a.enabled ? (a.next_run_at ? dateTime(a.next_run_at) : 'Tonight') : '—'),
          h('td.nowrap',
            a.kind === 'schedule' ? h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
              try { const n = await rpc('run_automation_now', { p_id: a.id }); toast(n ? `Made ${n} ${n === 1 ? 'task' : 'tasks'}` : 'Nothing due: no new tasks'); load(); }
              catch (e) { toast(e.message, { error: true }); }
            } }, 'Run now') : null,
            h('button.btn.ghost.sm', { type: 'button', 'aria-expanded': String(openHist === a.id), onClick: () => { openHist = openHist === a.id ? null : a.id; draw(); } }, 'History')));
        if (openHist === a.id) runs(a, hist);
        return [tr, openHist === a.id ? h('tr.sub', h('td', { colspan: 8 }, hist)) : null];
      })))) : h('p.empty-note', 'No automations yet. Two kinds: a schedule (an oil change every 5 months makes a task on each car) and a field calculation (sets one of the asset\'s fields from a formula over its other fields).'));

  function newForm() {
    const st = { kind: 'schedule', name: '', classId: '', conditions: [], months: '', title: '', activity: '', set: '', formula: '', test: '' };
    const box = h('form.add-form', { onSubmit: async e => {
      e.preventDefault();
      if (!st.name.trim()) return toast('Name the automation', { error: true });
      if (st.kind === 'schedule' && !Number(st.months)) return toast('Say how often, in months', { error: true });
      if (st.kind === 'field_calc' && (!st.set.trim() || !st.formula.trim())) return toast('Say which field to set and the formula', { error: true });
      try {
        await insert('automations', { name: st.name.trim(), kind: st.kind, enabled: true, asset_class_id: st.classId ? Number(st.classId) : null,
          conditions: st.conditions.filter(c => c.field && (['empty', 'filled'].includes(c.op) || String(c.value ?? '') !== '')),
          trigger: st.kind === 'schedule' ? { every_months: Number(st.months) } : { on: 'save' },
          action: st.kind === 'schedule' ? { make: 'task', title: st.title.trim() || st.name.trim(), activity_id: st.activity ? Number(st.activity) : null }
            : { set: slug(st.set), formula: st.formula.trim() } });
        adding = false; toast(`Added ${st.name.trim()}`); load();
      } catch (err) { toast(`Could not add: ${err.message}`, { error: true }); }
    } });
    const fill = () => clear(box,
      h('fieldset.kind-pick', h('legend.form-label', 'Kind'),
        [['schedule', 'Scheduled: makes a task on a schedule'], ['field_calc', 'Field calculation: sets a field from a formula']].map(([k, l]) =>
          h('label.radio', h('input', { type: 'radio', name: 'akind', value: k, checked: st.kind === k, onChange: () => { st.kind = k; fill(); } }), l))),
      h('div.form-grid',
        field('Name', h('input', { value: st.name, onInput: e => { st.name = e.target.value; } })),
        field('Asset class', h('select', { onChange: e => { st.classId = e.target.value; } }, h('option', { value: '' }, 'All classes'),
          classes.map(c => h('option', { value: c.id, selected: String(c.id) === st.classId }, c.name))))),
      h('p.form-label', 'Only assets where'), conditionEditor(SOURCES.assets, st.conditions, w => { st.conditions = w; }),
      st.kind === 'schedule' ? h('div.form-grid',
        field('Every (months)', h('input', { type: 'number', min: 1, value: st.months, onInput: e => { st.months = e.target.value; } }), 'Mileage schedules come later.'),
        field('Task title', h('input', { value: st.title, placeholder: 'Oil change', onInput: e => { st.title = e.target.value; } })),
        field('Activity', h('select', { onChange: e => { st.activity = e.target.value; const a = acts.find(x => String(x.id) === e.target.value); if (a?.default_every_months && !st.months) { st.months = String(a.default_every_months); fill(); } } },
          h('option', { value: '' }, 'None'), acts.map(a => h('option', { value: a.id, selected: String(a.id) === st.activity }, a.name)))))
      : [h('div.form-grid',
          field('Field to set', h('input', { value: st.set, placeholder: 'replacement_cost', onInput: e => { st.set = e.target.value; } })),
          field('Formula', h('input', { value: st.formula, placeholder: 'price * quantity', onInput: e => { st.formula = e.target.value; } }),
            'Use the asset\'s field keys, numbers, + − × ÷ ^ ( ) and sqrt, abs, round, power. Example: price * quantity.')),
        h('div.form-row.inline',
          h('label.sr-only', { for: 'fxTest' }, 'Test values as JSON'),
          h('input#fxTest', { value: st.test, placeholder: '{"price": 20, "quantity": 3}', onInput: e => { st.test = e.target.value; } }),
          h('button.btn.ghost.sm', { type: 'button', onClick: async e => {
            let vals; try { vals = JSON.parse(st.test || '{}'); } catch { return toast('Test values must be JSON, e.g. {"price": 20}', { error: true }); }
            try { const v = await rpc('eval_formula', { formula: st.formula, vals }); toast(v == null ? 'The formula did not give a number (check the keys and symbols)' : `= ${Number(v).toLocaleString()}`); }
            catch (err) { toast(err.message, { error: true }); }
          } }, 'Test formula'))],
      h('div.row-actions', h('button.btn.primary.sm', { type: 'submit' }, 'Add automation'),
        h('button.btn.ghost.sm', { type: 'button', onClick: () => { adding = false; draw(); } }, 'Cancel')));
    fill();
    return box;
  }
  load();
  return h('div.page', h('h2.page-title', 'Automations'),
    h('p.muted', 'Each automation has a trigger, conditions and an action. Scheduled ones run every morning (and on "Run now"); field calculations run when an asset is saved.'), body);
}

// ───────────── Import history ─────────────
function historyPage() {
  const body = h('div', h('p.muted', 'Loading…'));
  const load = async () => {
    try {
      const { data } = await select('import_batches', { select: 'id,code,kind,file_name,row_count,created_at,undone_at,asset_type:asset_types(name)', order: 'created_at.desc', limit: 200 });
      clear(body, data.length ? h('div.table-wrap', h('table.data.dense', { 'aria-label': 'Imports' },
        h('thead', h('tr', ['Import', 'File', 'Asset type', 'Rows', 'When', ''].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', data.map(i => h('tr', h('td', i.code), h('td', i.file_name || ''), h('td', i.asset_type?.name || ''), h('td.num', String(i.row_count)),
          h('td.nowrap', dateTime(i.created_at)),
          h('td', i.undone_at ? h('span.muted', `Undone ${date(i.undone_at)}`) : h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
            if (!confirm(`Undo ${i.code}? This removes the ${i.row_count} assets it added. Assets you added any other way stay.`)) return;
            try {
              await removeWhere('assets', { import_batch_id: `eq.${i.id}` });
              await update('import_batches', i.id, { undone_at: new Date().toISOString() });
              toast(`Undid ${i.code}`); M.refresh(); load();
            } catch (e) { toast(e.message, { error: true }); }
          } }, 'Undo')))))))
        : h('p.muted', 'No imports yet.'));
    } catch (e) { clear(body, h('p.error', 'Could not load imports.'), h('p.muted', e.message)); }
  };
  load();
  return h('div.page', h('h2.page-title', 'Import history'), body);
}

// ───────────── Layouts: one per asset class, an asset type's additions, one per activity ─────────────
// Edited as JSON (the format in js/layouts.js), checked before saving. Empty = the starter layout from js/layouts.js.
function layoutsPage() {
  const body = h('div', h('p.muted', 'Loading…'));
  const ed = h('div.layout-editor');
  let items = [], relabel = () => {};
  const load = async () => {
    try {
      const [classes, types, acts] = await Promise.all([
        select('asset_classes', { select: 'id,name,layout', order: 'name.asc' }),
        select('asset_types', { select: 'id,name,layout', order: 'name.asc' }),
        select('activities', { select: 'id,name,layout', order: 'sort.asc,name.asc' })]);
      items = [
        ...(classes.data || []).map(r => ({ ...r, table: 'asset_classes', group: 'Asset classes', starter: CLASS_LAYOUTS[r.name] })),
        ...(types.data || []).map(r => ({ ...r, table: 'asset_types', group: 'Asset types (adds to its class)', starter: null })),
        ...(acts.data || []).map(r => ({ ...r, table: 'activities', group: 'Activities', starter: ACTIVITIES.find(a => a.name === r.name)?.layout }))];
      relabel = () => [...pick.options].forEach(o => { const x = items[Number(o.value)]; o.textContent = `${x.name}${x.layout ? '' : ' (starter)'}`; });
      const pick = h('select#layout-pick', { onChange: e => open(items[Number(e.target.value)]) },
        [...new Set(items.map(i => i.group))].map(g => h('optgroup', { label: g },
          items.map((it, i) => it.group === g ? h('option', { value: i }, `${it.name}${it.layout ? '' : ' (starter)'}`) : null))));
      clear(body, field('Layout of', pick), ed);
      open(items[0]);
    } catch (e) { clear(body, h('p.error', 'Could not load the layouts.'), h('p.muted', e.message)); }
  };
  const open = it => {
    if (!it) return clear(ed);
    const text = h('textarea#layout-json.code', { rows: 18, spellcheck: false }, it.layout ? JSON.stringify(it.layout, null, 2) : '');
    const msg = h('p.form-msg', { role: 'alert' });
    clear(ed,
      h('p.muted', it.layout ? 'Saved in the database.' : it.starter ? 'Empty: it uses the starter layout. Copy it in to change it.' : 'Empty: it uses its class’s layout as is.'),
      field('Layout (JSON)', text, 'Sections of fields: { "title": …, "sections": [ { "title": …, "fields": [ { "path": "asset.brand", "label": "Brand" } ] } ] }'),
      msg,
      h('div.row-actions',
        h('button.btn.primary', { type: 'button', onClick: async () => {
          let l = null;
          if (text.value.trim()) {
            try { l = JSON.parse(text.value); } catch (e) { msg.textContent = `Not valid JSON: ${e.message}`; return; }
            const bad = layoutProblem(l, it.table === 'activities' ? ['task', 'asset', 'vehicle'] : undefined);
            if (bad) { msg.textContent = bad; return; }
          }
          try {
            // one place per field: a new field is added to `fields`, then the layout keeps only paths (and labels where they differ)
            if (l) {
              await loadFieldDefs();
              const fresh = l.sections.flatMap(s => s.fields).filter(f => !storedFieldDef(f.path) && f.label);
              const seen = new Set(), rows = fresh.filter(f => !seen.has(f.path) && seen.add(f.path)).map((f, i) => newFieldRow(f, it, 20000 + i));
              if (rows.length) { await insertMany('fields', rows); await loadFieldDefs(true); }
              l = pointAtFields(l);
            }
            await update(it.table, it.id, { layout: l }); it.layout = l; toast(`${it.name} layout saved`); relabel(); open(it);
          }
          catch (e) { msg.textContent = `Not saved: ${e.message}`; }
        } }, 'Save'),
        it.starter ? h('button.btn.ghost', { type: 'button', onClick: () => { text.value = JSON.stringify(slimLayout(it.starter), null, 2); } }, 'Copy in the starter') : null));
  };
  load();
  return h('div.page', h('h2.page-title', 'Layouts'),
    h('p.muted', 'Every record of a kind shows the same Details: an asset its class’s layout (and its type’s additions), a task its activity’s.'), body);
}
