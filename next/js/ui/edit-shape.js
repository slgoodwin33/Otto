// Editing a feature's shape in the app (B7, Samuel Dec 27: "I should have a way to update the geometry in app, like if I want
// to edit the GIS"). Phone first: an edit bar (Undo, Redo, Delete point, Here, Cancel, Save) over the map, a handle on every
// point to drag with a finger, a small + between points to add one. Points (an asset, a place) are dragged or put where the
// phone is; shapes (an imported feature, a zone, a place's footprint) are reshaped, or drawn new by tapping the map.
// Undo / Redo step through the edit; after saving, Undo puts the old shape back. Every save is in the record's History
// (change_log; imported features since the B7 trigger), so nothing is lost.
import { h, clear, toast, icon } from '../util.js';
import { select, update } from '../api.js';
import * as M from '../map.js';
import { token } from '../tokens.js';

// what each kind of record keeps its shape in
export const SHAPES = {
  gis_feature: { table: 'gis_features', shape: 'geojson' },
  zone: { table: 'zones', shape: 'geojson' },
  place: { table: 'locations', point: ['lat', 'lng'], footprint: 'geojson' },
  asset: { table: 'assets', point: ['location_lat', 'location_lng'] },
};
export const canEdit = entity => !!SHAPES[entity];
const MAX_HANDLES = 600;   // a shape with more points than this is edited in a desktop GIS (the phone would crawl)

let session = null;
export const editing = () => !!session;

// rings / paths of a geometry, without the closing point of a ring (put back on save)
function paths(g) {
  if (!g) return [];
  const open = r => (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? r.slice(0, -1) : r);
  if (g.type === 'Point') return [[g.coordinates]];
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'MultiLineString') return g.coordinates;
  if (g.type === 'Polygon') return g.coordinates.map(open);
  if (g.type === 'MultiPolygon') return g.coordinates.flatMap(p => p.map(open));
  return [];
}
function rebuild(type, ps, shape) {
  const close = r => (r.length ? [...r, r[0]] : r);
  if (type === 'Point') return { type, coordinates: ps[0][0] };
  if (type === 'LineString') return { type, coordinates: ps[0] };
  if (type === 'MultiLineString') return { type, coordinates: ps };
  if (type === 'Polygon') return { type, coordinates: ps.map(close) };
  // MultiPolygon: the rings go back into the polygons they came from
  let k = 0;
  return { type, coordinates: shape.map(p => p.map(() => close(ps[k++]))) };
}
const round = ([x, y]) => [Math.round(x * 1e7) / 1e7, Math.round(y * 1e7) / 1e7];

// Start editing: entity + id of a record that has a shape. mode: 'shape' (default), 'point' or 'footprint' (a place's outline)
export async function editShape(entity, id, { mode, title = '' } = {}) {
  const def = SHAPES[entity], map = M.getMap();
  if (!def || !map) return;
  if (session) session.cancel();
  mode ||= def.shape ? 'shape' : 'point';
  const cols = mode === 'point' ? def.point : [mode === 'footprint' ? def.footprint : def.shape];
  const { data } = await select(def.table, { select: ['id', ...cols].join(','), id: `eq.${id}`, limit: 1 });   // the full shape, not the one simplified for the view
  const row = data?.[0];
  if (!row) { toast('That record is not there any more.', { error: true }); return; }
  let geom = mode === 'point'
    ? (row[cols[0]] != null && row[cols[1]] != null ? { type: 'Point', coordinates: [Number(row[cols[1]]), Number(row[cols[0]])] } : null)
    : row[cols[0]]?.type === 'Feature' ? row[cols[0]].geometry : row[cols[0]];
  const type = geom?.type || (mode === 'point' ? 'Point' : 'Polygon');
  if (!['Point', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(type)) { toast(`A ${type} can't be edited here yet.`, { error: true }); return; }
  const shapeOf = type === 'MultiPolygon' ? geom.coordinates : null;
  let ps = geom ? structuredClone(paths(geom)) : [[]];
  const original = geom ? structuredClone(geom) : null;
  if (ps.flat().length > MAX_HANDLES) { toast(`This feature has ${ps.flat().length} vertices: edit it in ArcGIS Pro and upload it again.`, { error: true }); return; }
  const drawing = () => !ps[0].length || (type === 'Polygon' && ps.length === 1 && ps[0].length < 3) || (type === 'LineString' && ps[0].length < 2);
  const past = [], future = [];
  let sel = null;   // [path, index] of the chosen point
  const markers = [];

  // the shape drawn under the handles, in the accent colour
  const acc = token('--accent');
  const SRC = 'edit-shape';
  const fc = () => ({ type: 'FeatureCollection', features: ps[0].length ? [{ type: 'Feature', geometry: type === 'Point' ? { type: 'Point', coordinates: ps[0][0] }
    : (type === 'Polygon' || type === 'MultiPolygon') && ps.every(r => r.length >= 3) ? rebuild(type, ps, shapeOf) : { type: 'MultiLineString', coordinates: ps }, properties: {} }] : [] });
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: fc() });
    map.addLayer({ id: `${SRC}-fill`, type: 'fill', source: SRC, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': acc, 'fill-opacity': 0.18 } });
    map.addLayer({ id: `${SRC}-line`, type: 'line', source: SRC, paint: { 'line-color': acc, 'line-width': 2.5, 'line-dasharray': [2, 1] } });
  }
  const redraw = () => {
    map.getSource(SRC)?.setData(fc());
    markers.splice(0).forEach(m => m.remove());
    ps.forEach((path, pi) => path.forEach((c, i) => {
      const el = h('button.edit-vertex', { type: 'button', 'aria-label': `${type === 'Point' ? 'Point' : `Vertex ${i + 1} of ${path.length}`}${ps.length > 1 ? `, part ${pi + 1}` : ''}`, 'aria-pressed': String(!!sel && sel[0] === pi && sel[1] === i) });
      el.addEventListener('click', e => { e.stopPropagation(); sel = [pi, i]; redraw(); bar.querySelector('[data-act=delete]')?.focus(); });
      el.addEventListener('keydown', e => {   // arrow keys nudge the point (about a metre at street zoom)
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!d) return;
        e.preventDefault(); keep();
        const p = map.project(c); p.x += d[0] * 4; p.y += d[1] * 4;
        const ll = map.unproject(p); path[i] = round([ll.lng, ll.lat]); redraw(); markers.find(m => m._pi === pi && m._i === i)?.getElement().focus();
      });
      const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(c).addTo(map);
      m._pi = pi; m._i = i;
      m.on('dragstart', () => keep());
      m.on('drag', () => { const ll = m.getLngLat(); path[i] = round([ll.lng, ll.lat]); map.getSource(SRC)?.setData(fc()); });
      m.on('dragend', () => { sel = [pi, i]; redraw(); });
      markers.push(m);
      // a + halfway to the next point adds one there (rings wrap round; a line doesn't)
      const closed = type === 'Polygon' || type === 'MultiPolygon';
      if (type !== 'Point' && path.length > 1 && (closed || i < path.length - 1)) {
        const n = path[(i + 1) % path.length], mid = [(c[0] + n[0]) / 2, (c[1] + n[1]) / 2];
        const add = h('button.edit-mid', { type: 'button', 'aria-label': `Add a vertex after vertex ${i + 1}` });
        add.addEventListener('click', e => { e.stopPropagation(); keep(); path.splice(i + 1, 0, round(mid)); sel = [pi, i + 1]; redraw(); });
        markers.push(new maplibregl.Marker({ element: add }).setLngLat(mid).addTo(map));
      }
    }));
    syncBar();
  };
  const keep = () => { past.push(structuredClone(ps)); future.length = 0; };
  const undo = () => { if (!past.length) return; future.push(structuredClone(ps)); ps = past.pop(); sel = null; redraw(); };
  const redo = () => { if (!future.length) return; past.push(structuredClone(ps)); ps = future.pop(); sel = null; redraw(); };
  const del = () => {
    if (!sel) return;
    const [pi, i] = sel, path = ps[pi], min = type === 'Point' ? 1 : type.includes('Polygon') ? 3 : 2;
    if (path.length <= min) { status.textContent = `A ${type.includes('Polygon') ? 'polygon' : 'line'} needs at least ${min} vertices.`; return; }
    keep(); path.splice(i, 1); sel = null; redraw();
  };
  // a tap on the map adds a point while drawing, or moves a single point there
  const onMap = e => {
    if (type === 'Point') { keep(); ps = [[round([e.lngLat.lng, e.lngLat.lat])]]; redraw(); return; }
    if (!drawing() && !bar.classList.contains('is-adding')) return;
    keep(); ps[ps.length - 1].push(round([e.lngLat.lng, e.lngLat.lat])); redraw();
  };
  const here = () => {
    if (!navigator.geolocation) { status.textContent = 'This phone does not share its location.'; return; }
    status.textContent = 'Finding where you are…';
    navigator.geolocation.getCurrentPosition(p => { keep(); ps = [[round([p.coords.longitude, p.coords.latitude])]]; status.textContent = ''; redraw(); map.easeTo({ center: ps[0][0] }); },
      err => { status.textContent = `No location: ${err.message}`; }, { enableHighAccuracy: true, timeout: 15000 });
  };
  const done = () => {
    map.off('click', onMap); document.removeEventListener('keydown', onKey);
    markers.splice(0).forEach(m => m.remove());
    for (const l of [`${SRC}-line`, `${SRC}-fill`]) if (map.getLayer(l)) map.removeLayer(l);
    if (map.getSource(SRC)) map.removeSource(SRC);
    bar.remove(); session = null; M.setEditing(false); document.body.classList.remove('is-editing-shape');
  };
  const write = async g => {
    if (mode === 'point') { const [lng, lat] = g?.coordinates || [null, null];
      return update(def.table, id, { [def.point[0]]: lat, [def.point[1]]: lng, ...(entity === 'asset' ? { location_updated_at: new Date().toISOString(), location_source: 'manual' } : {}) }); }
    return update(def.table, id, { [cols[0]]: g });
  };
  const save = async () => {
    const min = type === 'Point' ? 1 : type.includes('Polygon') ? 3 : 2;
    if (ps.some(p => p.length < min)) { status.textContent = `Add at least ${min} ${min === 1 ? 'point' : 'vertices'} first.`; return; }
    const g = rebuild(type, ps, shapeOf);
    const btn = bar.querySelector('[data-act=save]'); btn.disabled = true; status.textContent = 'Saving…';
    try {
      await write(g);
      done(); M.refresh();
      afterSave(title, async () => { await write(original); M.refresh(); toast(`${title || 'The shape'} is back as it was`); });
    } catch (e) { btn.disabled = false; status.textContent = `Not saved: ${e.message}`; }
  };
  const cancel = () => { done(); toast('Edit cancelled: nothing changed'); };
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel && document.activeElement?.classList.contains('edit-vertex')) { e.preventDefault(); del(); }
  };

  const status = h('p.edit-status', { role: 'status', 'aria-live': 'polite' });
  const btn = (act, label, ic, onClick, kind = 'ghost', extra = {}) => h(`button.btn.sm.${kind}`, { type: 'button', dataset: { act }, onClick, ...extra }, ic ? icon(ic, 16) : null, label);
  const bar = h('div.edit-bar', { role: 'toolbar', 'aria-label': `Editing ${title || 'the shape'}` },
    h('p.edit-title', mode === 'point' ? `Moving ${title}` : mode === 'footprint' ? `Outline of ${title}` : `Editing vertices of ${title}`),
    h('div.edit-tools',
      btn('undo', 'Undo', 'undo', undo),
      btn('redo', 'Redo', 'redo', redo),
      type === 'Point' ? btn('here', 'Here', 'pin', here)
        : [btn('add', 'Add vertices', 'plus', () => { bar.classList.toggle('is-adding'); syncBar(); }, 'ghost', { 'aria-pressed': 'false' }),
          btn('delete', 'Delete vertex', null, del)],
      btn('cancel', 'Cancel', null, cancel),
      btn('save', 'Save', null, save, 'primary')),
    status);
  const syncBar = () => {
    bar.querySelector('[data-act=undo]').disabled = !past.length;
    bar.querySelector('[data-act=redo]').disabled = !future.length;
    const d = bar.querySelector('[data-act=delete]'); if (d) d.disabled = !sel;
    const a = bar.querySelector('[data-act=add]'); if (a) a.setAttribute('aria-pressed', String(bar.classList.contains('is-adding') || drawing()));
    if (!status.textContent || /^(Tap|Drag)/.test(status.textContent)) status.textContent = type === 'Point' ? 'Drag the point, tap the map where it goes, or use Here.'
      : drawing() ? 'Tap the map to put each vertex.' : bar.classList.contains('is-adding') ? 'Tap the map to add vertices at the end.' : 'Drag a vertex to move it; + adds one; tap a vertex, then Delete vertex.';
  };
  document.body.append(bar);
  document.body.classList.add('is-editing-shape');   // on a phone the bottom sheets fold away while editing (they come back after)
  M.setEditing(true);
  map.on('click', onMap);
  document.addEventListener('keydown', onKey);
  session = { cancel };
  redraw();
  if (ps[0].length) {
    const all = ps.flat(), lo = [Math.min(...all.map(c => c[0])), Math.min(...all.map(c => c[1]))], hi = [Math.max(...all.map(c => c[0])), Math.max(...all.map(c => c[1]))];
    if (all.length === 1) map.easeTo({ center: all[0], zoom: Math.max(map.getZoom(), 17) });
    else {   // fit it in the open part of the map: right of the side panel and the button panel, above the edit bar
      const cover = [...document.querySelectorAll('.page-panel, #sideRail, .map-tools')].filter(el => el.offsetParent && !el.hidden).map(el => el.getBoundingClientRect()).filter(r => r.width && r.height);
      const sheets = cover.filter(r => r.width > innerWidth * 0.6), sides = cover.filter(r => r.width <= innerWidth * 0.6);   // a phone's bottom sheet spans the width
      const left = Math.max(0, ...sides.filter(r => r.left < innerWidth / 2).map(r => r.right));
      const right = Math.max(0, ...sides.filter(r => r.left >= innerWidth / 2).map(r => innerWidth - r.left));
      const bottom = Math.max(bar.offsetHeight + 40, ...sheets.map(r => innerHeight - r.top));
      const pad = { top: 70, left: left + 30, right: right + 30, bottom: bottom + 20 };
      if (pad.left + pad.right < innerWidth - 80 && pad.top + pad.bottom < innerHeight - 80) map.fitBounds([lo, hi], { padding: pad, maxZoom: 19, duration: 0 });
      else map.fitBounds([lo, hi], { padding: 40, maxZoom: 19, duration: 0 });
    }
  }
  bar.querySelector('[data-act=save]').focus({ preventScroll: true });
}

// After a save: a few seconds to take it back (the History tab keeps it for good)
function afterSave(title, undoIt) {
  document.querySelector('.edit-undo')?.remove();
  const box = h('div.edit-undo', { role: 'status' }, h('span', `${title || 'Shape'} saved`),
    h('button.btn.sm.ghost', { type: 'button', onClick: async () => { box.remove(); try { await undoIt(); } catch (e) { toast(`Not undone: ${e.message}`, { error: true }); } } }, 'Undo'));
  document.body.append(box);
  setTimeout(() => box.remove(), 10000);
}
