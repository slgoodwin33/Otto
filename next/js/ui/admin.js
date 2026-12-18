// Administration (Samuel, Dec 17): like OpenGov's asset administration, minus users and roles.
//   Overview        data health: what's missing a location, unsorted tasks, layers, last imports
//   Import          a CSV or GeoJSON file → assets of one type (column → field mapping), or a map layer
//   Asset groups    the asset library: classes › groups and each group's attribute layout
//   Activities      the activity library: areas › activities and each activity's field layout
//   Import history  every import, with Undo for the whole batch
import { h, clear, date, dateTime, toast } from '../util.js';
import { select, insert, insertMany, update, rpc, countRows } from '../api.js';
import * as M from '../map.js';

const FIELD_TYPES = [['text', 'Text'], ['longtext', 'Long text'], ['number', 'Number'], ['money', 'Money'], ['date', 'Date'],
  ['bool', 'Yes / no'], ['choice', 'Choice'], ['multichoice', 'Choices'], ['url', 'Link']];
const CONDITIONS = ['new', 'excellent', 'good', 'fair', 'poor', 'broken'];
const STATUSES = ['owned', 'lent', 'stored', 'for_sale', 'sold', 'lost', 'gone'];
// Standard asset fields an import can fill (things columns).
const ASSET_FIELDS = [
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'brand', label: 'Brand', type: 'text' }, { key: 'model', label: 'Model', type: 'text' },
  { key: 'serial_number', label: 'Serial number', type: 'text' }, { key: 'color', label: 'Color', type: 'text' },
  { key: 'condition', label: 'Condition', type: 'choice', options: CONDITIONS },
  { key: 'status', label: 'Status', type: 'choice', options: STATUSES },
  { key: 'acquired_on', label: 'Acquired on', type: 'date' },
  { key: 'purchase_price_cents', label: 'Purchase price', type: 'money' },
  { key: 'estimated_value_cents', label: 'Estimated value', type: 'money' },
  { key: 'lat', label: 'Latitude', type: 'lat' }, { key: 'lng', label: 'Longitude', type: 'lng' },
  { key: 'location_note', label: 'Location note', type: 'text' }, { key: 'belongs_to', label: 'Belongs to', type: 'text' },
  { key: 'notes', label: 'Notes', type: 'longtext' }
];
const BATCH = 400;
// Other column names that mean the same field (normalized: lowercase, letters and digits only).
const SYNONYMS = { name: ['item', 'title', 'asset', 'assetname'], brand: ['make', 'manufacturer', 'mfr'],
  model: ['modelnumber', 'modelno'], serial_number: ['serial', 'serialno', 'sn'],
  estimated_value_cents: ['value', 'estvalue', 'currentvalue'], purchase_price_cents: ['price', 'cost', 'purchaseprice', 'paid'],
  acquired_on: ['acquired', 'purchased', 'purchasedate', 'boughton', 'datebought'], notes: ['note', 'comments', 'description'] };

export function renderAdmin(mod, page, nav) {
  switch (page.view) {
    case 'overview': return overview(nav);
    case 'import': return importPage(nav);
    case 'library': return libraryPage(page.library);
    case 'history': return historyPage();
    default: return h('p.muted', 'Nothing here yet.');
  }
}

// ───────────── helpers ─────────────
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const slug = s => String(s ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1') || 'field';
const field = (label, control, hint) => h('label.form-field', h('span.form-label', label), control, hint ? h('span.form-hint', hint) : null);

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
  const root = h('div.page', h('h2.page-title', 'Administration'),
    h('p.muted', 'Load and organize your data. Otto has one user, so there are no users or roles to manage.'));
  const tiles = h('div.tiles');
  root.append(tiles,
    h('section.block', h('h3', 'Recent imports'), h('ul.linked', { id: 'admRecent' }, h('li.muted', 'Loading…'))));
  const tile = (label, href, n) => h('a.tile', { href }, h('span.tile-label', label), h('span.tile-num', n == null ? '—' : n.toLocaleString()));
  (async () => {
    const safe = p => p.catch(() => null);
    const [assets, noLoc, types, unsorted, layers] = await Promise.all([
      safe(countRows('things', { archived_at: 'is.null' })),
      safe(countRows('things', { archived_at: 'is.null', lat: 'is.null', place_id: 'is.null' })),
      safe(countRows('asset_types', { archived_at: 'is.null' })),
      safe(countRows('tasks', { status: 'eq.open', 'activity.name': 'eq.Unsorted', select: 'id,activity:activities!inner(name)' })),
      safe(countRows('custom_layers'))
    ]);
    clear(tiles, tile('Assets', '#/things/all', assets), tile('Assets with no location', '#/things/all', noLoc),
      tile('Asset groups', '#/admin/asset-types', types), tile('Unsorted tasks', '#/plan/tasks', unsorted),
      tile('Map layers you added', '#/admin/layers', layers));
    try {
      const { data } = await select('imports', { select: 'id,code,kind,file_name,row_count,created_at,undone_at', order: 'created_at.desc', limit: 5 });
      clear(root.querySelector('#admRecent'), data.length ? data.map(i => h('li', `${i.code} · ${i.file_name}`,
        h('span.muted', ` · ${i.row_count} ${i.kind === 'assets' ? 'assets' : 'features'} · ${dateTime(i.created_at)}${i.undone_at ? ' · undone' : ''}`)))
        : h('li.muted', 'Nothing imported yet. Use Import to load assets or a map layer from a file.'));
    } catch { clear(root.querySelector('#admRecent'), h('li.muted', 'Imports unavailable.')); }
  })();
  return root;
}

// ───────────── Import ─────────────
function importPage() {
  const root = h('div.page');
  const st = { file: null, parsed: null, target: 'assets', types: [], typeId: '', map: {}, layer: { name: '', color: '#7FD1FF', title: '' } };
  const body = h('div');
  const fileInput = h('input', { type: 'file', id: 'impFile', accept: '.csv,.geojson,.json,text/csv,application/geo+json,application/json',
    onChange: e => readFile(e.target.files?.[0]) });
  root.append(h('h2.page-title', 'Import'),
    h('p.muted', 'Load a CSV or GeoJSON file as assets of one type, or as a map layer (parcels, trails, a boundary…).'),
    field('File', fileInput, 'CSV with a header row, or GeoJSON in WGS 84.'), body);

  select('asset_types', { select: 'id,name,layout,group:asset_groups(name)', archived_at: 'is.null', order: 'name.asc' })
    .then(({ data }) => { st.types = data || []; draw(); }).catch(() => {});

  async function readFile(file) {
    if (!file) return;
    st.file = file; st.map = {};
    try {
      const text = await file.text();
      st.parsed = /\.(geo)?json$/i.test(file.name) || /^\s*[{[]/.test(text) ? parseGeoJSON(text) : parseCSV(text);
      if (!st.parsed.rows.length) throw new Error('The file has no rows.');
      st.layer.name = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      if (!st.parsed.geometries) st.target = 'assets';
    } catch (e) { st.parsed = null; toast(`Could not read ${file.name}: ${e.message}`, { error: true }); }
    draw();
  }

  const typeFields = () => {
    const t = st.types.find(x => String(x.id) === String(st.typeId));
    return (t?.layout?.sections || []).flatMap(s => s.fields.map(f => ({ ...f, key: `attributes.${f.key}`, section: s.title })));
  };
  const allFields = () => {
    const geo = !!st.parsed?.geometries;
    return [...ASSET_FIELDS.filter(f => !(geo && (f.type === 'lat' || f.type === 'lng'))), ...typeFields()];
  };
  const autoMap = () => {
    for (const f of allFields()) {
      if (st.map[f.key] !== undefined) continue;
      const want = [norm(f.label), norm(f.key.replace(/^attributes\./, '')),
        ...(f.type === 'lat' ? ['lat', 'latitude', 'y'] : f.type === 'lng' ? ['lng', 'lon', 'long', 'longitude', 'x'] : []),
        ...(SYNONYMS[f.key] || [])];
      st.map[f.key] = st.parsed.columns.find(c => want.includes(norm(c))) || '';
    }
  };

  // Rows → { good: [row objects for things], errors: [{ n, msg }] }
  function buildAssets() {
    const good = [], errors = [];
    const fields = allFields();
    st.parsed.rows.forEach((r, i) => {
      const out = { asset_type_id: Number(st.typeId), attributes: {} };
      const errs = [];
      for (const f of fields) {
        const col = st.map[f.key];
        if (!col) { if (f.required) errs.push(`${f.label} is not mapped`); continue; }
        const { v, err } = coerce(f, r[col]);
        if (err) { errs.push(err); continue; }
        if (v == null) continue;
        if (f.key.startsWith('attributes.')) out.attributes[f.key.slice(11)] = v; else out[f.key] = v;
      }
      const g = st.parsed.geometries?.[i];
      if (g) {
        if (g.type !== 'Point') errs.push(`feature is a ${g.type}; assets need points`);
        else { out.lng = g.coordinates[0]; out.lat = g.coordinates[1]; }
      }
      if ((out.lat == null) !== (out.lng == null)) errs.push('latitude and longitude go together');
      errs.length ? errors.push({ n: i + 1, msg: errs.join('; ') }) : good.push(out);
    });
    return { good, errors };
  }

  function buildLayer() {
    const geoms = st.parsed.geometries || [];
    const fams = new Set(geoms.map(g => g && family(g.type)).filter(Boolean));
    if (!fams.size) return { error: 'No geometry in this file. A map layer needs GeoJSON.' };
    if (fams.size > 1) return { error: `This file mixes ${[...fams].join(' and ')} features. Split it into one file per geometry type.` };
    const features = st.parsed.rows.map((p, i) => ({ geojson: geoms[i], properties: p })).filter(f => f.geojson && family(f.geojson.type));
    const bad = features.find(f => JSON.stringify(f.geojson.coordinates).match(/-?\d+(\.\d+)?/g)?.some((x, j) => Math.abs(Number(x)) > 180));
    if (bad) return { error: 'Coordinates are outside longitude/latitude range. Export the file as WGS 84 (EPSG:4326).' };
    return { geometry_type: [...fams][0], features };
  }

  function draw() {
    if (!st.parsed) { clear(body); return; }
    const p = st.parsed;
    const targetSeg = h('div.seg', { role: 'group', 'aria-label': 'Import as' },
      [['assets', 'Assets'], ['layer', 'Map layer']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(st.target === k),
        disabled: k === 'layer' && !p.geometries, onClick: () => { st.target = k; draw(); } }, l)));
    const summary = h('p', `${st.file.name}: ${p.rows.length} rows, ${p.columns.length} columns${p.geometries ? ', with geometry' : ''}.`);
    if (st.target === 'assets') drawAssets(summary, targetSeg); else drawLayer(summary, targetSeg);
  }

  function drawAssets(summary, seg) {
    const typeSel = h('select', { id: 'impType', onChange: e => { st.typeId = e.target.value; autoMap(); draw(); } },
      h('option', { value: '' }, 'Choose an asset group…'),
      st.types.map(t => h('option', { value: t.id, selected: String(t.id) === String(st.typeId) }, `${t.group?.name || ''} › ${t.name}`)));
    const parts = [summary, seg, field('Asset group', typeSel, st.types.length ? null : 'No asset groups yet: add one under Admin › Asset groups first.')];
    if (st.typeId) {
      autoMap();
      const colOpts = sel => [h('option', { value: '' }, '— not imported —'), st.parsed.columns.map(c => h('option', { value: c, selected: c === sel }, c))];
      const rows = allFields().map(f => {
        const id = `map-${f.key.replace(/\W/g, '-')}`;
        return h('tr', h('th', { scope: 'row' }, h('label', { for: id }, f.label, f.required ? ' *' : ''), f.section ? h('span.muted', ` · ${f.section}`) : null),
          h('td', h('select', { id, onChange: e => { st.map[f.key] = e.target.value; drawPreview(); } }, colOpts(st.map[f.key]))));
      });
      parts.push(h('h3', 'Match columns to fields'),
        h('table.data.map-table', h('thead', h('tr', h('th', { scope: 'col' }, 'Field'), h('th', { scope: 'col' }, 'Column in the file'))), h('tbody', rows)),
        h('div#impPreview'));
    }
    clear(body, parts);
    if (st.typeId) drawPreview();
  }

  function drawPreview() {
    const box = body.querySelector('#impPreview'); if (!box) return;
    const { good, errors } = buildAssets();
    const go = h('button.btn.primary', { type: 'button', disabled: !good.length, onClick: () => runAssets(good, go) },
      `Import ${good.length} asset${good.length === 1 ? '' : 's'}`);
    clear(box, h('h3', 'Check'),
      h('p', `${good.length} ready`, errors.length ? `, ${errors.length} with problems (skipped):` : '.'),
      errors.length ? h('ul.errors', errors.slice(0, 20).map(e => h('li', `Row ${e.n}: ${e.msg}`)),
        errors.length > 20 ? h('li.muted', `…and ${errors.length - 20} more`) : null) : null,
      go);
  }

  async function runAssets(good, btn) {
    btn.disabled = true; btn.textContent = 'Importing…';
    try {
      const imp = await insert('imports', { kind: 'assets', file_name: st.file.name, asset_type_id: Number(st.typeId), mapping: st.map, row_count: 0 });
      let n = 0;
      for (let i = 0; i < good.length; i += BATCH) {
        n += await insertMany('things', good.slice(i, i + BATCH).map(r => ({ ...r, import_id: imp.id })));
        btn.textContent = `Importing… ${n}/${good.length}`;
      }
      await update('imports', imp.id, { row_count: n });
      toast(`Imported ${n} assets (${imp.code}).`);
      M.refresh();
      done(`${n} assets imported as ${imp.code}.`, '#/things/all');
    } catch (e) {
      toast(`Import stopped: ${e.message}. Rows already in can be undone in Import history.`, { error: true });
      btn.disabled = false; btn.textContent = 'Try again';
    }
  }

  function drawLayer(summary, seg) {
    const built = buildLayer();
    const titleSel = h('select', { id: 'lyrTitle', onChange: e => { st.layer.title = e.target.value; } },
      h('option', { value: '' }, 'Automatic (name)'), st.parsed.columns.map(c => h('option', { value: c, selected: c === st.layer.title }, c)));
    const go = h('button.btn.primary', { type: 'button', disabled: !!built.error, onClick: () => runLayer(built, go) },
      built.error ? 'Cannot import' : `Add layer with ${built.features.length} ${built.geometry_type} features`);
    clear(body, summary, seg,
      field('Layer name', h('input', { id: 'lyrName', type: 'text', value: st.layer.name, onInput: e => { st.layer.name = e.target.value; } })),
      field('Color', h('input', { id: 'lyrColor', type: 'color', value: st.layer.color, onInput: e => { st.layer.color = e.target.value; } })),
      field('Label features by', titleSel),
      built.error ? h('p.error', built.error) : h('p', `${built.features.length} ${built.geometry_type} features; every column is kept as an attribute.`),
      go);
  }

  async function runLayer(built, btn) {
    if (!st.layer.name.trim()) { toast('Give the layer a name.', { error: true }); return; }
    btn.disabled = true; btn.textContent = 'Adding…';
    try {
      const imp = await insert('imports', { kind: 'layer', file_name: st.file.name, mapping: { title: st.layer.title || null }, row_count: 0 });
      const layer = await insert('custom_layers', { name: st.layer.name.trim(), geometry_type: built.geometry_type,
        style: { color: st.layer.color }, title_property: st.layer.title || null, import_id: imp.id });
      let n = 0;
      for (let i = 0; i < built.features.length; i += BATCH) {
        n += await insertMany('custom_features', built.features.slice(i, i + BATCH).map(f => ({ ...f, layer_id: layer.id })));
        btn.textContent = `Adding… ${n}/${built.features.length}`;
      }
      await update('imports', imp.id, { row_count: n });
      await M.loadCatalog();
      M.setLayer(`my_${layer.id}`, true);
      toast(`Added layer ${layer.name} (${n} features).`);
      done(`Layer “${layer.name}” added with ${n} features. It's on in the Layers panel.`, '#/map/layers');
    } catch (e) {
      toast(`Could not add the layer: ${e.message}`, { error: true });
      btn.disabled = false; btn.textContent = 'Try again';
    }
  }

  function done(msg, href) {
    st.parsed = null; fileInput.value = '';
    clear(body, h('p.success', msg), h('p', h('a', { href }, 'Open it'), ' · ', h('a', { href: '#/admin/history' }, 'Import history')));
  }
  return root;
}

// ───────────── Library: asset classes › asset groups, areas › activities ─────────────
const LIBS = {
  asset: { title: 'Asset groups', item: 'asset group', table: 'asset_types',
    parent: { table: 'asset_groups', key: 'group_id', label: 'Asset class', plural: 'Asset classes' },
    intro: 'Portfolio › Asset class › Asset group › Asset. Each asset group has its own attribute fields, shown as sections on every asset in it.' },
  activity: { title: 'Activities', item: 'activity', table: 'activities',
    parent: { table: 'life_areas', key: 'area_id', label: 'Area', plural: 'Areas' },
    intro: 'Every task has an activity. Its fields show as sections under Details on the task.' }
};

function libraryPage(kind) {
  const L = LIBS[kind];
  const root = h('div.page');
  const st = { parents: [], items: [], assetTypes: [] };
  const load = async () => {
    const [p, it, at] = await Promise.all([
      select(L.parent.table, { select: 'id,name', archived_at: 'is.null', order: 'sort.asc,name.asc' }),
      select(L.table, { select: '*', archived_at: 'is.null', order: 'sort.asc,name.asc' }),
      kind === 'activity' ? select('asset_types', { select: 'id,name', archived_at: 'is.null', order: 'name.asc' }) : Promise.resolve({ data: [] })
    ]);
    st.parents = p.data || []; st.items = it.data || []; st.assetTypes = at.data || [];
  };
  const list = () => {
    const newParent = h('input', { type: 'text', id: `new-${kind}-parent`, placeholder: `New ${L.parent.label.toLowerCase()}` });
    clear(root, h('h2.page-title', L.title), h('p.muted', L.intro),
      h('div.row-actions',
        h('button.btn.primary', { type: 'button', disabled: !st.parents.length, onClick: () => editor(null) }, `New ${L.item}`),
        h('form.inline-form', { onSubmit: async e => {
          e.preventDefault();
          const name = newParent.value.trim(); if (!name) return;
          try {
            await insert(L.parent.table, kind === 'activity' ? { name, key: slug(name) } : { name });
            toast(`Added ${name}.`); await load(); list();
          } catch (err) { toast(err.message, { error: true }); }
        } }, h('label.sr-only', { for: newParent.id }, `New ${L.parent.label.toLowerCase()}`), newParent,
          h('button.btn.ghost', { type: 'submit' }, `Add ${L.parent.label.toLowerCase()}`))),
      st.parents.length ? null : h('p.muted', `Start with a ${L.parent.label.toLowerCase()} (e.g. ${kind === 'asset' ? 'Electronics' : 'Errands & car'}).`),
      st.parents.map(p => {
        const items = st.items.filter(i => i[L.parent.key] === p.id);
        return h('section.block', h('h3', p.name),
          items.length ? h('ul.lib-list', items.map(i => h('li', h('button.link', { type: 'button', onClick: () => editor(i) }, i.name),
            h('span.muted', ` · ${(i.layout?.sections || []).reduce((n, s) => n + s.fields.length, 0)} fields`))))
            : h('p.muted', `No ${L.item === 'activity' ? 'activities' : 'asset groups'} yet.`));
      }));
  };

  // Layout editor. Field keys are kept once saved, so values on existing records stay attached.
  function editor(item) {
    const it = item ? structuredClone(item) : { name: '', [L.parent.key]: st.parents[0]?.id, layout: { sections: [] } };
    const secs = it.layout.sections;
    const view = h('div');
    const draw = () => {
      clear(view,
        h('button.link', { type: 'button', onClick: () => list() }, `‹ All ${L.title.toLowerCase()}`),
        h('h2.page-title', item ? `Edit ${item.name}` : `New ${L.item}`),
        field('Name', h('input', { id: 'libName', type: 'text', value: it.name, onInput: e => { it.name = e.target.value; } })),
        field(L.parent.label, h('select', { id: 'libParent', onChange: e => { it[L.parent.key] = Number(e.target.value); } },
          st.parents.map(p => h('option', { value: p.id, selected: p.id === it[L.parent.key] }, p.name)))),
        kind === 'activity' ? [
          field('Done on (asset group)', h('select', { id: 'libAssetType', onChange: e => { it.asset_type_id = e.target.value ? Number(e.target.value) : null; } },
            h('option', { value: '' }, 'Any / none'), st.assetTypes.map(t => h('option', { value: t.id, selected: t.id === it.asset_type_id }, t.name)))),
          field('Description', h('input', { id: 'libDesc', type: 'text', value: it.description || '', onInput: e => { it.description = e.target.value || null; } }))
        ] : null,
        h('h3', 'Field layout'),
        secs.length ? null : h('p.muted', 'No sections yet.'),
        secs.map((s, si) => h('fieldset.lib-section',
          h('legend', `Section ${si + 1}`),
          field('Section title', h('input', { type: 'text', value: s.title, 'aria-label': `Section ${si + 1} title`, onInput: e => { s.title = e.target.value; } })),
          s.fields.map((f, fi) => {
            const n = `Section ${si + 1} field ${fi + 1}`;
            return h('div.lib-field',
              h('input', { type: 'text', value: f.label, placeholder: 'Label', 'aria-label': `${n} label`, onInput: e => { f.label = e.target.value; } }),
              h('select', { 'aria-label': `${n} type`, onChange: e => { f.type = e.target.value; draw(); } },
                FIELD_TYPES.map(([v, l]) => h('option', { value: v, selected: v === f.type }, l))),
              f.type === 'number' ? h('input', { type: 'text', value: f.unit || '', placeholder: 'Unit', 'aria-label': `${n} unit`, onInput: e => { f.unit = e.target.value || undefined; } }) : null,
              /choice/.test(f.type) ? h('input', { type: 'text', value: (f.options || []).join(', '), placeholder: 'Options, comma separated', 'aria-label': `${n} options`,
                onInput: e => { f.options = e.target.value.split(',').map(x => x.trim()).filter(Boolean); } }) : null,
              h('label.check', h('input', { type: 'checkbox', checked: !!f.required, onChange: e => { f.required = e.target.checked || undefined; } }), 'Required'),
              h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Remove ${f.label || n}`, onClick: () => { s.fields.splice(fi, 1); draw(); } }, 'Remove'));
          }),
          h('div.row-actions',
            h('button.btn.ghost.sm', { type: 'button', onClick: () => { s.fields.push({ label: '', type: 'text' }); draw(); } }, 'Add field'),
            h('button.btn.ghost.sm', { type: 'button', onClick: () => { secs.splice(si, 1); draw(); } }, 'Remove section')))),
        h('div.row-actions',
          h('button.btn.ghost', { type: 'button', onClick: () => { secs.push({ title: `Section ${secs.length + 1}`, fields: [{ label: '', type: 'text' }] }); draw(); } }, 'Add section'),
          h('button.btn.primary', { type: 'button', onClick: save }, 'Save')));
    };
    async function save() {
      const keys = new Set();
      const layout = { sections: [] };
      for (const s of secs) {
        if (!s.title?.trim()) return toast('Every section needs a title.', { error: true });
        const fields = [];
        for (const f of s.fields) {
          if (!f.label?.trim()) return toast(`A field in “${s.title}” has no label.`, { error: true });
          let key = f.key || slug(f.label);
          for (let k = 2; keys.has(key) && !f.key; k++) key = `${slug(f.label)}_${k}`;
          if (keys.has(key)) return toast(`Two fields share the key ${key}.`, { error: true });
          if (/choice/.test(f.type) && !(f.options || []).length) return toast(`“${f.label}” needs options.`, { error: true });
          keys.add(key);
          fields.push(Object.fromEntries(Object.entries({ key, label: f.label.trim(), type: f.type, unit: f.type === 'number' ? f.unit : undefined,
            options: /choice/.test(f.type) ? f.options : undefined, required: f.required || undefined }).filter(([, v]) => v !== undefined)));
        }
        layout.sections.push({ title: s.title.trim(), fields });
      }
      if (!it.name?.trim()) return toast('Give it a name.', { error: true });
      const row = { name: it.name.trim(), [L.parent.key]: it[L.parent.key], layout,
        ...(kind === 'activity' ? { asset_type_id: it.asset_type_id ?? null, description: it.description ?? null } : {}) };
      try {
        item ? await update(L.table, item.id, row) : await insert(L.table, row);
        toast(`Saved ${row.name}.`);
        await load(); list();
      } catch (e) { toast(`Not saved: ${e.message}`, { error: true }); }
    }
    draw();
    clear(root, view);
    view.querySelector('#libName')?.focus();
  }

  clear(root, h('h2.page-title', L.title), h('p.muted', 'Loading…'));
  load().then(list).catch(e => clear(root, h('h2.page-title', L.title), h('p', 'Could not load the library.'), h('p.muted', e.message)));
  return root;
}

// ───────────── Import history ─────────────
function historyPage() {
  const root = h('div.page', h('h2.page-title', 'Import history'),
    h('p.muted', 'Every import is one batch. Undo removes everything it added (assets and what hangs off them, or the whole layer).'));
  const list = h('ul.linked', h('li.muted', 'Loading…'));
  root.append(list);
  const load = async () => {
    try {
      const { data } = await select('imports', { select: 'id,code,kind,file_name,row_count,created_at,undone_at,asset_type:asset_types(name)', order: 'created_at.desc', limit: 200 });
      clear(list, data.length ? data.map(i => h('li.history-row',
        h('div', h('strong', i.code), ` ${i.file_name}`,
          h('div.muted', `${i.row_count} ${i.kind === 'assets' ? `assets${i.asset_type ? ` · ${i.asset_type.name}` : ''}` : 'layer features'} · ${dateTime(i.created_at)}`)),
        i.undone_at ? h('span.badge', `Undone ${date(i.undone_at)}`)
          : h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
            if (!confirm(`Undo ${i.code}? This deletes the ${i.row_count} ${i.kind === 'assets' ? 'assets' : 'layer features'} it added.`)) return;
            try { const n = await rpc('undo_import', { p_import: i.id }); toast(`Undid ${i.code}: removed ${n}.`); if (i.kind === 'layer') await M.loadCatalog(); else M.refresh(); load(); }
            catch (e) { toast(`Could not undo: ${e.message}`, { error: true }); }
          } }, `Undo ${i.code}`)))
        : h('li.muted', 'Nothing imported yet.'));
    } catch (e) { clear(list, h('li.muted', `Imports unavailable: ${e.message}`)); }
  };
  load();
  return root;
}

