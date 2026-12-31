// Admin › Import: a new asset type from a file (split out of admin.js on Dec 31, TD-00198).
import { h, clear, date, toast, icon } from '../util.js';
import { select, insert, insertMany, update } from '../api.js';
import * as M from '../map.js';
import { newClassForm, NEW_CLASS } from './new-class.js';
import { gisImportSection, exportEverythingSection } from './admin-gis.js';
import { BATCH, coerce, field, norm, parseCSV, parseGeoJSON, slug } from './admin.js';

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
export const TYPE_LABELS = { text: 'Text', number: 'Number', money: 'Money', date: 'Date', bool: 'Yes / no' };
export const pickCol = (columns, words) => columns.find(c => words.includes(norm(c))) || '';

export function importPage(nav) {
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
    if (!st.classId) return toast('Pick the feature class first', { error: true });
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
          // a new class can be made here (Samuel, Dec 28); the file stays picked
          st.addingClass
            ? h('div.form-field', h('p.form-label', 'Feature class'), newClassForm({ kind: 'asset', id: 'imp-class', existing: classes.map(c => c.name),
                onSaved: row => { classes = [...classes, row]; st.classId = String(row.id); st.groupId = ''; st.addingClass = false; draw(); },
                onCancel: () => { st.addingClass = false; draw(); } }))
            : field('Feature class', h('select', { onChange: e => { if (e.target.value === NEW_CLASS) { st.addingClass = true; draw(); return; } st.classId = e.target.value; st.groupId = ''; draw(); } },
              h('option', { value: '' }, 'Choose…'), classes.map(c => h('option', { value: c.id, selected: String(c.id) === String(st.classId) }, c.name)),
              h('option', { value: NEW_CLASS }, 'New class…'))),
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
    h('p.muted', 'New asset types come in by import. Columns you don\'t map to name, value or location become the type\'s own fields.'), body,
    gisImportSection(), exportEverythingSection());
}
