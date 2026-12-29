// Admin › Layers (Samuel, Dec 26: "layer manager… load in all the layers the right way"): one list of every layer source
// (table layer_sources): what it is, where its data comes from, its folder in Add layer, zoom range, order, and whether it
// is offered. The map layers made from it (map_sets) keep their own style and filter; this page is about the sources.
// Nothing is deleted: a source is hidden instead (layers already made from it keep working).
import { TYPE_LABEL } from './admin-structure.js';
import { newClassForm, NEW_CLASS } from './new-class.js';
import { h, clear, toast, icon } from '../util.js';
import { select, update, insert } from '../api.js';
import { describeArcgis, arcgisLayerUrl } from '../remote.js';
import { SOURCES } from '../sources.js';
import * as M from '../map.js';
import { exportSource, readGISFile, importLayer } from './admin-gis.js';
import { loadLibraries, valuesOf, pathLabel } from '../libraries.js';
import { panelLayersSection } from './admin-panel-layers.js';

// The Feature classes library as a dropdown: top values, children indented under them (Land › Parcels)
export function featureClassSelect(attrs, current, { allowNew = false } = {}) {
  const vals = valuesOf('feature_classes', { all: true }).filter(v => v.active || v.code === current);
  const tops = vals.filter(v => !v.parent_id);
  return h('select', attrs, h('option', { value: '' }, '— none —'),
    tops.flatMap(t => [h('option', { value: t.code, selected: t.code === current }, t.label),
      ...vals.filter(c => c.parent_id === t.id).map(c => h('option', { value: c.code, selected: c.code === current }, `${t.label} › ${c.label}`))]),
    allowNew ? h('option', { value: NEW_CLASS }, 'New feature class…') : null);
}
const classLabels = () => valuesOf('feature_classes', { all: true }).map(v => v.label);

const KIND = { table: 'Otto table', gis: 'Imported file', xyz: 'Tiles (XYZ)', wms: 'WMS', arcgis: 'ArcGIS REST', geojson: 'GeoJSON address' };
const where = (r, src) => r.kind === 'table' ? (src?.table || r.definition?.table || '') : r.kind === 'gis' ? 'gis_features' : r.url || '';

// Layer types (Samuel, Dec 28: "I should also be able to define the layer type like if it's an asset"). Stored on the layer
// (layer_sources.definition.layer_type). What an asset layer does beyond that (each feature an asset with work and history)
// waits on its design and his yes; for now it's recorded and shown.
export const LAYER_TYPES = { reference: 'Reference (map only)', asset: 'Asset (things you own or look after)' };
// field types offered for an uploaded file's fields (ArcGIS-like: text, integer, double, date…)
const GIS_TYPES = ['text', 'int', 'num', 'usd', 'date', 'datetime', 'year', 'bool', 'url', 'note'];

// Two Admin pages share this: "GIS integration" (part 'integration': upload layers made outside OTTO, set their name, feature
// class, layer type and field types) and "Layers" (every layer source: outside services, names, zooms, feature class, hide).
export function layersAdminPage({ part = 'layers' } = {}) {
  const body = h('div', h('p.muted', 'Loading…'));
  let rows = [], uses = new Map();
  const load = async () => {
    try {
      await loadLibraries();
      const [{ data: ls }, { data: sets }] = await Promise.all([
        select('layer_sources', { select: '*', order: 'sort.asc,id.asc' }),
        select('map_sets', { select: 'id,source_key', kind: 'in.(layer,work_layer)' })]);
      rows = ls || [];
      uses = new Map(); for (const s of sets || []) if (s.source_key) uses.set(s.source_key, (uses.get(s.source_key) || 0) + 1);
      draw();
    } catch (e) { clear(body, h('p.error', 'Could not load the layer sources.'), h('p.muted', e.message)); }
  };
  const save = async (r, patch, what) => {
    try { await update('layer_sources', r.id, { ...patch, updated_at: new Date().toISOString() }); Object.assign(r, patch); toast(what); M.loadCatalog(); return true; }
    catch (e) { toast(`Not saved: ${e.message}`, { error: true }); return false; }
  };
  const move = async (i, d) => {   // swap with the neighbour; sorts are renumbered 10, 20… so they stay distinct
    const j = i + d; if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    try { await Promise.all(rows.map((r, k) => r.sort === (k + 1) * 10 ? null : update('layer_sources', r.id, { sort: (k + 1) * 10 }).then(() => { r.sort = (k + 1) * 10; })));
      M.loadCatalog(); draw(); body.querySelector(`[data-ls="${rows[j].id}"] .ls-row`)?.focus(); }
    catch (e) { toast(e.message, { error: true }); load(); }
  };
  const folders = () => [...new Set(rows.map(r => r.folder).filter(Boolean))].sort();

  const item = (r, i) => {
    const li = h('li.st-field', { dataset: { ls: r.id } });
    const src = SOURCES[r.key];
    const fcSel = featureClassSelect({ 'aria-label': `Feature class of ${r.label}`, class: 'ls-fc',
      onChange: e => save(r, { feature_class: e.target.value || null }, `${r.label}: ${pathLabel('feature_classes', e.target.value) || 'no feature class'}`) }, r.feature_class);
    const n = r.kind === 'gis' ? Number(r.definition?.features) : null;
    const shut = () => clear(li, h('div.ls-line',
      h('button.st-row.ls-row', { type: 'button', 'aria-expanded': 'false', onClick: open },
        h('span.st-label', r.label, r.hidden ? h('span.badge', 'Hidden') : null),
        h('span.st-type', r.folder || '—'),
        h('span.st-key', `${KIND[r.kind] || r.kind} · ${where(r, src)} · ${r.spatial ? 'on the map' : 'table only'} · ${uses.get(r.key) || 0} layer${uses.get(r.key) === 1 ? '' : 's'}`,
          n ? ` · ${n.toLocaleString()} features${r.definition?.geometry ? ` (${r.definition.geometry})` : ''}` : '',
          r.min_zoom != null || r.max_zoom != null ? ` · zoom ${r.min_zoom ?? 0}–${r.max_zoom ?? 24}` : '',
          r.kind === 'gis' && r.created_at ? ` · uploaded ${new Date(r.created_at).toLocaleDateString()}` : '')),
      fcSel,
      h('div.ls-order',
        h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move ${r.label} up`, disabled: i === 0, onClick: () => move(i, -1) }, icon('up', 16)),
        h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move ${r.label} down`, disabled: i === rows.length - 1, onClick: () => move(i, 1) }, icon('down', 16)))));
    const open = () => {
      const id = `ls-${r.id}`, msg = h('p.form-msg', { role: 'alert' });
      const label = h('input', { id: `${id}-label`, value: r.label, required: true });
      const folder = h('input', { id: `${id}-folder`, value: r.folder ?? '', list: 'ls-folders', placeholder: 'e.g. Places' });
      const zmin = h('input', { id: `${id}-zmin`, type: 'number', min: 0, max: 24, step: 0.5, value: r.min_zoom ?? '', placeholder: '0' });
      const zmax = h('input', { id: `${id}-zmax`, type: 'number', min: 0, max: 24, step: 0.5, value: r.max_zoom ?? '', placeholder: '24' });
      const hidden = h('input', { id: `${id}-hidden`, type: 'checkbox', checked: !!r.hidden });
      const notes = h('input', { id: `${id}-notes`, value: r.notes ?? '' });
      clear(li, h('form.st-edit', { onSubmit: async e => {
        e.preventDefault();
        const n = v => v === '' ? null : Number(v);
        const patch = { label: label.value.trim(), folder: folder.value.trim() || null, min_zoom: n(zmin.value), max_zoom: n(zmax.value), hidden: hidden.checked, notes: notes.value.trim() || null };
        if (!patch.label) { msg.textContent = 'A layer source needs a name.'; return label.focus(); }
        if (patch.min_zoom != null && patch.max_zoom != null && patch.min_zoom >= patch.max_zoom) { msg.textContent = 'The smallest zoom must be below the largest.'; return zmin.focus(); }
        if (await save(r, patch, `${patch.label} saved`)) { draw(); }
      } },
        h('div.st-edit-head', h('code.st-key', `${r.key} · ${KIND[r.kind] || r.kind} · ${where(r, src)}`),
          h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close without saving', onClick: shut }, icon('close', 16))),
        h('div.form-grid', h('div.form-field', h('label', { for: label.id }, 'Name'), label), h('div.form-field', h('label', { for: folder.id }, 'Folder in Add layer'), folder)),
        h('div.form-grid', h('div.form-field', h('label', { for: zmin.id }, 'Show from zoom'), zmin), h('div.form-field', h('label', { for: zmax.id }, 'Show up to zoom'), zmax)),
        h('div.form-field', h('label', { for: notes.id }, 'Notes'), notes),
        h('label.check', hidden, ' Hidden: not offered in Add layer (layers already made from it keep working)'),
        src?.fields?.length ? h('p.muted.st-used', `Fields: ${src.fields.map(f => f.label).join(', ')}`) : null,
        msg, h('div.row-actions', h('button.btn.primary', { type: 'submit' }, 'Save'), h('button.btn.ghost', { type: 'button', onClick: shut }, 'Cancel')),
        src && !src.remote ? h('div.row-actions.ls-export', h('span.muted', 'Export'),
          ['geojson', 'csv'].filter(f => f === 'csv' || r.spatial).map(f => h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Export ${r.label} as ${f === 'csv' ? 'CSV' : 'GeoJSON'}`,
            onClick: async () => { try { const n = await exportSource(r.key, f); toast(`${r.label}: ${n} rows exported`); } catch (e) { toast(e.message, { error: true }); } } },
            f === 'csv' ? 'CSV' : 'GeoJSON'))) : null));
      label.focus();
    };
    shut();
    return li;
  };
  // Add an outside layer: an ArcGIS REST layer or service, XYZ tiles, or WMS. It draws from that service; nothing is copied.
  const addForm = () => {
    const msg = h('p.form-msg', { role: 'alert' }), found = h('p.muted.small', { 'aria-live': 'polite' });
    const kind = h('select#ol-kind', { onChange: () => { wmsBox.hidden = kind.value !== 'wms'; hint.textContent = HINT[kind.value]; found.textContent = ''; seen = null; } },
      [['arcgis', 'ArcGIS REST (FeatureServer / MapServer)'], ['xyz', 'Tiles (XYZ)'], ['wms', 'WMS']].map(([v, t]) => h('option', { value: v }, t)));
    const HINT = { arcgis: 'A layer (ending in /FeatureServer/0 or /MapServer/3) gives features you can tap; a whole MapServer gives a picture.',
      xyz: 'A tile address with {z}, {x} and {y}, e.g. https://…/{z}/{x}/{y}.png', wms: 'The WMS address (without ?service=…) and the layer names it lists.' };
    const hint = h('span.form-hint', HINT.arcgis);
    const url = h('input#ol-url', { type: 'url', inputmode: 'url', placeholder: 'https://', autocomplete: 'off', onChange: () => { seen = null; found.textContent = ''; } });
    const name = h('input#ol-name');
    const folder = h('input#ol-folder', { list: 'ls-folders', value: 'Outside services' });
    const layers = h('input#ol-layers', { placeholder: 'e.g. 0,1' });
    const wmsBox = h('div.form-field', { hidden: true }, h('label', { for: 'ol-layers' }, 'WMS layers'), layers);
    let seen = null;
    const check = async () => {
      msg.textContent = ''; found.textContent = 'Asking the service…';
      try { seen = await describeArcgis(url.value.trim());
        if (!name.value.trim() && seen.name) name.value = seen.name;
        found.textContent = seen.mode === 'features' ? `A feature layer: ${seen.geometry}s, ${seen.fields.length} fields. Shows from zoom 14 (change it after).` : 'A map service: drawn as a picture.';
        return true;
      } catch (e) { found.textContent = ''; msg.textContent = `The service didn't answer: ${e.message}`; return false; }
    };
    return h('details.ol-add', h('summary', icon('plus', 14), 'Add an outside layer'),
      h('form.ol-form', { noValidate: true, onSubmit: async e => {
        e.preventDefault(); msg.textContent = '';
        const u = url.value.trim(), k = kind.value;
        if (!/^https:\/\//i.test(u)) { msg.textContent = 'The address has to start with https://'; return url.focus(); }
        if (k === 'xyz' && !/\{z\}/.test(u)) { msg.textContent = 'A tile address needs {z}, {x} and {y} in it.'; return url.focus(); }
        if (k === 'wms' && !layers.value.trim()) { msg.textContent = 'Name the WMS layers to draw.'; return layers.focus(); }
        if (k === 'arcgis' && !seen && !(await check())) return;
        if (!name.value.trim()) { msg.textContent = 'Give it a name.'; return name.focus(); }
        const key = `ext_${Date.now().toString(36)}`;
        const definition = k === 'arcgis' && seen?.mode === 'features' ? { mode: 'features', geometry: seen.geometry, fields: seen.fields, title: seen.title, attribution: seen.attribution }
          : k === 'wms' ? { mode: 'tiles', layers: layers.value.trim() } : { mode: 'tiles', attribution: seen?.attribution || '' };
        try {
          await insert('layer_sources', { key, label: name.value.trim(), kind: k, url: u, folder: folder.value.trim() || 'Outside services', spatial: true, definition,
            min_zoom: k === 'arcgis' && arcgisLayerUrl(u) ? 14 : null, sort: (rows.at(-1)?.sort ?? 0) + 10, notes: 'Added in Admin › Layers' });
          await M.loadCatalog();
          const lk = await M.addLayer('layer', { name: name.value.trim(), source: key, group: folder.value.trim() || 'Outside services' });
          if (lk) M.setLayer(lk, true);
          toast(`${name.value.trim()} added to the map`); load();
        } catch (e) { msg.textContent = `Not added: ${e.message}`; }
      } },
        h('div.form-grid', h('div.form-field', h('label', { for: 'ol-kind' }, 'Kind'), kind), h('div.form-field', h('label', { for: 'ol-url' }, 'Address'), url, hint)),
        wmsBox, found,
        h('div.form-grid', h('div.form-field', h('label', { for: 'ol-name' }, 'Name'), name), h('div.form-field', h('label', { for: 'ol-folder' }, 'Folder in Add layer'), folder)),
        msg, h('div.row-actions', h('button.btn.primary', { type: 'submit' }, 'Add to the map'),
          h('button.btn.ghost', { type: 'button', onClick: () => { if (kind.value === 'arcgis') check(); } }, 'Check the address'))));
  };
  // Upload (B4, Samuel Dec 27: "upload multiple layers at once … a bulk upload"): pick several files; each is read and shown
  // before anything is saved (name, geometry, features, fields, feature class, name-by, or why it can't be read); Upload all
  // loads them one after another, a file that fails is marked and the rest carry on. "Add to" puts a file into a layer that's
  // already there, matching on a key field (parcel_id) so a town can be added or replaced later without doubles.
  const uploadForm = () => {
    const files = h('input#lu-files', { type: 'file', multiple: true, accept: '.geojson,.json,.zip,.kml,application/geo+json,application/json,application/zip,application/vnd.google-earth.kml+xml' });
    const list = h('ul.lu-list', { 'aria-label': 'Files to upload' }), status = h('p.muted', { role: 'status' });
    const go = h('button.btn.primary', { type: 'button', hidden: true }, icon('layers', 16), 'Upload all');
    const offerSlot = h('div');
    let items = [], offer = null;   // offer: a class just made, to use for the other files too
    const offerBox = () => {
      const others = offer ? items.filter(x => x.parsed && !x.done && x !== offer.from && x.featureClass !== offer.code) : [];
      if (!others.length) return null;
      return h('div.lu-offer', { role: 'status' }, h('span', `Use ${pathLabel('feature_classes', offer.code)} for the other ${others.length === 1 ? 'file' : `${others.length} files`} too?`),
        h('button.btn.sm', { type: 'button', onClick: () => { others.forEach(x => { x.featureClass = offer.code; }); offer = null; drawList(); } }, 'Use for all'),
        h('button.btn.ghost.sm', { type: 'button', onClick: () => { offer = null; drawList(); } }, 'No'));
    };
    const gisLayers = () => rows.filter(r => r.kind === 'gis' && !r.hidden);
    const itemRow = (it, i) => {
      const id = `lu-${i}`;
      if (it.error) return h('li.lu-item.is-bad', h('strong', it.file.name), h('span.form-msg', ` Can't be read: ${it.error}`));
      const p = it.parsed;
      const name = h('input', { id: `${id}-name`, value: it.name, onInput: e => { it.name = e.target.value; } });
      // a new feature class can be made right here (the picked files stay); it's then offered to the other files
      const fc = it.adding
        ? newClassForm({ kind: 'feature', id: `${id}-fc`, existing: classLabels(),
            onSaved: code => { it.adding = false; it.featureClass = code; offer = { code, from: it }; drawList(); list.querySelector(`#${id}-fc`)?.focus(); },
            onCancel: () => { it.adding = false; drawList(); list.querySelector(`#${id}-fc`)?.focus(); } })
        : featureClassSelect({ id: `${id}-fc`, onChange: e => { if (e.target.value === NEW_CLASS) { it.adding = true; drawList(); } else it.featureClass = e.target.value || null; } }, it.featureClass, { allowNew: true });
      const title = h('select', { id: `${id}-title`, onChange: e => { it.title = e.target.value; } }, h('option', { value: '' }, '(number only)'),
        p.properties.map(x => h('option', { value: x.key, selected: x.key === it.title }, x.key)));
      const match = h('select', { id: `${id}-match`, onChange: e => { it.match = e.target.value; } }, h('option', { value: '' }, '(append all as new features)'),
        p.properties.map(x => h('option', { value: x.key, selected: x.key === it.match }, `match on ${x.key}`)));
      const matchBox = h('div.form-field', { hidden: !it.appendTo }, h('label', { for: match.id }, 'Update features that match on'), match);
      const into = h('select', { id: `${id}-into`, onChange: e => { it.appendTo = e.target.value || null; matchBox.hidden = !it.appendTo; nameBox.hidden = !!it.appendTo; } },
        h('option', { value: '' }, 'A new layer'), gisLayers().map(r => h('option', { value: r.key, selected: r.key === it.appendTo }, `Add to ${r.label}`)));
      const nameBox = h('div.form-field', { hidden: !!it.appendTo }, h('label', { for: name.id }, 'Layer name'), name);
      const ltype = h('select', { id: `${id}-type`, onChange: e => { it.layerType = e.target.value; } },
        Object.entries(LAYER_TYPES).map(([k, l]) => h('option', { value: k, selected: k === (it.layerType || 'reference') }, l)));
      const fieldsBox = h('details.lu-fields', { open: !!it.fieldsOpen, onToggle: e => { it.fieldsOpen = e.target.open; } },
        h('summary', `Fields (${p.properties.length}): alias and type`),
        p.properties.length ? h('div.table-wrap', h('table.data.dense', { 'aria-label': `Fields of ${it.file.name}` },
          h('thead', h('tr', h('th', { scope: 'col' }, 'Field'), h('th', { scope: 'col' }, 'Alias'), h('th', { scope: 'col' }, 'Type'))),
          h('tbody', p.properties.map((f, k) => h('tr',
            h('td', h('code', f.key)),
            h('td', h('input', { value: f.label || '', 'aria-label': `Alias of ${f.key}`, onInput: e => { f.label = e.target.value; } })),
            h('td', h('select', { 'aria-label': `Type of ${f.key}`, onChange: e => { f.type = e.target.value; } },
              [...new Set([...GIS_TYPES, f.type || 'text'])].map(t => h('option', { value: t, selected: t === (f.type || 'text') }, TYPE_LABEL[t] || t))))))))) : h('p.muted', 'No fields.'));
      return h('li.lu-item', { dataset: { file: it.file.name } },
        h('p.lu-head', h('strong', it.file.name), h('span.muted', ` · ${p.features.length.toLocaleString()} features · ${p.geometry} · ${p.properties.length} fields${p.note ? ` · ${p.note}` : ''}`)),
        h('div.form-grid', h('div.form-field', h('label', { for: into.id }, 'Goes into'), into), nameBox),
        h('div.form-grid', it.adding ? h('div.form-field', h('p.form-label', 'Feature class'), fc) : h('div.form-field', h('label', { for: fc.id }, 'Feature class'), fc), h('div.form-field', h('label', { for: title.id }, 'Display field'), title)),
        h('div.form-grid', h('div.form-field', h('label', { for: ltype.id }, 'Layer type'), ltype)),
        fieldsBox, matchBox, it.out ? h('p', { class: it.failed ? 'form-msg' : 'muted', role: 'status' }, it.out) : null);
    };
    const drawList = () => { clear(offerSlot, offerBox()); clear(list, items.map(itemRow)); go.hidden = !items.some(it => it.parsed && !it.done); };
    files.addEventListener('change', async () => {
      items = []; offer = null; status.textContent = 'Reading…';
      for (const f of files.files) {
        try {
          const parsed = await readGISFile(f);
          // a parcel-style key means parcels; gis_id is only an ID (every layer has one), so it picks the match field, never the class
          const parcelKey = parsed.properties.find(x => /^(parcel_?id|loc_?id|map_?par_?id|pid)$/i.test(x.key))?.key || '';
          const keyField = parcelKey || parsed.properties.find(x => /^gis_?id$/i.test(x.key))?.key || '';
          items.push({ file: f, parsed, name: f.name.replace(/\.(geo)?json$|\.zip$|\.kml$/i, '').replace(/[_-]+/g, ' '),
            title: parsed.properties.find(x => /^(address|name|title|label)$/i.test(x.key))?.key || '', featureClass: /parcel/i.test(f.name) || parcelKey ? 'parcels' : null, match: keyField, appendTo: null });
        } catch (e) { items.push({ file: f, error: e.message }); }
      }
      const good = items.filter(it => it.parsed).length;
      status.textContent = `${good} of ${items.length} file${items.length === 1 ? '' : 's'} ready${good < items.length ? ' (the others are marked)' : ''}. Check each, then Upload all.`;
      drawList();
    });
    go.addEventListener('click', async () => {
      go.disabled = true; let ok = 0, bad = 0;
      for (const it of items) {
        if (!it.parsed || it.done) continue;
        if (!it.appendTo && !it.name.trim()) { it.out = 'Give it a layer name.'; it.failed = true; bad++; drawList(); continue; }
        try {
          const n = await importLayer({ file: it.file, parsed: it.parsed, name: it.name.trim(), folder: 'Imported', title: it.title, featureClass: it.featureClass, layerType: it.layerType || 'reference',
            append: it.appendTo ? { key: it.appendTo, match: it.match || null } : null,
            onProgress: t => { it.out = t; it.failed = false; const el = list.querySelector(`[data-file="${CSS.escape(it.file.name)}"] [role=status]`); if (el) el.textContent = t; else drawList(); } });
          if (it.appendTo && it.featureClass) { const r = rows.find(x => x.key === it.appendTo); if (r && !r.feature_class) await update('layer_sources', r.id, { feature_class: it.featureClass }); }
          it.done = true; it.out = it.appendTo ? it.out : `Done: ${n.toLocaleString()} features, now a layer on the map.`; ok++;
        } catch (e) { it.out = `Stopped: ${e.message}. Import history can undo what was saved; the other files carry on.`; it.failed = true; bad++; }
        drawList();
      }
      status.textContent = `${ok} uploaded${bad ? `, ${bad} not (marked below)` : ''}.`;
      toast(`${ok} layer file${ok === 1 ? '' : 's'} uploaded${bad ? `, ${bad} not` : ''}`, bad ? { error: true } : undefined);
      go.disabled = false; load();
    });
    return h('section.block.lu', h('h3', 'Upload layers'),
      h('p.muted', 'GeoJSON (WGS 84), a zipped shapefile or KML: one file or several at once. Each is checked before anything is saved.'),
      h('div.form-field', h('label', { for: 'lu-files' }, 'Files'), files), status, offerSlot, list, go);
  };
  let panel = null;    // the panel's layers (made once; it loads its own rows)
  let upload = null;   // made once: its review and results stay when the list below reloads
  const draw = () => part === 'integration' ? clear(body, upload ||= uploadForm()) : clear(body, panel ||= panelLayersSection(), h('h3.ls-sources-head', 'Layer sources'), addForm(),
    h('datalist#ls-folders', folders().map(f => h('option', { value: f }))),
    rows.length ? h('ul.st-list', { 'aria-label': 'Layer sources' }, rows.map(item))
      : h('p.empty-note', 'No layer sources in the database yet. The app uses the ones built in.'));
  load();
  if (part === 'integration') return h('div.page', h('h2.page-title', 'GIS integration'),
    h('p.muted', 'Bring in layers you put together outside OTTO. For each file: the layer name, its feature class, the layer type, and each field\'s alias and type. The Layers panel groups layers by feature class.'), body);
  return h('div.page', h('h2.page-title', 'Layers'),
    h('p.muted', 'First the layers on your Layers panel: show or hide each, rename it, set its feature class, layer type, colour and order. Below, every layer source OTTO can draw from: add an outside service, or tap one to rename it, change its folder or zooms, or hide it. Files are uploaded in GIS integration.'), body);
}
