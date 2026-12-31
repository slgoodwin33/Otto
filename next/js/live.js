// Live weather layers you can tap, and a detailed radar that keeps itself up to date (Samuel, Dec 31: TD-00202, TD-00203).
// Radar, warnings, clouds and snow depth draw as pictures from NWS / NASA. A tap asks the service what is at that spot
// (identify), so the pop-up shows real values beside any features under the tap. The radar picks its source by zoom:
// zoomed out, the national mosaic (MRMS, about 1 km, a new one every 5–8 minutes); zoomed in near a New England radar,
// that radar's super-resolution base reflectivity (NEXRAD Level 3 SR_BREF, about 150 m, every 4–10 minutes). While the
// layer is on and OTTO is in front it asks for the newest scan time and swaps the picture once the new one has loaded.
//
// Checked against the real services on Dec 31 (see the hand-off for what was asked):
//   mosaic  mapservices.weather.noaa.gov …/radar/radar_base_reflectivity_time/ImageServer: RGBA picture (no dBZ values),
//           time-enabled (idp_validtime); identify / getSamples need a time, without one they answer the OLDEST scan.
//   detail  opengeo.ncep.noaa.gov/geoserver/<site>/<site>_sr_bref/ows: WMS 1.1.1, EPSG:3857, time dimension (latest is the
//           default), GetFeatureInfo as JSON gives RED/GREEN/BLUE/ALPHA_BAND. Both use the same colour bar (the GeoServer
//           legend: −30 … 75 dBZ), so a colour gives back the reflectivity (DBZ_COLORS below).
//   warnings …/WWA/watch_warn_adv/MapServer/1 (WatchesWarnings) can be queried at a point; `url` is its api.weather.gov alert.
//   snow    …/snow/NOHRSC_Snow_Analysis/MapServer identify: layer 3 'Service Pixel Value' in metres; layer 2 has the valid time.
import { arcgisJSON } from './remote.js';
export { liveKindOf } from './remote.js';
import { dateTime } from './util.js';
import { TIME_ZONE } from './config.js';
import { emit, map, onLayersChange, styleReady } from './map/core.js';
import { catalog, enabled, getLayer, srcId } from './map/layers.js';
import { SOURCES } from './sources.js';

// ───────────── reflectivity from a colour ─────────────
// The NWS colour bar sampled once a dBZ from the GeoServer legend (kbox_sr_bref GetLegendGraphic, 500 px for −30 … 75 dBZ).
export const DBZ_COLORS = [[-30,141,129,127],[-29,143,133,118],[-28,145,136,109],[-27,146,138,102],[-26,148,142,93],[-25,150,145,84],[-24,155,151,92],[-23,160,157,100],[-22,165,163,109],[-21,171,170,119],[-20,176,176,128],[-19,181,181,136],[-18,188,188,146],[-17,194,195,156],[-16,201,202,166],[-15,206,208,174],[-14,208,210,180],[-13,201,204,180],[-12,194,198,180],[-11,189,193,180],[-10,182,188,180],[-9,175,182,180],[-8,170,176,181],[-7,164,171,181],[-6,160,166,181],[-5,155,161,181],[-4,149,156,181],[-3,139,149,179],[-2,132,143,177],[-1,122,135,174],[0,112,128,172],[1,102,120,169],[2,96,116,167],[3,90,111,166],[4,83,106,164],[5,77,102,162],[6,72,98,161],[7,69,99,162],[8,74,115,172],[9,80,130,181],[10,84,143,189],[11,89,159,199],[12,94,174,206],[13,92,182,197],[14,89,190,188],[15,87,197,181],[16,85,205,172],[17,82,213,163],[18,70,214,137],[19,59,214,114],[20,45,214,85],[21,32,214,57],[22,18,214,29],[23,14,206,20],[24,13,191,19],[25,13,175,18],[26,12,160,17],[27,12,147,16],[28,11,134,15],[29,11,125,14],[30,10,117,12],[31,10,110,11],[32,10,102,10],[33,14,97,9],[34,63,123,7],[35,112,150,5],[36,152,171,4],[37,201,197,2],[38,250,223,0],[39,252,218,9],[40,248,210,16],[41,244,201,25],[42,240,192,34],[43,235,182,43],[44,236,179,41],[45,241,179,33],[46,245,178,23],[47,249,178,14],[48,252,178,7],[49,249,1,1],[50,231,4,5],[51,212,7,8],[52,197,10,11],[53,179,13,14],[54,162,16,17],[55,166,13,14],[56,168,9,10],[57,171,7,7],[58,174,4,4],[59,177,0,0],[60,250,230,255],[61,246,208,254],[62,240,180,253],[63,235,152,253],[64,229,124,252],[65,230,116,252],[66,236,117,253],[67,241,117,254],[68,247,117,254],[69,251,117,255],[70,167,0,250],[71,151,0,241],[72,134,0,233],[73,121,0,226],[74,104,0,218],[75,91,0,211]];   // design-lint: allow (the service's colour bar, data not styling)
// [r, g, b, a] → dBZ, or null where nothing was seen (transparent)
export function dbzFromColor([r, g, b, a = 255]) {
  if (!a || (r === 0 && g === 0 && b === 0)) return null;
  let best = null, bd = Infinity;
  for (const [d, R, G, B] of DBZ_COLORS) { const e = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; if (e < bd) { bd = e; best = d; } }
  return best;
}
// Plain words for a reflectivity
export function radarWords(dbz) {
  if (dbz == null) return { title: 'Nothing on radar here', strength: 'None' };
  if (dbz < 15) return { title: 'Very light or nothing reaching the ground', strength: 'Very light' };
  if (dbz < 30) return { title: 'Light rain or snow', strength: 'Light' };
  if (dbz < 40) return { title: 'Moderate rain, or heavy snow', strength: 'Moderate' };
  if (dbz < 50) return { title: 'Heavy rain', strength: 'Heavy' };
  if (dbz < 60) return { title: 'Very heavy rain, maybe hail', strength: 'Very heavy' };
  return { title: 'Extreme: hail likely', strength: 'Extreme' };
}

// ───────────── the radar's sources ─────────────
// New England radars on the NWS GeoServer (each one's data box is its spot ± 5°); the nearest within RADAR_RANGE_KM is used.
export const RADAR_SITES = [
  { id: 'kbox', name: 'Boston', lng: -71.137, lat: 41.956 }, { id: 'kgyx', name: 'Portland, Maine', lng: -70.256, lat: 43.891 },
  { id: 'kenx', name: 'Albany', lng: -74.064, lat: 42.587 }, { id: 'kokx', name: 'New York', lng: -72.864, lat: 40.865 },
  { id: 'kcxx', name: 'Burlington', lng: -73.166, lat: 44.511 }];
export const RADAR_RANGE_KM = 230;          // super-resolution data is good out to about here
export const DETAIL_ZOOM = 7;               // from this zoom, a single radar's detail
export const REFRESH_S = 120;               // how often to ask for a newer scan while the layer is on
export const DETAIL_HOST = 'https://opengeo.ncep.noaa.gov/geoserver';
const km = (a, b) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r; return 6371 * Math.hypot(x, y); };
const merc = ([lng, lat]) => [lng * 20037508.34 / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 20037508.34 / Math.PI];

const cfg = rs => ({ detailZoom: Number(rs.definition?.detail_zoom ?? DETAIL_ZOOM), refresh: Math.max(1, Number(rs.definition?.refresh_s ?? REFRESH_S)),
  host: String(rs.definition?.detail_url || DETAIL_HOST).replace(/\/+$/, ''), sites: rs.definition?.sites || RADAR_SITES, detail: rs.definition?.detail !== false });
// which picture the view wants: { mode: 'mosaic' } or { mode: 'detail', site }
export function wantedMode(rs, view = map) {
  const c = cfg(rs);
  if (!view || !c.detail || view.getZoom() < c.detailZoom) return { mode: 'mosaic' };
  const ctr = view.getCenter(), near = c.sites.map(s => ({ s, d: km(s, ctr) })).sort((a, b) => a.d - b.d)[0];
  return near && near.d <= RADAR_RANGE_KM ? { mode: 'detail', site: near.s } : { mode: 'mosaic' };
}
const wmsBase = (rs, site) => `${cfg(rs).host}/${site.id}/${site.id}_sr_bref/ows`;
// the tile address of a frame (mode + scan time)
export function frameTiles(rs, f) {
  if (f.mode === 'detail') {
    const q = new URLSearchParams({ service: 'WMS', request: 'GetMap', version: '1.1.1', layers: `${f.site.id}_sr_bref`, styles: '', format: 'image/png',
      transparent: 'true', srs: 'EPSG:3857', width: '256', height: '256' });
    if (f.time) q.set('time', new Date(f.time).toISOString());
    return [`${wmsBase(rs, f.site)}?${q}&bbox={bbox-epsg-3857}`];
  }
  return [`${rs.url}/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image${f.time ? `&time=${f.time}` : ''}`];
}
// the newest scan time (ms) of a mode
export async function latestTime(rs, f, signal) {
  if (f.mode === 'detail') {
    const res = await fetch(`${wmsBase(rs, f.site)}?service=WMS&request=GetCapabilities&version=1.3.0`, { signal });
    if (!res.ok) throw new Error(`The radar answered ${res.status}`);
    const m = (await res.text()).match(/<Dimension[^>]*name="time"[^>]*default="([^"]+)"/);
    return m ? Date.parse(m[1]) : null;
  }
  const j = await arcgisJSON(`${rs.url}/query`, { where: "idp_subset='CONUS'", outFields: 'idp_validtime', orderByFields: 'idp_validtime DESC',
    resultRecordCount: '1', returnGeometry: 'false' }, { signal });
  return j.features?.[0]?.attributes?.idp_validtime ?? null;
}

// ───────────── drawing the radar: two slots, the new scan loads hidden and replaces the old one when it is ready ─────────────
const state = new Map();   // layer key → { frame, slot, before, opacity, pending, ctl }
export const radarFrame = key => state.get(key)?.frame || null;
const same = (a, b) => a && b && a.mode === b.mode && a.site?.id === b.site?.id;

export function addRadar(l, rs, before, opacity) {
  const st = state.get(l.key) || { slot: 'a' };
  state.set(l.key, Object.assign(st, { before, opacity }));
  if (st.frame) return draw(l.key, rs, st.frame, true);   // after a basemap change or a style edit: draw again at once
  check(l.key);
}
function draw(key, rs, f, now = false) {
  const st = state.get(key), id = srcId(key);
  if (!st || !map || !styleReady) return;
  const slot = now ? st.slot : st.slot === 'a' ? 'b' : 'a', old = now ? null : st.slot;
  const sid = `${id}-${slot}`, lid = `${id}-raster-${slot}`;
  if (map.getLayer(lid)) map.removeLayer(lid);
  if (map.getSource(sid)) map.removeSource(sid);
  const site = f.mode === 'detail' ? f.site : null;
  map.addSource(sid, { type: 'raster', tiles: frameTiles(rs, f), tileSize: 256, ...(rs.attribution ? { attribution: rs.attribution } : {}),
    ...(site ? { bounds: [site.lng - 5, site.lat - 5, site.lng + 5, site.lat + 5] } : {}) });
  const vis = enabled.has(key) ? 'visible' : 'none', target = st.opacity;
  const before = old && map.getLayer(`${id}-raster-${old}`) ? `${id}-raster-${old}` : (st.before && map.getLayer(st.before) ? st.before : undefined);
  map.addLayer({ id: lid, type: 'raster', source: sid, layout: { visibility: vis },
    paint: { 'raster-opacity': now ? target : 0, 'raster-opacity-transition': { duration: 0, delay: 0 }, 'raster-fade-duration': now ? 300 : 0 } }, before);
  if (now) { st.frame = f; st.slot = slot; emit(); return; }
  const token = {}; st.pending = token; st.pendingFrame = f;
  const swap = () => {
    map?.off('sourcedata', onData); clearTimeout(timer);
    if (st.pending !== token || !map.getLayer(lid)) return;
    map.setPaintProperty(lid, 'raster-opacity', target);
    map.setPaintProperty(lid, 'raster-fade-duration', 300);   // tiles met while panning fade in as usual
    const oid = `${id}-raster-${old}`;
    if (map.getLayer(oid)) map.removeLayer(oid);
    if (map.getSource(`${id}-${old}`)) map.removeSource(`${id}-${old}`);
    st.slot = slot; st.frame = f; st.pending = null; st.pendingFrame = null; emit();
  };
  const onData = e => { if (e.sourceId !== sid) return; if (!map.getSource(sid)) return swap(); if (map.isSourceLoaded(sid)) swap(); };
  map.on('sourcedata', onData);
  const timer = setTimeout(swap, 15000);   // a tile that never answers doesn't keep the old scan forever
}

// Ask for the newest scan of the mode the view wants; draw it when it is newer or the mode changed.
export async function check(key) {
  const st = state.get(key), l = getLayer(key), rs = l && SOURCES[l.source];
  if (!st || !rs || !enabled.has(key) || document.hidden) return;
  const want = wantedMode(rs);
  st.ctl?.abort(); const ctl = new AbortController(); st.ctl = ctl;
  let time = null;
  try { time = await latestTime(rs, want, ctl.signal); } catch (e) { if (e.name === 'AbortError') return; console.warn('radar time', e.message); }
  if (ctl.signal.aborted || !enabled.has(key) || state.get(key) !== st) return;
  const f = { ...want, time };
  if (!st.frame && !map.getLayer(`${srcId(key)}-raster-${st.slot}`)) return draw(key, rs, f, true);   // the first picture: at once
  const cur = st.pendingFrame || st.frame;   // a scan already loading counts
  if (same(cur, f) && (f.time == null || f.time <= (cur.time ?? 0))) return;
  draw(key, rs, f);
}
export function forgetRadar(key) { const st = state.get(key); st?.ctl?.abort(); if (st) { st.pending = null; st.pendingFrame = null; } if (!getLayer(key)) state.delete(key); }

// One loop for every radar layer that is on, only while OTTO is in front
let timer = null, lastOn = '';
const radarKeys = () => catalog.filter(l => enabled.has(l.key) && SOURCES[l.source]?.liveKind === 'radar').map(l => l.key);
function loop() {
  clearTimeout(timer); timer = null;
  const keys = radarKeys();
  if (!keys.length || document.hidden) return;
  keys.forEach(check);
  const every = Math.min(...keys.map(k => cfg(SOURCES[getLayer(k).source]).refresh));
  timer = setTimeout(loop, every * 1000);
}
let started = false;
export function initLive() {
  if (started || !map) return;
  started = true;
  onLayersChange(() => { const now = radarKeys().join(','); if (now !== lastOn) { const was = new Set(lastOn.split(',')); lastOn = now; for (const k of was) if (k && !now.split(',').includes(k)) state.get(k)?.ctl?.abort(); loop(); } });
  map.on('moveend', () => { for (const k of radarKeys()) { const st = state.get(k), rs = SOURCES[getLayer(k).source]; if (st && !same(st.pendingFrame || st.frame, wantedMode(rs))) check(k); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); timer = null; } else loop(); });
}

// The small line under the layer's name and in the legend: which radar and the scan time
export function liveNote(key) {
  const f = radarFrame(key);
  if (!f) return '';
  const when = f.time ? `scan ${new Date(f.time).toLocaleTimeString('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' })}` : '';
  return [f.mode === 'detail' ? `${f.site.name} radar (${f.site.id.toUpperCase()})` : 'National mosaic', when].filter(Boolean).join(' · ');
}

// ───────────── a tap: what each live layer that is on has at that spot ─────────────
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const when = ms => (ms ? `${dateTime(ms)}, ${ago(ms)}` : 'Not known');

export async function identifyRadar(key, rs, lngLat) {
  let f = radarFrame(key);
  if (!f) { const want = wantedMode(rs); f = { ...want, time: await latestTime(rs, want).catch(() => null) }; }
  const [x, y] = merc([lngLat.lng, lngLat.lat]);
  let rgba = null, time = f.time, res = '';
  if (f.mode === 'detail') {
    const q = new URLSearchParams({ service: 'WMS', request: 'GetFeatureInfo', version: '1.1.1', layers: `${f.site.id}_sr_bref`, query_layers: `${f.site.id}_sr_bref`,
      styles: '', srs: 'EPSG:3857', bbox: [x - 75, y - 75, x + 75, y + 75].join(','), width: '3', height: '3', x: '1', y: '1', info_format: 'application/json', feature_count: '1' });
    if (time) q.set('time', new Date(time).toISOString());
    const r = await fetch(`${wmsBase(rs, f.site)}?${q}`);
    if (!r.ok) throw new Error(`The radar answered ${r.status}`);
    const p = (await r.json()).features?.[0]?.properties;
    if (p) rgba = [p.RED_BAND, p.GREEN_BAND, p.BLUE_BAND, p.ALPHA_BAND];
    res = `${f.site.name} (${f.site.id.toUpperCase()}), about 150 m detail`;
  } else {
    const j = await arcgisJSON(`${rs.url}/getSamples`, { geometry: JSON.stringify({ x, y, spatialReference: { wkid: 3857 } }), geometryType: 'esriGeometryPoint',
      returnFirstValueOnly: 'true', outFields: 'idp_validtime', ...(time ? { time: String(time) } : {}) });
    const s = j.samples?.[0];
    if (s?.value && s.value !== 'NoData') rgba = String(s.value).split(/[ ,]+/).map(Number);
    time = s?.attributes?.idp_validtime ?? time;
    res = 'National mosaic, about 1 km detail';
  }
  const dbz = rgba ? dbzFromColor(rgba) : null, w = radarWords(dbz);
  return { title: w.title, rows: [['Reflectivity', dbz == null ? 'No echo' : `${dbz} dBZ`], ['Strength', w.strength], ['Scan', when(time)], ['Radar', res]] };
}

const nwsTime = v => (v && String(v).trim() ? dateTime(String(v).trim()) : '');
export async function identifyWarnings(rs, lngLat) {
  const layer = rs.definition?.query_layer ?? 1;
  const j = await arcgisJSON(`${rs.url}/${layer}/query`, { geometry: `${lngLat.lng},${lngLat.lat}`, geometryType: 'esriGeometryPoint', inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects', where: '1=1', outFields: 'prod_type,onset,ends,expiration,issuance,wfo,url,cap_id', returnGeometry: 'false' });
  const seen = new Set();
  const list = (j.features || []).map(f => f.attributes || {}).filter(a => { const k = a.cap_id || a.url || JSON.stringify(a); if (seen.has(k)) return false; seen.add(k); return true; });
  if (!list.length) return { title: 'No warnings here', rows: [['Now', 'No watch, warning or advisory covers this spot']] };
  return { pages: await Promise.all(list.map(async a => {
    let alert = null;
    if (/^https:\/\/api\.weather\.gov\/alerts\//.test(a.url || '')) {
      try { const r = await fetch(a.url, { headers: { Accept: 'application/geo+json' } }); if (r.ok) alert = (await r.json()).properties || null; } catch { /* the text is extra */ }
    }
    const rows = [['Warning', a.prod_type || 'Not named'], ['Area', alert?.areaDesc || ''], ['Starts', nwsTime(a.onset) || nwsTime(a.issuance)],
      ['Ends', nwsTime(a.ends) || nwsTime(a.expiration)], ['Issued', nwsTime(a.issuance)], ['Office', a.wfo ? `NWS ${a.wfo.replace(/^K/, '')}` : '']].filter(([, v]) => v);
    const text = [alert?.headline, alert?.description, alert?.instruction].filter(Boolean).join('\n\n');
    return { title: a.prod_type || 'Weather warning', rows, text: text || null, textNote: alert ? null : 'The NWS text could not be read.' };
  })) };
}

export async function identifySnow(rs, lngLat) {
  const lyr = Number(String(rs.definition?.layers ?? 3).split(',')[0]);
  const b = map.getBounds(), c = map.getCanvas();
  const [j, t] = await Promise.all([
    arcgisJSON(`${rs.url}/identify`, { geometry: `${lngLat.lng},${lngLat.lat}`, geometryType: 'esriGeometryPoint', sr: '4326', layers: `all:${lyr}`, tolerance: '1',
      mapExtent: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(','), imageDisplay: `${c.clientWidth},${c.clientHeight},96`, returnGeometry: 'false' }),
    arcgisJSON(`${rs.url}/${lyr - 1}/query`, { where: '1=1', outFields: 'idp_validtime', returnGeometry: 'false' }).catch(() => null)]);
  const v = j.results?.[0]?.attributes?.['Service Pixel Value'];
  const m = v == null || v === 'NoData' || v === '' ? null : Number(v);
  const valid = t?.features?.[0]?.attributes?.idp_validtime;
  const rows = [['Snow depth', m == null || isNaN(m) ? 'No value here' : m <= 0 ? 'None' : `${(m * 39.3701).toFixed(m * 39.3701 < 10 ? 1 : 0)} in (${Math.round(m * 100)} cm)`],
    ['As of', valid ? dateTime(valid) : 'Not known'], ['From', 'NOHRSC snow analysis, updated 4 times a day']];
  return { title: m == null || isNaN(m) ? 'No snow value here' : m <= 0 ? 'No snow on the ground' : `${(m * 39.3701).toFixed(m * 39.3701 < 10 ? 1 : 0)} in of snow`, rows };
}

// The pop-up pages for the live layers that are on at a tap. Each has load() → { title, rows, text } or { pages: [...] }.
// `alone`: whether nothing else is under the tap (a picture layer only says it has no values when it is all there is).
export function liveHits(lngLat, { alone = false } = {}) {
  if (!map) return [];
  const z = map.getZoom(), out = [];
  for (const l of catalog) {
    const rs = SOURCES[l.source], kind = rs?.liveKind;
    if (!kind || !enabled.has(l.key)) continue;
    if ((rs.minZoom != null && z < Number(rs.minZoom)) || (rs.maxZoom != null && z > Number(rs.maxZoom))) continue;
    if (kind === 'picture' && !alone) continue;
    const load = kind === 'radar' ? () => identifyRadar(l.key, rs, lngLat) : kind === 'warnings' ? () => identifyWarnings(rs, lngLat)
      : kind === 'snow' ? () => identifySnow(rs, lngLat)
      : async () => ({ title: 'No values here', rows: [['Values', 'None to show: this layer is a picture from the service, with no values at a spot']] });
    out.push({ entity: 'remote', live: kind, id: `${l.key}@${lngLat.lng.toFixed(5)},${lngLat.lat.toFixed(5)}`, layerKey: l.key, layerTitle: l.title,
      props: { title: l.title }, geometry: { type: 'Point', coordinates: [lngLat.lng, lngLat.lat] }, load });
  }
  return out;
}
