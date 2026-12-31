// Reading a layer's rows: pages, the phone cache, by view, outside services.
import { select, selectAll, PAGE_ROWS, rpc } from '../api.js';
import { cacheGet, cachePut } from '../cache.js';
import { SOURCES, buildQuery, toFeatures, matchRow, BY_VIEW_ZOOM } from '../sources.js';
import { toast } from '../util.js';
import { arcgisQueryBox } from '../remote.js';
import { emit, map, styleReady, viewFilter } from './core.js';
import { addMapLayer, data, getLayer, srcId } from './layers.js';

export const inflight = new Map();
export async function loadLayer(key) {
  const l = getLayer(key);
  const src = l && SOURCES[l.source];
  if (!src) return;
  inflight.get(key)?.abort();
  const ctl = new AbortController(); inflight.set(key, ctl);
  try {
    // work layers list every matching record (the table), and draw the ones with a location; layers are map-only
    if (src.raster) { const fc = { type: 'FeatureCollection', features: [], rows: [] }; data.set(key, fc); emit(); return; }
    if (src.remote) return await loadRemote(key, l, src, ctl);
    if (src.byView) return await loadByView(key, l, src, ctl);
    if (src.parcels) findParcels(key);   // new visits' parcels, looked up in the background; the layer reloads when some are found
    const extra = src.live ? viewFilter() : {};   // live layers (planes): only what's in view
    const q = buildQuery(src, l.where, { spatialOnly: src.spatial && l.kind !== 'work_layer' && src.key !== 'assets', extra });
    const rows = await readRows(key, src, l, q, ctl.signal);
    const fc = src.spatial ? toFeatures(src, rows) : { type: 'FeatureCollection', features: [] };
    fc.rows = rows || [];
    data.set(key, fc);
    if (map && styleReady && src.spatial) { if (!map.getSource(srcId(key))) addMapLayer(l); map.getSource(srcId(key))?.setData(fc); }
    emit();
  } catch (err) {
    if (err.name !== 'AbortError') { console.warn('layer', key, err); data.set(key, { type: 'FeatureCollection', features: [], rows: [], error: err.message }); emit(); }
  }
}

// A layer's rows. Up to 1,000 in one request (the API's limit); more are read in pages. An imported GIS layer with no filter is
// kept on the phone (js/cache.js) and downloaded again only when its row count or highest id change.
export async function readRows(key, src, l, q, signal) {
  const big = Number(q.limit) > PAGE_ROWS;
  if (!big) return (await select(src.table, q, { signal })).data;
  if (!/(^|,)id\./.test(q.order || '')) q.order = q.order ? `${q.order},id.asc` : 'id.asc';   // pages need a fixed order
  const progress = (n, total) => { if (total > PAGE_ROWS * 2) { loading.set(key, { n, total }); emit(); } };
  const cacheable = src.gis && !(l.where || []).length;
  let sig = null;
  if (cacheable) {
    const head = await select(src.table, { select: 'id', ...(src.fixed || {}), order: 'id.desc', limit: 1 }, { count: true, signal });
    sig = `${head.total ?? 0}:${head.data?.[0]?.id ?? 0}:${q.select}`;
    const hit = await cacheGet(`layer:${src.key}`);
    if (hit?.sig === sig) return hit.rows;
  }
  // draw what has arrived while the rest downloads (a first load of a big layer is many pages)
  let last = 0;
  const partial = rows => {
    if (Date.now() - last < 700 || !src.spatial) return;
    last = Date.now();
    const fc = toFeatures(src, rows); fc.rows = rows; fc.partial = true;
    data.set(key, fc);
    if (map && styleReady) { if (!map.getSource(srcId(key))) addMapLayer(l); map.getSource(srcId(key))?.setData(fc); }
  };
  try {
    const { data } = await selectAll(src.table, q, { signal, onProgress: progress, onRows: partial, parallel: 6 });
    if (cacheable) cachePut(`layer:${src.key}`, { sig, rows: data, at: Date.now() });
    return data;
  } finally { if (loading.delete(key)) emit(); }
}
// big layers still downloading: key → { n, total } (the Layers panel shows it)
export const loading = new Map();

// Parcels I visit: look up the parcels of visits that have none (js/parcels.js), then draw again
export function findParcels(key) {
  import('./parcels.js').then(P => P.syncParcels()).then(r => {
    if (r.skipped) return;
    if (r.found) { toast(`${r.found} new parcel${r.found === 1 ? '' : 's'} you visited`); loadLayer(key); }
    else if (r.errors.length && !r.looked) toast(`Parcels: couldn't reach the parcel service (${r.errors[0]})`, { error: true });
  }).catch(e => console.warn('parcels', e));
}

// A big imported layer (B5, Dec 28: the combined parcels): the features in view, simplified for the zoom, at most 8,000
// (gis_features_in_view). Its conditions are checked here. Below its zoom it asks for nothing and says to zoom in.
export async function loadByView(key, l, src, ctl) {
  let fc = { type: 'FeatureCollection', features: [], rows: [] };
  const b = map?.getBounds(), z = map?.getZoom() ?? 0, minZ = Number(src.minZoom ?? BY_VIEW_ZOOM);
  if (!b || z < minZ) fc.zoomIn = minZ;
  else {
    const box = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => Math.round(v * 1e5) / 1e5);
    const got = await rpc('gis_features_in_view', { p_layer: src.key, p_west: box[0], p_south: box[1], p_east: box[2], p_north: box[3], p_zoom: Math.floor(z) }, { signal: ctl.signal }) || [];
    const rows = got.map(r => { const o = { id: r.id, geojson: r.geojson }; for (const f of src.fields) o[f.key] = r.properties?.[f.prop] ?? null; return o; })
      .filter(r => matchRow(src, l.where, r));
    fc = toFeatures(src, rows); fc.rows = rows; fc.more = got.length >= 8000; fc.byView = true;
  }
  if (ctl.signal.aborted) return;
  data.set(key, fc);
  if (map && styleReady) { if (!map.getSource(srcId(key))) addMapLayer(l); map.getSource(srcId(key))?.setData(fc); }
  emit();
}

// An outside ArcGIS feature layer: what's in view, from its zoom (few enough features); asked again when the map moves.
export async function loadRemote(key, l, src, ctl) {
  const fc = { type: 'FeatureCollection', features: [], rows: [] };
  const b = map?.getBounds();
  if (!b || map.getZoom() < Number(src.minZoom ?? 14)) { fc.zoomIn = Number(src.minZoom ?? 14); }
  else {
    const got = await arcgisQueryBox(src.url, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => Math.round(v * 1e5) / 1e5), { signal: ctl.signal });
    got.features.forEach((f, i) => {
      const p = f.properties || {};
      const id = p.OBJECTID ?? p.objectid ?? p.FID ?? f.id ?? i + 1;
      const title = String(p[src.titleField] ?? Object.values(p).find(v => typeof v === 'string' && v.trim()) ?? `#${id}`);
      fc.features.push({ type: 'Feature', id, geometry: f.geometry, properties: { ...Object.fromEntries(Object.entries(p).filter(([, v]) => v == null || typeof v !== 'object')), id, title } });
    });
    fc.rows = fc.features.map(f => f.properties);
    fc.more = got.more;
  }
  if (ctl.signal.aborted) return;
  data.set(key, fc);
  if (map && styleReady) { if (!map.getSource(srcId(key))) addMapLayer(l); map.getSource(srcId(key))?.setData(fc); }
  emit();
}
