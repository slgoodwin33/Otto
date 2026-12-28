// GIS files in and out (Samuel, Dec 26: "Import/export… load in all the layers the right way").
// Import: a GeoJSON file becomes a map layer of its own (not an asset type): a layer_sources row of kind gis, its features in
// gis_features, the original file kept in the private bucket gis. The layer_sources row is the import's record: Import history
// lists it, and its Undo removes only that layer's features (the original file stays).
// Export: any layer source as GeoJSON (with its geometry) or CSV (its columns), straight from the database.
import { h, clear, toast, icon, dateTime } from '../util.js';
import { select, selectAll, insert, insertMany, update, uploadFile, removeWhere } from '../api.js';
import { SOURCES, buildQuery, toFeatures, gisKey, BY_VIEW_OVER, BY_VIEW_ZOOM } from '../sources.js';
import * as M from '../map.js';

const CHUNK = 400;

// GeoJSON text → { features, properties: [{key, label, type}], geometry } or throws a plain-language error
export function readGeoJSON(text) {
  let j = text;
  if (typeof text === 'string') try { j = JSON.parse(text); } catch { throw new Error('This isn\'t a GeoJSON file (it isn\'t valid JSON).'); }
  const features = (j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : j.type && j.coordinates ? [{ type: 'Feature', geometry: j, properties: {} }] : [])
    .filter(f => f?.geometry?.type && f.geometry.coordinates);
  if (!features.length) throw new Error('No features with a geometry in this file.');
  const first = JSON.stringify(features[0].geometry.coordinates).match(/-?\d+(\.\d+)?/g)?.slice(0, 2).map(Number) || [];
  if (j.crs?.properties?.name && !/4326|CRS84/i.test(j.crs.properties.name) || Math.abs(first[0]) > 180 || Math.abs(first[1]) > 90)
    throw new Error('The coordinates aren\'t longitude / latitude. Export the GeoJSON in WGS 84 (EPSG:4326), or zip the shapefile with its .prj and import the zip: Otto converts State Plane itself.');
  const keys = new Map();
  for (const f of features.slice(0, 500)) for (const [k, v] of Object.entries(f.properties || {})) {
    if (!keys.has(k)) keys.set(k, []);
    if (v != null && keys.get(k).length < 50) keys.get(k).push(v);
  }
  const typeOf = vals => !vals.length ? 'text' : vals.every(v => typeof v === 'number' || (v !== '' && !isNaN(Number(v)))) ? 'num'
    : vals.every(v => typeof v === 'boolean') ? 'bool' : vals.every(v => /^\d{4}-\d\d-\d\d/.test(String(v))) ? 'date' : 'text';
  const properties = [...keys].map(([key, vals]) => ({ key, label: key.replace(/_/g, ' '), type: typeOf(vals) }));
  const types = new Set(features.map(f => f.geometry.type.replace(/^Multi/, '')));
  const geometry = types.size === 1 ? { Point: 'point', LineString: 'line', Polygon: 'polygon' }[[...types][0]] || 'polygon' : 'polygon';
  return { features, properties, geometry, mixed: types.size > 1 };
}

// A zipped shapefile (.shp + .dbf + .prj): read in the browser by shpjs, which turns its coordinates into WGS 84 using the .prj.
// Several shapefiles in one zip: the first with features (the others are named in the message).
export async function readShapefileZip(buf) {
  const { default: shp } = await import('../../vendor/shp.esm.min.js');
  let out;
  try { out = await shp(buf); } catch (e) { throw new Error(`Couldn't read this zip as a shapefile: ${e.message}`); }
  const list = (Array.isArray(out) ? out : [out]).filter(fc => fc?.features?.length);
  if (!list.length) throw new Error('No shapefile with features in this zip (it needs the .shp and .dbf; the .prj to place it right).');
  const parsed = readGeoJSON(list[0]);
  if (list.length > 1) parsed.note = `This zip holds ${list.length} shapefiles; importing ${list[0].fileName || 'the first'}. Import the others one at a time.`;
  return parsed;
}

// KML (Google Earth / My Maps): placemarks with a point, line or polygon, their name, description and extended data
export function readKML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('This isn\'t a KML file (it isn\'t valid XML).');
  const coords = el => (el?.textContent || '').trim().split(/\s+/).map(t => t.split(',').slice(0, 2).map(Number)).filter(c => c.length === 2 && c.every(Number.isFinite));
  const geomOf = el => {
    const parts = [];
    for (const g of el.querySelectorAll('Point, LineString, Polygon')) {
      if (g.tagName === 'Point') parts.push({ type: 'Point', coordinates: coords(g.querySelector('coordinates'))[0] });
      else if (g.tagName === 'LineString') parts.push({ type: 'LineString', coordinates: coords(g.querySelector('coordinates')) });
      else parts.push({ type: 'Polygon', coordinates: [g.querySelector('outerBoundaryIs coordinates'), ...g.querySelectorAll('innerBoundaryIs coordinates')].filter(Boolean).map(coords) });
    }
    const ok = parts.filter(p => p.coordinates?.length);
    if (ok.length <= 1) return ok[0] || null;
    const t = ok[0].type;
    return ok.every(p => p.type === t) ? { type: `Multi${t}`, coordinates: ok.map(p => p.coordinates) } : { type: 'GeometryCollection', geometries: ok };
  };
  const features = [...doc.getElementsByTagName('Placemark')].map(pm => {
    const props = {};
    const name = pm.getElementsByTagName('name')[0]?.textContent?.trim(); if (name) props.name = name;
    const desc = pm.getElementsByTagName('description')[0]?.textContent?.trim(); if (desc) props.description = desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    for (const d of pm.querySelectorAll('ExtendedData Data')) props[d.getAttribute('name')] = d.querySelector('value')?.textContent ?? null;
    for (const d of pm.querySelectorAll('ExtendedData SimpleData')) props[d.getAttribute('name')] = d.textContent;
    return { type: 'Feature', geometry: geomOf(pm), properties: props };
  }).filter(f => f.geometry && f.geometry.type !== 'GeometryCollection');
  return readGeoJSON({ type: 'FeatureCollection', features });
}

// Any GIS file he picks → parsed features (GeoJSON, zipped shapefile, KML)
export async function readGISFile(f) {
  const n = f.name.toLowerCase();
  if (n.endsWith('.zip')) return readShapefileZip(await f.arrayBuffer());
  if (n.endsWith('.kml')) return readKML(await f.text());
  if (n.endsWith('.kmz')) throw new Error('A KMZ is a zipped KML: unzip it and import the .kml inside.');
  if (n.endsWith('.shp')) throw new Error('Zip the shapefile first: the .shp, .dbf, .shx and .prj together in one .zip.');
  return readGeoJSON(await f.text());
}
const KIND_OF = n => /\.zip$/i.test(n) ? ['zip', 'application/zip'] : /\.kml$/i.test(n) ? ['kml', 'application/vnd.google-earth.kml+xml'] : ['geojson', 'application/geo+json'];

// One GIS file → a layer (Admin › Import, and Admin › Layers' upload, one file or several): a layer_sources row of kind gis with
// its feature class, the original kept in bucket gis, its features saved 400 at a time (each batch tried again on a hiccup).
// append = { key, match }: add the file to a layer that's already there instead; a feature whose match field (e.g. parcel_id) is
// already in the layer replaces that one's shape and fields (only if they differ), the rest are added, so nothing is doubled.
// Returns how many features were saved or replaced; throws with a plain reason (Import history can undo what was saved).
async function saveBatch(rows, onProgress) {
  for (let tries = 1; ; tries++) {   // a phone connection can drop one batch of many: try it again before stopping
    try { return await insertMany('gis_features', rows); }
    catch (err) { if (tries >= 3 || /permission|violates|invalid/i.test(err.message)) throw err; onProgress(`Connection hiccup, trying again (${tries})…`); await new Promise(r => setTimeout(r, 1500 * tries)); }
  }
}
// Every imported feature has an ID (Samuel, Dec 28: "every layer should get an ID field"): the database gives each one a
// permanent global_id (C3, migration 20261228110000); a file's own gis_id is kept as the source's ID, and a feature that
// replaces a matched one keeps that one's gis_id when the new file has none. Otto no longer makes up a gis_id itself.
export const ID_FIELD = 'gis_id';
const withId = (props, keep) => { const p = { ...(props || {}) }; if ((p[ID_FIELD] == null || p[ID_FIELD] === '') && keep) p[ID_FIELD] = keep; return p; };
const idFirst = list => {   // the file's own ID field first in the layer's field list
  const own = list.find(p => p.key === ID_FIELD);
  return own ? [{ ...own, label: own.label && own.label !== ID_FIELD.replace(/_/g, ' ') ? own.label : 'GIS ID' }, ...list.filter(p => p !== own)] : list;
};
export async function importLayer({ file, parsed, name, folder, title, featureClass = null, layerType = null, append = null, onProgress = () => {}, turnOn = true }) {
  const total = parsed.features.length;
  if (append) {
    const { key, match } = append;
    let existing = new Map();
    if (match) {
      onProgress('Reading what the layer already has…');
      const { data } = await selectAll('gis_features', { select: `id,k:properties->>${match},geojson,properties`, layer_key: `eq.${key}`, order: 'id.asc', limit: 250000 });
      existing = new Map(data.filter(r => r.k != null && r.k !== '').map(r => [String(r.k), r]));
    }
    const fresh = [], replace = [];
    for (const ft of parsed.features) {
      const k = match ? ft.properties?.[match] : null, old = k != null && k !== '' ? existing.get(String(k)) : null;
      if (!old) fresh.push({ layer_key: key, geojson: ft.geometry, properties: withId(ft.properties) });
      else { const props = withId(ft.properties, old.properties?.[ID_FIELD]);
        if (JSON.stringify(old.geojson) !== JSON.stringify(ft.geometry) || JSON.stringify(old.properties) !== JSON.stringify(props)) replace.push([old.id, { geometry: ft.geometry, properties: props }]); }
    }
    let n = 0;
    for (let i = 0; i < fresh.length; i += CHUNK) { await saveBatch(fresh.slice(i, i + CHUNK), onProgress); n += Math.min(CHUNK, fresh.length - i); onProgress(`Added ${n.toLocaleString()} of ${fresh.length.toLocaleString()} new features…`); }
    for (const [i, [id, ft]] of replace.entries()) { await update('gis_features', id, { geojson: ft.geometry, properties: ft.properties || {} }); if (i % 25 === 0) onProgress(`Replaced ${i + 1} of ${replace.length}…`); }
    const { data: [src] } = await select('layer_sources', { select: 'id,definition', key: `eq.${key}` });
    const props = new Map((src?.definition?.properties || []).map(p => [p.key, p]));
    for (const p of idFirst(parsed.properties)) if (!props.has(p.key)) props.set(p.key, p);
    if (src) await update('layer_sources', src.id, { definition: { ...src.definition, ...(layerType && !src.definition?.layer_type ? { layer_type: layerType } : {}), properties: [...props.values()], features: Number(src.definition?.features || 0) + fresh.length }, updated_at: new Date().toISOString() });
    await M.loadCatalog();
    onProgress(`Done: ${fresh.length.toLocaleString()} added, ${replace.length.toLocaleString()} replaced, ${(total - fresh.length - replace.length).toLocaleString()} already the same.`);
    return fresh.length + replace.length;
  }
  const key = `gis_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  await insert('layer_sources', { key, label: name, folder: folder || 'Imported', kind: 'gis', spatial: true, sort: 1000, feature_class: featureClass || 'imported',
    min_zoom: total > BY_VIEW_OVER ? BY_VIEW_ZOOM : total > 5000 ? 12 : null,   // a big layer draws from about town size; one over 20,000 is read by view from zoom 13
    definition: { properties: idFirst(parsed.properties).map(p => ({ ...p })), layer_type: layerType || 'reference', title: title || null, geometry: parsed.geometry, file_name: file.name, features: total } });
  onProgress('Keeping the original file…');
  const [ext, mime] = KIND_OF(file.name);
  try { await uploadFile('gis', `${key}/${gisKey(file.name.replace(/\.[^.]+$/, ''))}.${ext}`, file, mime); }
  catch (err) { console.warn('gis upload', err); }   // the layer still works; the original just isn't kept
  let n = 0;
  for (let i = 0; i < total; i += CHUNK) {
    await saveBatch(parsed.features.slice(i, i + CHUNK).map(ft => ({ layer_key: key, geojson: ft.geometry, properties: withId(ft.properties) })), onProgress);
    n = Math.min(i + CHUNK, total); onProgress(`Saved ${n.toLocaleString()} of ${total.toLocaleString()} features…`);
  }
  await M.loadCatalog();
  if (turnOn) { const layerKey = await M.addLayer('layer', { name, source: key }); if (layerKey) M.setLayer(layerKey, true); }
  return n;
}

// Admin › Import: "A GIS file as a map layer"
export function gisImportSection() {
  const box = h('section.block.gis-import');
  const msg = h('p.form-msg', { role: 'alert' }), progress = h('p.muted', { role: 'status' });
  const file = h('input#gis-file', { type: 'file', accept: '.geojson,.json,.zip,.kml,application/geo+json,application/json,application/zip,application/vnd.google-earth.kml+xml' });
  const name = h('input#gis-name', { placeholder: 'e.g. Beverly parcels' });
  const folder = h('input#gis-folder', { value: 'Imported' });
  const title = h('select#gis-title');
  let parsed = null;
  file.addEventListener('change', async () => {
    msg.textContent = ''; parsed = null; clear(title);
    const f = file.files[0]; if (!f) return;
    try {
      progress.textContent = 'Reading…';
      parsed = await readGISFile(f);
      if (!name.value) name.value = f.name.replace(/\.(geo)?json$|\.zip$|\.kml$/i, '').replace(/[_-]+/g, ' ');
      clear(title, h('option', { value: '' }, '(number only)'), parsed.properties.map(p => h('option', { value: p.key, selected: /^(name|title|label)$/i.test(p.key) }, p.key)));
      progress.textContent = `${parsed.features.length.toLocaleString()} features · ${parsed.geometry}${parsed.mixed ? ' (mixed: drawn as shapes)' : ''} · ${parsed.properties.length} fields${parsed.note ? `. ${parsed.note}` : ''}`;
    } catch (e) { msg.textContent = e.message; progress.textContent = ''; }
  });
  const go = async e => {
    e.preventDefault();
    if (!parsed) { msg.textContent = 'Choose a GIS file first.'; return file.focus(); }
    if (!name.value.trim()) { msg.textContent = 'Give the layer a name.'; return name.focus(); }
    const btn = box.querySelector('button[type=submit]'); btn.disabled = true; msg.textContent = '';
    const f = file.files[0];
    try {
      const n = await importLayer({ file: f, parsed, name: name.value.trim(), folder: folder.value.trim(), title: title.value, onProgress: t => { progress.textContent = t; } });
      toast(`${name.value.trim()}: ${n.toLocaleString()} features, now a layer on the map`);
      progress.textContent = `Done: ${n.toLocaleString()} features. It's in the Layers panel, and in Admin › Layers.`;
      file.value = ''; parsed = null; name.value = '';
    } catch (err) { msg.textContent = `Stopped: ${err.message}. Import history can undo what was saved.`; }
    btn.disabled = false;
  };
  return clear(box, h('h3', 'A GIS file as a map layer'),
    h('p.muted', 'A zipped shapefile (with its .prj: State Plane is converted), KML, or GeoJSON in WGS 84. Each feature keeps all its fields. The original file is kept too.'),
    h('form', { onSubmit: go },
      h('div.form-field', h('label', { for: 'gis-file' }, 'File'), file),
      h('div.form-grid', h('div.form-field', h('label', { for: 'gis-name' }, 'Layer name'), name), h('div.form-field', h('label', { for: 'gis-folder' }, 'Folder'), folder)),
      h('div.form-field', h('label', { for: 'gis-title' }, 'Display field'), title),
      progress, msg, h('button.btn.primary', { type: 'submit' }, icon('layers', 16), 'Import as a layer')));
}

// Import history: GIS layers (the layer_sources rows of kind gis), with Undo
export function gisHistorySection(onChange) {
  const box = h('section.block');
  const load = async () => {
    try {
      const { data } = await select('layer_sources', { select: 'id,key,label,definition,hidden,notes,created_at', kind: 'eq.gis', order: 'created_at.desc' });
      clear(box, h('h3', 'GIS layers'), data.length ? h('div.table-wrap', h('table.data.dense', { 'aria-label': 'GIS layer imports' },
        h('thead', h('tr', ['Layer', 'File', 'Features', 'When', ''].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', data.map(r => h('tr', h('td', r.label), h('td', r.definition?.file_name || ''), h('td.num', String(r.definition?.features ?? '')),
          h('td.nowrap', dateTime(r.created_at)),
          h('td', /^Undone/.test(r.notes || '') ? h('span.muted', r.notes) : h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
            if (!confirm(`Undo ${r.label}? This removes its features from the map. The original file stays in storage.`)) return;
            try {
              await removeWhere('gis_features', { layer_key: `eq.${r.key}` });
              await update('layer_sources', r.id, { hidden: true, notes: `Undone ${new Date().toISOString().slice(0, 10)}` });
              toast(`Undid ${r.label}`); await M.loadCatalog(); M.refresh(); load(); onChange?.();
            } catch (e) { toast(e.message, { error: true }); }
          } }, 'Undo')))))))
        : h('p.muted', 'No GIS files imported yet.'));
    } catch (e) { clear(box, h('p.muted', `GIS layers: ${e.message}`)); }
  };
  load();
  return box;
}

// Export one source: GeoJSON (spatial) or CSV
const csvCell = v => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCSV(rows) {
  const flat = rows.map(r => { const o = {}; const walk = (x, p) => { for (const [k, v] of Object.entries(x || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && !v.type) walk(v, `${p}${k}.`); else o[`${p}${k}`] = v; } }; walk(r, ''); return o; });
  const cols = [...new Set(flat.flatMap(Object.keys))];
  return [cols.join(','), ...flat.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\n');
}
function save(text, name, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const EXPORT_MAX = 50000;
const fileBase = src => gisKey(src.label).toLowerCase();
// A source's rows as files: CSV always, GeoJSON too when it's on the map
async function sourceFiles(key, formats = ['csv', 'geojson']) {
  const src = SOURCES[key];
  if (!src || src.remote) throw new Error(src?.remote ? 'An outside service layer stays with that service' : 'Unknown layer source');
  const { data } = await selectAll(src.table, buildQuery(src, [], { limit: EXPORT_MAX, spatialOnly: false }));
  const rows = data || [], out = [];
  if (formats.includes('geojson') && src.spatial) out.push({ ext: 'geojson', type: 'application/geo+json', data: JSON.stringify(toFeatures(src, rows)) });
  if (formats.includes('csv')) out.push({ ext: 'csv', type: 'text/csv', data: toCSV(rows.map(({ geojson, ...r }) => r)) });
  return { src, rows: rows.length, full: rows.length >= EXPORT_MAX, files: out };
}
export async function exportSource(key, format) {
  const { src, rows, files } = await sourceFiles(key, [format]);
  const f = files[0];
  if (!f) throw new Error('This layer has no locations to export as GeoJSON');
  save(f.data, `otto-${fileBase(src)}-${new Date().toISOString().slice(0, 10)}.${f.ext}`, f.type);
  return rows;
}

// Admin › Export everything: one zip with every layer source in Otto's database (CSV, + GeoJSON when on the map) and how
// Otto is set up (fields, layer sources, layouts). Made in the browser; nothing leaves his device but the download.
export async function exportEverything(onProgress = () => {}) {
  const { makeZip } = await import('../zip.js');
  const stamp = new Date().toISOString().slice(0, 10), files = [], notes = [];
  const keys = Object.keys(SOURCES).filter(k => !SOURCES[k].remote && SOURCES[k].table);
  let i = 0;
  for (const k of keys) {
    onProgress(`Layer ${++i} of ${keys.length}: ${SOURCES[k].label}…`);
    try {
      const r = await sourceFiles(k);
      const folder = r.src.spatial ? 'map layers' : 'tables';
      for (const f of r.files) files.push({ name: `${folder}/${fileBase(r.src)}.${f.ext}`, data: f.data });
      notes.push(`${r.src.label}: ${r.rows.toLocaleString()} rows${r.full ? ` (the first ${EXPORT_MAX.toLocaleString()} only)` : ''}`);
    } catch (e) { notes.push(`${SOURCES[k].label}: not exported (${e.message})`); }
  }
  onProgress('How Otto is set up…');
  const setup = [['fields', 'key,label,type,unit,digits,options,scope,entity,asset_class_id,asset_type_id,activity_id,hidden,sort'], ['layer_sources', '*'],
    ['asset_classes', 'id,name,side_table,layout'], ['asset_types', 'id,name,group_id,layout'], ['activities', 'id,name,service_kind,layout']];
  for (const [t, sel] of setup) {
    try { const { data } = await select(t, { select: sel, order: 'id.asc' }); files.push({ name: `setup/${t}.json`, data: JSON.stringify(data || [], null, 2) }); }
    catch (e) { notes.push(`setup/${t}: not exported (${e.message})`); }
  }
  files.unshift({ name: 'README.txt', data: `Otto export, ${new Date().toLocaleString()}\n\n` +
    'map layers/: each layer source with locations, as GeoJSON (WGS 84) and CSV.\ntables/: sources without locations, as CSV.\n' +
    'setup/: fields, layer sources and layouts, as JSON.\nOutside-service layers (ArcGIS, tiles, WMS) stay with their service and are not included.\n\n' + notes.join('\n') + '\n' });
  const blob = makeZip(files);
  const a = h('a', { href: URL.createObjectURL(blob), download: `otto-export-${stamp}.zip` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return { files: files.length, bytes: blob.size, notes };
}

export function exportEverythingSection() {
  const status = h('p.muted', { role: 'status' });
  const btn = h('button.btn.primary', { type: 'button', onClick: async () => {
    btn.disabled = true;
    try { const r = await exportEverything(t => { status.textContent = t; });
      status.textContent = `Done: ${r.files} files, ${(r.bytes / 1048576).toFixed(1)} MB. ${r.notes.filter(n => /not exported|only\)/.test(n)).join(' · ')}`.trim(); }
    catch (e) { status.textContent = `Stopped: ${e.message}`; }
    btn.disabled = false;
  } }, icon('download', 16), 'Export everything');
  return h('section.block.export-all', h('h3', 'Export everything'),
    h('p.muted', 'One zip: every layer and table as CSV (and GeoJSON for what\'s on the map), plus how Otto is set up (fields, layer sources, layouts). It downloads to this device.'),
    btn, status);
}
