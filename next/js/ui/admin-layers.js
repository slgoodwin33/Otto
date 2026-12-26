// Admin › Layers (Samuel, Dec 26: "layer manager… load in all the layers the right way"): one list of every layer source
// (table layer_sources): what it is, where its data comes from, its folder in Add layer, zoom range, order, and whether it
// is offered. The map layers made from it (map_sets) keep their own style and filter; this page is about the sources.
// Nothing is deleted: a source is hidden instead (layers already made from it keep working).
import { h, clear, toast, icon } from '../util.js';
import { select, update } from '../api.js';
import { SOURCES } from '../sources.js';
import * as M from '../map.js';
import { exportSource } from './admin-gis.js';

const KIND = { table: 'Otto table', gis: 'Imported file', xyz: 'Tiles (XYZ)', wms: 'WMS', arcgis: 'ArcGIS REST', geojson: 'GeoJSON address' };
const where = (r, src) => r.kind === 'table' ? (src?.table || r.definition?.table || '') : r.kind === 'gis' ? 'gis_features' : r.url || '';

export function layersAdminPage() {
  const body = h('div', h('p.muted', 'Loading…'));
  let rows = [], uses = new Map();
  const load = async () => {
    try {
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
    const shut = () => clear(li, h('div.ls-line',
      h('button.st-row.ls-row', { type: 'button', 'aria-expanded': 'false', onClick: open },
        h('span.st-label', r.label, r.hidden ? h('span.badge', 'Hidden') : null),
        h('span.st-type', r.folder || '—'),
        h('span.st-key', `${KIND[r.kind] || r.kind} · ${where(r, src)} · ${r.spatial ? 'on the map' : 'table only'} · ${uses.get(r.key) || 0} layer${uses.get(r.key) === 1 ? '' : 's'}`,
          r.min_zoom != null || r.max_zoom != null ? ` · zoom ${r.min_zoom ?? 0}–${r.max_zoom ?? 24}` : '')),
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
        src ? h('div.row-actions.ls-export', h('span.muted', 'Export'),
          ['geojson', 'csv'].filter(f => f === 'csv' || r.spatial).map(f => h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Export ${r.label} as ${f === 'csv' ? 'CSV' : 'GeoJSON'}`,
            onClick: async () => { try { const n = await exportSource(r.key, f); toast(`${r.label}: ${n} rows exported`); } catch (e) { toast(e.message, { error: true }); } } },
            f === 'csv' ? 'CSV' : 'GeoJSON'))) : null));
      label.focus();
    };
    shut();
    return li;
  };
  const draw = () => clear(body,
    h('datalist#ls-folders', folders().map(f => h('option', { value: f }))),
    rows.length ? h('ul.st-list', { 'aria-label': 'Layer sources' }, rows.map(item))
      : h('p.empty-note', 'No layer sources in the database yet. The app uses the ones built in.'));
  load();
  return h('div.page', h('h2.page-title', 'Layers'),
    h('p.muted', 'Every kind of layer Otto can draw, and where its data comes from. Tap one to rename it, move it to another folder in Add layer, set the zooms it shows at, or hide it. Import a GIS file in Import to add one.'), body);
}
