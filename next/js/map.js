// The map at the center of Otto. One MapLibre map lives for the whole session.
// Layers are saved in public.map_sets (Layers panel: kind 'layer'; Work panel: kind 'work_layer'): each is a
// source from sources.js + conditions + a style. Rows are read with the user's session and turned into
// GeoJSON here in the browser (Personal Database stores plain lat/lng columns).
import { BASEMAPS, DEFAULT_VIEW } from './config.js';
import { select, selectAll, PAGE_ROWS, rpc, insert, update, remove } from './api.js';
import { cacheGet, cachePut } from './cache.js';
import { SOURCES, buildQuery, toFeatures, applyLayerSources, matchRow, BY_VIEW_ZOOM, BIG_LAYER } from './sources.js';
import { debounce, toast } from './util.js';
import { arcgisQueryBox } from './remote.js';
import { loadLibraries, groupOfClass, valuesOf } from './libraries.js';
import { token, tokens } from './tokens.js';
import { effectiveTheme, onThemeChange } from './theme.js';

const LS_ON = 'otto.next.layersOn';
const LS_BASEMAP = 'otto.next.basemap';
const LS_VIEW = 'otto.next.view';

// The 8 map layer colours and the selection colour from css/tokens.css (--layer-1…8, --map-select = his accent since Dec 27): readable on light and dark basemaps.
export const PALETTE = tokens(...[1, 2, 3, 4, 5, 6, 7, 8].map(i => `--layer-${i}`));
export const PALETTE_NAMES = ['Blue', 'Red', 'Teal', 'Orange', 'Purple', 'Magenta', 'Ochre', 'Olive'];
export const SYMBOLS = ['circle', 'square', 'triangle', 'diamond', 'star', 'cross', 'plane'];
export const SELECT_COLOR = token('--map-select');   // selection is his accent colour (read again when drawn: the accent can change)

let map = null;
let catalog = [];                 // layers (map_sets rows of kind layer / work_layer, read into objects)
let enabled = new Set();
let knownKeys = null;             // keys seen before, so a new layer starts on
const data = new Map();           // layer key → FeatureCollection (+ .rows)
// No basemap chosen yet → follow the app theme (light app, light basemap)
const chosenBasemap = () => { try { return localStorage.getItem(LS_BASEMAP); } catch { return null; } };
let basemap = chosenBasemap() || (effectiveTheme() === 'light' ? 'light' : 'dark');
onThemeChange(t => { if (!chosenBasemap() && map) setBasemap(t === 'light' ? 'light' : 'dark', false); });
let featureHandler = () => {};
let styleReady = false;
const changeListeners = new Set();
const viewListeners = new Set();

export function onFeatureClick(fn) { featureHandler = fn; }
export function onLayersChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
export function onViewChange(fn) { viewListeners.add(fn); return () => viewListeners.delete(fn); }
const emit = () => (map && styleReady && drawStacks(), changeListeners).forEach(fn => { try { fn(); } catch (e) { console.warn(e); } });

export function getMap() { return map; }
// Run fn now if the style is ready, and again after every basemap change (the car layer uses this)
const styleHooks = [];
export function onStyle(fn) { styleHooks.push(fn); if (styleReady) fn(); }
export function getCatalog(kind) { return kind ? catalog.filter(l => l.kind === kind) : catalog; }
export function getLayer(key) { return catalog.find(l => l.key === key); }
export function isEnabled(key) { return enabled.has(key); }
export function layerData(key) { return data.get(key); }
export function featuresOf(key) { return data.get(key)?.features; }
export function getBasemap() { return basemap; }

export async function initMap(container) {
  if (map) return map;
  document.documentElement.dataset.basemap = ['light', 'streets'].includes(basemap) ? 'light' : 'dark';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(LS_VIEW)); } catch { return null; } })();
  map = new maplibregl.Map({
    container, style: BASEMAPS[basemap] || BASEMAPS.dark,
    center: saved?.center || DEFAULT_VIEW.center, zoom: saved?.zoom ?? DEFAULT_VIEW.zoom,
    attributionControl: { compact: true }, maxPitch: 80
  });
  // Like Apple Maps (Samuel, Dec 26): every base map starts flat; two fingers tilt into 3D and rotate at any time
  // (right-drag or Ctrl-drag on a computer). Tilting past a few degrees turns on 3D (terrain, sky, buildings); flat turns it off.
  map.on('pitchend', () => {
    const p = map.getPitch();
    if (p > 8 && !threeD) setThreeD(true); else if (p < 2 && threeD) setThreeD(false);
  });
  map.on('rotate', () => bearingListeners.forEach(fn => fn(map.getBearing())));
  if (location.hostname === 'localhost') window.__ottoMap = map;   // tests click features through it
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
  map.on('style.load', () => { styleReady = true; tuneBasemap(); addSymbols(); addRelief(); addAll(); styleHooks.forEach(fn => fn()); });
  map.on('moveend', debounce(() => {
    const c = map.getCenter();
    try { localStorage.setItem(LS_VIEW, JSON.stringify({ center: [c.lng, c.lat], zoom: map.getZoom() })); } catch { /* ignore */ }
    viewListeners.forEach(fn => fn());
    for (const k of enabled) { const s = SOURCES[getLayer(k)?.source]; if ((s?.remote && !s.raster) || s?.byView) loadLayer(k); }   // outside feature layers and big imported ones: what's in view
  }, 200));
  map.on('click', onClick);
  await loadCatalog();
  return map;
}

// ───────────── catalog (public.map_sets) ─────────────
function groupFor(d, src, fc) {
  if (d.group) return d.group;
  const byClass = groupOfClass(fc);   // B3: the layer's feature class (Land, Vehicle…)
  if (byClass) return byClass;
  const cls = (d.where || []).find(c => c.field === 'asset_class' && c.op === 'eq');
  if (src?.key === 'assets') return cls?.value || 'Assets';
  return src?.group || 'Other';
}
function fromRow(r) {
  const d = r.definition || {};
  const src = SOURCES[d.source];
  return {
    key: `ms_${r.id}`, id: r.id, code: r.code, kind: r.kind, title: r.name, source: d.source, where: d.where || [],
    style: { color: d.style?.color || PALETTE[r.id % PALETTE.length], symbol: d.style?.symbol || 'circle', size: d.style?.size || 1, ...(d.style?.by ? { by: d.style.by } : {}) },
    featureClass: r.feature_class || src?.featureClass || null, group: groupFor(d, src, r.feature_class || src?.featureClass), assetLayer: src?.key === 'assets', layerType: src?.key === 'assets' ? 'asset' : src?.layerType || 'reference', entity: src?.entity, spatial: !!src?.spatial,
    geometry_type: src?.raster ? 'raster' : src?.geometry === 'point' ? 'point' : src?.geojson || src?.geometry === 'polygon' ? 'polygon' : 'point', sort: r.sort ?? 0, definition: d
  };
}

export async function loadCatalog() {
  const before = catalog.map(l => l.key);
  let rows = [];
  await loadLibraries();   // feature classes name the groups (B3)
  try { const { data: ls } = await select('layer_sources', { select: '*', order: 'sort.asc,id.asc' }); applyLayerSources(ls); }
  catch (e) { console.warn('layer_sources', e.message); }   // before the table existed, or offline: the sources in code
  try {
    ({ data: rows } = await select('map_sets', { select: 'id,code,kind,name,definition,sort,feature_class', kind: 'in.(layer,work_layer)', order: 'sort.asc,id.asc' }));
  } catch (e) { console.warn('map_sets', e); }
  // an archived layer (definition.archived, Samuel, Dec 27: "clear the layers") is kept in the database, off the panel; its records stay
  catalog = (rows || []).filter(r => !r.definition?.archived).sort((a, b) => ((a.sort ?? 0) - (b.sort ?? 0)) || a.id - b.id)   // the order set in Admin › Layers
    .map(fromRow).filter(l => SOURCES[l.source]);
  try { const s = JSON.parse(localStorage.getItem(LS_ON)); if (s && Array.isArray(s.on)) { enabled = new Set(s.on); knownKeys = new Set(s.known || []); } } catch { /* ignore */ }
  for (const l of catalog) if (!knownKeys?.has(l.key) && !l.definition.preset) enabled.add(l.key);   // a new layer starts on (ready-made presets start off)
  knownKeys = new Set(catalog.map(l => l.key));
  for (const key of before) if (!knownKeys.has(key)) { removeMapLayers(key); enabled.delete(key); data.delete(key); }
  for (const key of [...enabled]) if (!knownKeys.has(key)) enabled.delete(key);
  persist();
  if (styleReady) addAll();
  emit();
}

function persist() {
  try { localStorage.setItem(LS_ON, JSON.stringify({ on: [...enabled], known: [...(knownKeys || [])] })); } catch { /* ignore */ }
}

// Add a layer (Layers or Work panel). def = { name, source, where, style, group }
export async function addLayer(kind, def) {
  const src = SOURCES[def.source];
  const sort = catalog.filter(l => l.kind === kind).length;
  const color = def.style?.color || PALETTE[catalog.length % PALETTE.length];
  // its feature class (B3): given, the source's, or the asset class it shows
  const cls = (def.where || []).find(c => c.field === 'asset_class' && c.op === 'eq')?.value;
  const featureClass = def.featureClass || src?.featureClass || (cls && valuesOf('feature_classes').find(v => v.label === cls)?.code) || null;
  const row = await insert('map_sets', { kind, name: def.name || src?.label || 'Layer', sort, ...(src?.rank !== undefined ? { source_key: def.source } : {}),   // rank: the source is in layer_sources
    ...(featureClass ? { feature_class: featureClass } : {}),
    definition: { source: def.source, where: def.where || [], style: { color, symbol: def.style?.symbol || 'circle', size: def.style?.size || 1 },
      ...(def.group ? { group: def.group } : {}) } });
  await loadCatalog();
  return row && `ms_${row.id}`;
}
export async function updateLayer(key, patch) {
  const l = getLayer(key);
  if (!l) return;
  const definition = { ...l.definition, ...(patch.definition || {}) };
  await update('map_sets', l.id, { ...(patch.name ? { name: patch.name } : {}), definition, updated_at: new Date().toISOString() });
  const fresh = fromRow({ id: l.id, code: l.code, kind: l.kind, name: patch.name || l.title, definition, sort: l.sort, feature_class: l.featureClass });
  catalog = catalog.map(x => (x.key === key ? fresh : x));
  removeMapLayers(key);
  if (styleReady) addMapLayer(fresh);
  if (patch.definition?.where || patch.definition?.source) await loadLayer(key);
  else if (styleReady && data.has(key)) map.getSource(srcId(key))?.setData(data.get(key));
  emit();
}
// Removes the saved layer definition only (the records stay where they are). The panel asks first.
export async function removeLayer(key) {
  const l = getLayer(key);
  if (!l) return;
  await remove('map_sets', l.id);
  await loadCatalog();
}

export function setLayer(key, on) { setLayers([key], on); }
export function setLayers(keys, on) {
  for (const k of keys) { on ? enabled.add(k) : enabled.delete(k); setVisibility(k); if (on && !data.has(k)) loadLayer(k); }
  persist(); emit();
}
export function ensureLayers(keys = []) { setLayers(keys.filter(k => getLayer(k) && !enabled.has(k)), true); }
export function onlyLayers(keys, kind) {   // a saved view / workspace: exactly these on (within one panel's layers)
  for (const l of catalog) {
    if (kind && l.kind !== kind) continue;
    const on = keys.includes(l.key); on ? enabled.add(l.key) : enabled.delete(l.key); setVisibility(l.key);
    if (on && !data.has(l.key)) loadLayer(l.key);
  }
  persist(); emit();
}

export function clearData() {
  data.clear();
  for (const l of catalog) map?.getSource(srcId(l.key))?.setData({ type: 'FeatureCollection', features: [] });
  highlight(null);
  emit();
}

export function refresh() { for (const key of enabled) loadLayer(key); }

// ───────────── camera ─────────────
export function setBasemap(name, remember = true) {
  if (!BASEMAPS[name] || !map || (name === basemap && !remember)) return;
  basemap = name;
  if (remember) try { localStorage.setItem(LS_BASEMAP, name); } catch { /* ignore */ }
  styleReady = false;
  map.setStyle(BASEMAPS[name]);   // style.load re-adds our layers
  document.documentElement.dataset.basemap = ['light', 'streets'].includes(name) ? 'light' : 'dark';   // tokens.css: halo follows the basemap
  emit();
}
// Dark gray, made readable (Samuel, Dec 28: "better quality base maps"): OpenFreeMap's dark style draws streets a few
// shades off black, so at street zooms they all but vanish on a phone. Lift land, buildings, roads and labels to the
// --map-dark-* tokens (like Esri's Dark Gray Canvas), keeping it a quiet grey canvas under his layers.
const DARK_TUNE = [
  ['background', 'background-color', 'bg'], ['landuse_residential', 'fill-color', 'bg'], ['building', 'fill-color', 'building'],
  ['landcover_wood', 'fill-color', 'green'], ['landuse_park', 'fill-color', 'green'], ['water', 'fill-color', 'water'], ['waterway', 'line-color', 'water'],
  ['highway_path', 'line-color', 'path'], ['highway_minor', 'line-color', 'road'], ['highway_major_inner', 'line-color', 'road-major'],
  ['highway_major_subtle', 'line-color', 'road-major'], ['highway_major_casing', 'line-color', 'casing'], ['highway_motorway_casing', 'line-color', 'casing'],
  ['highway_motorway_subtle', 'line-color', 'road-major'], ['railway', 'line-color', 'path'], ['railway_minor', 'line-color', 'path'], ['railway_transit', 'line-color', 'path'],
  ['highway_name_other', 'text-color', 'label'], ['highway_name_motorway', 'text-color', 'label'],
];
function tuneBasemap() {
  if (basemap !== 'dark') return;
  for (const [id, prop, t] of DARK_TUNE) {
    if (!map.getLayer(id)) continue;
    try { map.setPaintProperty(id, prop, token(`--map-dark-${t}`)); } catch { /* a style without this paint property */ }
  }
  for (const l of map.getStyle().layers) if (/^place_/.test(l.id) && l.type === 'symbol') try { map.setPaintProperty(l.id, 'text-color', token('--map-dark-place')); } catch { /* ignore */ }
}
// ───────────── terrain (Samuel, Dec 21: keep the 3D terrain feel; imagery draped on terrain like Google Earth) ─────────────
// Elevation: the public Terrarium tiles (AWS Open Data, Mapzen). Light and dark gray always get a soft hillshade;
// 3D tilts the map and raises the ground under every basemap (imagery included).
const TERRAIN = { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], tileSize: 256, encoding: 'terrarium', maxzoom: 14,
  attribution: 'Elevation: Mapzen Terrain Tiles (AWS Open Data)' };
let threeD = false;
export const isPitched = () => threeD;
const bearingListeners = new Set();
export const onBearing = fn => { bearingListeners.add(fn); return () => bearingListeners.delete(fn); };
export function northUp() { if (map) map.easeTo({ bearing: 0, duration: 500 }); }
// 3D turned on or off by a gesture (not the button): tell the button
function setThreeD(on) { threeD = on; addRelief(); document.dispatchEvent(new CustomEvent('otto:3d', { detail: on })); }

// 3D buildings (Dec 26): OSM footprints and heights from the OpenFreeMap vector tiles the base maps already use, raised when
// the map is tilted, under every base map (imagery included). Colours are tokens; Otto's own layers stay on top.
const BUILDINGS = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };
function addBuildings() {
  if (!map) return;
  try {
    if (!map.getSource('otto-buildings')) map.addSource('otto-buildings', BUILDINGS);
    const mode = basemap === 'light' || basemap === 'streets' ? 'light' : 'dark';
    if (!map.getLayer('otto-buildings-3d')) map.addLayer({ id: 'otto-buildings-3d', type: 'fill-extrusion', source: 'otto-buildings', 'source-layer': 'building', minzoom: 14,
      paint: { 'fill-extrusion-color': token(`--map-building-${mode}`), 'fill-extrusion-opacity': 0.9,
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15.5, ['coalesce', ['get', 'render_height'], 6]],
        'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 14, 0, 15.5, ['coalesce', ['get', 'render_min_height'], 0]] } }, firstSymbolId());
    map.setLayoutProperty('otto-buildings-3d', 'visibility', threeD ? 'visible' : 'none');
  } catch (e) { console.warn('buildings', e); }
}
function firstSymbolId() { return map.getStyle()?.layers?.find(l => l.type === 'symbol')?.id; }
function addRelief() {
  if (!map) return;
  try {
    if (!map.getSource('terrain')) map.addSource('terrain', TERRAIN);
    if (!map.getSource('terrain-shade')) map.addSource('terrain-shade', { ...TERRAIN, attribution: undefined });
    const shade = basemap === 'light' || basemap === 'dark';
    if (shade && !map.getLayer('relief')) {
      const dark = basemap === 'dark', mode = dark ? 'dark' : 'light';
      map.addLayer({ id: 'relief', type: 'hillshade', source: 'terrain-shade', paint: {
        'hillshade-exaggeration': dark ? 0.6 : 0.4, 'hillshade-shadow-color': token(`--map-relief-shadow-${mode}`),
        'hillshade-highlight-color': token(`--map-relief-highlight-${mode}`), 'hillshade-accent-color': token(`--map-relief-accent-${mode}`) } }, firstSymbolId());
    }
    map.setTerrain(threeD ? { source: 'terrain', exaggeration: 1.4 } : null);
    addBuildings();
    const sky = basemap === 'light' ? 'light' : 'dark';
    if (threeD && map.setSky) map.setSky({ 'sky-color': token(`--map-sky-${sky}`), 'horizon-color': token(`--map-horizon-${sky}`), 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-color': token(`--map-horizon-${sky}`), 'fog-ground-blend': 0.2 });
  } catch (e) { console.warn('terrain', e); }
}
export function togglePitch(force) {
  if (!map) return false;
  threeD = force ?? !threeD;
  addRelief();
  map.easeTo({ pitch: threeD ? 62 : 0, bearing: threeD ? -15 : 0, duration: 900 });
  return threeD;
}
export function flyTo(lng, lat, zoom = 16) {
  if (!map || lng == null || lat == null) return;
  map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), zoom), essential: true, padding: viewPadding() });
}
export function getCamera() { if (!map) return null; const c = map.getCenter(); return { center: [c.lng, c.lat], zoom: map.getZoom() }; }
export function setCamera(cam) { if (map && cam?.center) map.jumpTo({ center: cam.center, zoom: cam.zoom ?? map.getZoom() }); }
export function fitKeys(keys) {
  if (!map) return false;
  const b = new maplibregl.LngLatBounds();
  let any = false;
  for (const key of keys) for (const f of featuresOf(key) || []) eachCoord(f.geometry, c => { b.extend(c); any = true; });
  if (any) map.fitBounds(b, { padding: viewPadding(60), maxZoom: 16, duration: 700 });
  return any;
}
export function fitAll() { return fitKeys([...enabled]); }
export function fitGeometry(g) {
  if (!map || !g) return;
  if (g.type === 'Point') return flyTo(g.coordinates[0], g.coordinates[1]);
  const b = new maplibregl.LngLatBounds();
  eachCoord(g, c => b.extend(c));
  map.fitBounds(b, { padding: viewPadding(60), maxZoom: 17, duration: 700 });
}
// Is a geometry inside the current view? (attribute table: filter to map extent)
export function inView(g) {
  if (!map || !g) return false;
  const b = map.getBounds();
  let hit = false;
  eachCoord(g, c => { if (!hit && b.contains(c)) hit = true; });
  return hit;
}

let locateMarker = null;
// Locate (Apple Maps style): the blue dot follows him while Otto is open, with a cone pointing where the phone faces (the compass,
// or the GPS course while moving). The compass needs motion permission on iPhone, asked on this tap; without it there is no cone.
let watchId = null, heading = null, headingFrom = null, turning = false;
const smooth = (old, hd) => (old == null ? hd : (old + (((hd - old + 540) % 360) - 180) * 0.3 + 360) % 360);
function setHeading(hd, from) {
  if (from === 'gps' && headingFrom === 'compass') return;   // the compass wins while it reports
  heading = smooth(heading, hd); headingFrom = from;
  if (!locateMarker) return;
  locateMarker.setRotation(heading);
  locateMarker.getElement().classList.add('has-heading');
}
function onTurn(e) {
  let hd = null;
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) hd = e.webkitCompassHeading;
  else if (e.absolute && typeof e.alpha === 'number') hd = (360 - e.alpha) % 360;
  if (hd != null) setHeading(hd, 'compass');
}
function startCompass() {
  if (turning || typeof window === 'undefined') return;
  const go = () => { turning = true; addEventListener('deviceorientationabsolute', onTurn); addEventListener('deviceorientation', onTurn); };
  const D = window.DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') D.requestPermission().then(s => { if (s === 'granted') go(); }).catch(() => {});
  else go();
}
function stopFollowing() {
  if (watchId != null) navigator.geolocation?.clearWatch(watchId);
  watchId = null;
  if (turning) { removeEventListener('deviceorientationabsolute', onTurn); removeEventListener('deviceorientation', onTurn); turning = false; }
}
function placeMe(pos) {
  const { longitude: lng, latitude: lat, heading: course, speed } = pos.coords;
  if (!locateMarker) {
    const el = document.createElement('div'); el.className = 'me-marker';
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'You are here');
    el.innerHTML = '<span class="me-cone"></span><span class="me-dot"></span>';
    locateMarker = new maplibregl.Marker({ element: el, rotationAlignment: 'map' });
    el.removeAttribute('tabindex');
  }
  locateMarker.setLngLat([lng, lat]).addTo(map);
  if (Number.isFinite(course) && speed > 1) setHeading(course, 'gps');   // moving faster than a walk: the course is meaningful
  return { lng, lat };
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) stopFollowing(); });
export function locate() {
  startCompass();   // asked during the tap (iPhone allows the question only then)
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location is not available on this device'));
    navigator.geolocation.getCurrentPosition(pos => {
      const { lng, lat } = placeMe(pos);
      flyTo(lng, lat, 15);
      if (watchId == null) watchId = navigator.geolocation.watchPosition(placeMe, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
      resolve({ lng, lat });
    }, err => reject(new Error(err.message || 'Could not get your location')), { enableHighAccuracy: true, timeout: 10000 });
  });
}

function viewPadding(base = 40) {
  const stage = document.querySelector('.stage');
  const left = document.querySelector('.page-panel:not([hidden])');
  const right = document.querySelector('.record-panel:not([hidden])');
  const wide = window.matchMedia('(min-width: 900px)').matches;
  const pad = { top: base, bottom: base, left: base, right: base };
  if (wide && left) pad.left += left.getBoundingClientRect().width;
  if (wide && right) pad.right += right.getBoundingClientRect().width;
  if (!wide && left) pad.bottom += Math.min(left.getBoundingClientRect().height, (stage?.clientHeight || 600) * 0.6);
  return pad;
}
function eachCoord(g, fn) {
  if (!g) return;
  const walk = a => (typeof a[0] === 'number' ? fn(a) : a.forEach(walk));
  walk(g.coordinates);
}

// ───────────── symbols (SDF images, so one image takes any colour) ─────────────
function drawSymbol(name, s = 48) {
  const c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath();   // design-lint: allow (an SDF mask: white = shape; the colour comes from the layer's icon-color)
  const m = s / 2, r = s * 0.34;
  if (name === 'square') g.rect(m - r * 0.86, m - r * 0.86, r * 1.72, r * 1.72);
  else if (name === 'triangle') { g.moveTo(m, m - r); g.lineTo(m + r * 0.95, m + r * 0.7); g.lineTo(m - r * 0.95, m + r * 0.7); g.closePath(); }
  else if (name === 'diamond') { g.moveTo(m, m - r); g.lineTo(m + r, m); g.lineTo(m, m + r); g.lineTo(m - r, m); g.closePath(); }
  else if (name === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r * 1.05; g.lineTo(m + rr * Math.cos(a), m + rr * Math.sin(a)); } g.closePath(); }
  else if (name === 'plane') {   // nose up (north): a layer with a heading turns it
    const P = [[0, -1], [0.1, -0.8], [0.1, -0.3], [0.95, 0.15], [0.95, 0.3], [0.1, 0.05], [0.08, 0.6], [0.38, 0.82], [0.38, 0.95], [0, 0.85]];
    const pts = [...P, ...P.slice().reverse().map(([x, y]) => [-x, y])];
    pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](m + x * r * 1.15, m + y * r * 1.15)); g.closePath();
  }
  else if (name === 'cross') { const w = r * 0.42; g.rect(m - w, m - r, w * 2, r * 2); g.rect(m - r, m - w, r * 2, w * 2); }
  else g.arc(m, m, r, 0, Math.PI * 2);
  g.fill();
  return c;
}
function addSymbols() {
  for (const n of SYMBOLS) {
    if (map.hasImage(`sym-${n}`)) continue;
    const c = drawSymbol(n), d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    map.addImage(`sym-${n}`, { width: c.width, height: c.height, data: new Uint8Array(d.data.buffer) }, { sdf: true, pixelRatio: 2 });
  }
}
// A small preview of a symbol for the panels (same drawing as the map).
export function symbolSwatch(name, color, size = 18) {
  const c = drawSymbol(name), g = c.getContext('2d');
  g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  c.className = 'sym-swatch'; c.style.width = c.style.height = `${size}px`;
  c.setAttribute('aria-hidden', 'true');
  return c;
}

// ───────────── colour by a field (GIS symbology) ─────────────
// style.by = { mode: 'graduated', field, abs?, age?, breaks: [b1…bn], colors: [n+1], sizes?: [n+1] }
//          | { mode: 'unique', field, values: { value: colour }, other }
// graduated: classes by a number (amount, minutes, value; age = days since a date); unique: one colour per value.
export const RAMP = tokens('--ramp-1', '--ramp-2', '--ramp-3', '--ramp-4', '--ramp-5');   // low → high (green → red)
export const OTHER_COLOR = token('--ramp-other');
const byValue = by => { let v = ['to-number', ['get', by.age ? `${by.field}~age` : by.field], 0]; return by.abs ? ['abs', v] : v; };
const stepOf = (by, list) => ['step', byValue(by), list[0], ...by.breaks.flatMap((b, i) => [b, list[i + 1] ?? list[list.length - 1]])];
function colorExpr(style) {
  const by = style.by;
  if (!by) return style.color;
  if (by.mode === 'unique') {
    const pairs = Object.entries(by.values || {}).flatMap(([k, c]) => [k, c]);
    return pairs.length ? ['match', ['to-string', ['get', by.field]], ...pairs, by.other || OTHER_COLOR] : (by.other || OTHER_COLOR);
  }
  return by.breaks?.length ? stepOf(by, by.colors) : by.colors?.[0] || style.color;
}
const sizeExpr = style => (style.by?.mode === 'graduated' && style.by.sizes && style.by.breaks?.length ? stepOf(style.by, style.by.sizes) : 1);
// The legend rows for a layer: [{ color, size, label }]
export function legendFor(l, fmtValue = v => String(v)) {
  const by = l.style?.by;
  if (!by) return [];
  if (by.mode === 'unique') return [...Object.entries(by.values || {}).map(([k, c]) => ({ color: c, label: k })), { color: by.other || OTHER_COLOR, label: 'Other' }];
  const b = by.breaks || [], f = v => fmtValue(v, by);
  if (!b.length) return [{ color: by.colors?.[0], label: 'All' }];
  return by.colors.slice(0, b.length + 1).map((c, i) => ({ color: c, size: by.sizes?.[i],
    label: i === 0 ? `Under ${f(b[0])}` : i === b.length ? `${f(b[b.length - 1])} and over` : `${f(b[i - 1])} – ${f(b[i])}` }));
}

// ───────────── layers on the map ─────────────
const srcId = key => `L-${key}`;
const SUBS = ['raster', 'fill', 'line', 'pt', 'label'];
const clickable = () => catalog.flatMap(l => ['fill', 'line', 'pt'].map(s => `${srcId(l.key)}-${s}`)).filter(id => map.getLayer(id));

function addAll() {
  if (!map || !styleReady) return;
  for (const l of catalog) addMapLayer(l);
  if (!map.getSource('highlight')) {
    map.addSource('highlight', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'highlight-fill', type: 'fill', source: 'highlight', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': SELECT_COLOR, 'fill-opacity': 0.25 } });
    map.addLayer({ id: 'highlight-line', type: 'line', source: 'highlight', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': SELECT_COLOR, 'line-width': 4 } });
    map.addLayer({ id: 'highlight-point', type: 'circle', source: 'highlight', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 14, 'circle-color': SELECT_COLOR, 'circle-opacity': 0.18, 'circle-stroke-color': SELECT_COLOR, 'circle-stroke-width': 3 } });
  }
  addFocusLayers();
  for (const key of enabled) if (!data.has(key)) loadLayer(key);
}

const hovered = new Set();
function addMapLayer(l) {
  if (!l.spatial) return;
  const id = srcId(l.key);
  if (SUBS.some(s => map.getLayer(`${id}-${s}`))) return;
  const vis0 = enabled.has(l.key) ? 'visible' : 'none', rs = SOURCES[l.source];
  if (rs?.raster) {   // an outside service's tiles (XYZ, WMS, ArcGIS MapServer): a picture over the base map, under our features
    if (!map.getSource(id)) map.addSource(id, { type: 'raster', tiles: rs.tiles, tileSize: 256, ...(rs.attribution ? { attribution: rs.attribution } : {}) });
    const under = catalog.map(c => `${srcId(c.key)}-fill`).find(x => map.getLayer(x)) || catalog.map(c => `${srcId(c.key)}-pt`).find(x => map.getLayer(x)) || (map.getLayer('highlight-fill') ? 'highlight-fill' : undefined);
    map.addLayer({ id: `${id}-raster`, type: 'raster', source: id, ...(rs.minZoom != null ? { minzoom: Number(rs.minZoom) } : {}), ...(rs.maxZoom != null ? { maxzoom: Number(rs.maxZoom) } : {}),
      layout: { visibility: vis0 }, paint: { 'raster-opacity': Number(l.definition?.style?.opacity ?? 0.85) } }, under);
    return;
  }
  // a big layer (thousands of lots): the map's own tiles are made a little lighter (the default simplifying is kept: more drops small lots at zoom 10)
  // less overlap between tiles, and tiles cut down to zoom 16 then scaled (0.1 m at 4096)
  const big = SOURCES[l.source]?.gis && Number(SOURCES[l.source]?.features || data.get(l.key)?.features?.length || 0) > BIG_LAYER;
  if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: data.get(l.key) || { type: 'FeatureCollection', features: [] }, promoteId: 'id',
    ...(big ? { buffer: 48, maxzoom: 16 } : {}) });
  const vis = enabled.has(l.key) ? 'visible' : 'none';
  const dark = basemap !== 'light' && basemap !== 'streets';
  const halo = token(dark ? '--map-halo-dark' : '--map-halo-light');   // the halo follows the basemap
  const before = map.getLayer('highlight-fill') ? 'highlight-fill' : undefined;
  const src = SOURCES[l.source], zr = { ...(src?.minZoom != null ? { minzoom: Number(src.minZoom) } : {}), ...(src?.maxZoom != null ? { maxzoom: Number(src.maxZoom) } : {}) };
  if (l.geometry_type === 'polygon') {
    map.addLayer({ id: `${id}-fill`, type: 'fill', source: id, ...zr, layout: { visibility: vis }, paint: { 'fill-color': colorExpr(l.style), 'fill-opacity': 0.35 } }, before);
    map.addLayer({ id: `${id}-line`, type: 'line', source: id, ...zr, layout: { visibility: vis }, paint: { 'line-color': colorExpr(l.style), 'line-width': 1.5 } }, before);
  } else {
    const k = (Number(l.style.size) || 1) * (SOURCES[l.source]?.heading ? 1.7 : 1), sz = sizeExpr(l.style), by = l.style.by;   // planes: big enough to see the heading
    map.addLayer({ id: `${id}-pt`, type: 'symbol', source: id, ...zr, layout: { visibility: vis, 'icon-image': `sym-${l.style.symbol}`,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 8, sz === 1 ? 0.55 * k : ['*', 0.55 * k, sz], 16, sz === 1 ? 0.95 * k : ['*', 0.95 * k, sz]],
      'icon-allow-overlap': true, 'icon-ignore-placement': true,
      ...(SOURCES[l.source]?.heading ? { 'icon-rotate': ['coalesce', ['get', SOURCES[l.source].heading], 0], 'icon-rotation-alignment': 'map' } : {}),
      ...(by?.mode === 'graduated' ? { 'symbol-sort-key': byValue(by) } : {}) },   // bigger values drawn on top
      paint: { 'icon-color': colorExpr(l.style), 'icon-halo-color': halo, 'icon-halo-width': 1.5 } }, before);
    map.addLayer({ id: `${id}-label`, type: 'symbol', source: id, ...zr, minzoom: Math.max(15, zr.minzoom ?? 0), layout: { visibility: vis,
      'text-field': ['get', 'title'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true, 'text-font': ['Noto Sans Regular'] },
      paint: { 'text-color': token(dark ? '--map-label-dark' : '--map-label-light'), 'text-halo-color': halo, 'text-halo-width': 1.4 } }, before);
  }
  for (const s of ['fill', 'line', 'pt']) {
    const lid = `${id}-${s}`;
    if (!map.getLayer(lid) || hovered.has(lid)) continue;
    hovered.add(lid);   // handlers stay on the map across setStyle; add them once
    map.on('mouseenter', lid, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', lid, () => { map.getCanvas().style.cursor = ''; });
  }
}

function removeMapLayers(key) {
  if (!map || !styleReady) return;
  for (const s of SUBS) { const lid = `${srcId(key)}-${s}`; if (map.getLayer(lid)) map.removeLayer(lid); }
  if (map.getSource(srcId(key))) map.removeSource(srcId(key));
}

function setVisibility(key) {
  if (!map || !styleReady) return;
  const vis = enabled.has(key) ? 'visible' : 'none';
  for (const s of SUBS) { const lid = `${srcId(key)}-${s}`; if (map.getLayer(lid)) map.setLayoutProperty(lid, 'visibility', vis); }
}

// Every feature under the tap (several layers, stacked points): the popup pages through them.
// while a shape is being edited (js/ui/edit-shape.js), taps on the map belong to the editor, not to the popups
let editingShape = false;
export function setEditing(on) { editingShape = !!on; }
function onClick(e) {
  if (editingShape) return;
  const ids = clickable();
  if (!ids.length) return;
  const pad = 6;
  const hits = map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: ids });
  const seen = new Set(), out = [];
  for (const f of hits) {
    const key = f.layer.id.replace(/^L-/, '').replace(/-(fill|line|pt)$/, '');
    const l = getLayer(key);
    const id = f.id ?? f.properties?.id;
    const tag = `${l?.entity}:${id}`;
    if (!l?.entity || seen.has(tag)) continue;
    seen.add(tag);
    const rs = SOURCES[l.source];
    out.push({ entity: l.entity, id, layerKey: key, layerTitle: l.title, props: f.properties || {}, ...(rs?.remote ? { labels: Object.fromEntries(rs.fields.map(x => [x.key, x.label])) } : {}) });
  }
  if (out.length) featureHandler(out, e.lngLat);
}

// The view as [south, west, north, east], or null when it is too wide to box (the world, or across the date line).
export function viewBox() {
  if (!map) return null;
  const b = map.getBounds(), s = Math.max(-90, b.getSouth()), n = Math.min(90, b.getNorth()), w = b.getWest(), e = b.getEast();
  if (w < -180 || e > 180 || e - w > 300) return null;
  return [s, w, n, e].map(v => Math.round(v * 1000) / 1000);
}
function viewFilter() {
  const v = viewBox();
  return v ? { and: `(lat.gte.${v[0]},lat.lte.${v[2]},lon.gte.${v[1]},lon.lte.${v[3]})` } : {};
}

const inflight = new Map();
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
async function readRows(key, src, l, q, signal) {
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
function findParcels(key) {
  import('./parcels.js').then(P => P.syncParcels()).then(r => {
    if (r.skipped) return;
    if (r.found) { toast(`${r.found} new parcel${r.found === 1 ? '' : 's'} you visited`); loadLayer(key); }
    else if (r.errors.length && !r.looked) toast(`Parcels: couldn't reach the parcel service (${r.errors[0]})`, { error: true });
  }).catch(e => console.warn('parcels', e));
}

// A big imported layer (B5, Dec 28: the combined parcels): the features in view, simplified for the zoom, at most 8,000
// (gis_features_in_view). Its conditions are checked here. Below its zoom it asks for nothing and says to zoom in.
async function loadByView(key, l, src, ctl) {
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
async function loadRemote(key, l, src, ctl) {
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

export function highlight(geometry) {   // one geometry, a list (attribute-table selection), or null
  const src = map?.getSource('highlight');
  if (!src) return;
  const list = Array.isArray(geometry) ? geometry.filter(Boolean) : geometry ? [geometry] : [];
  const acc = token('--map-select');
  for (const [l, p] of [['highlight-fill', 'fill-color'], ['highlight-line', 'line-color'], ['highlight-point', 'circle-color'], ['highlight-point', 'circle-stroke-color']]) map.setPaintProperty(l, p, acc);
  src.setData({ type: 'FeatureCollection', features: list.map(g => ({ type: 'Feature', geometry: g, properties: {} })) });
}

// ───────────── the tapped feature (Samuel, Dec 27: "your accent color with a highlight on the feature that grows when
// clicking and closes smoothly", like ArcGIS Pro) and stacked points ─────────────
// focus: the feature the popup shows, drawn in its own layer's symbol colour with an accent ring; a ring pulses out on each
// tap and the whole highlight fades out when it's cleared. stacks: a count bubble on points that share a spot.
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const empty = () => ({ type: 'FeatureCollection', features: [] });
function addFocusLayers() {
  if (!map.getSource('focus')) {
    const acc = token('--map-select');
    map.addSource('focus', { type: 'geojson', data: empty() });
    map.addLayer({ id: 'focus-fill', type: 'fill', source: 'focus', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': acc, 'fill-opacity': 0.22 } });
    map.addLayer({ id: 'focus-line', type: 'line', source: 'focus', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': acc, 'line-width': 3, 'line-opacity': 1 } });
    map.addLayer({ id: 'focus-pulse', type: 'circle', source: 'focus', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 10, 'circle-color': acc, 'circle-opacity': 0, 'circle-pitch-alignment': 'map' } });
    map.addLayer({ id: 'focus-point', type: 'circle', source: 'focus', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 9, 'circle-color': ['coalesce', ['get', 'color'], acc], 'circle-stroke-color': acc, 'circle-stroke-width': 3, 'circle-opacity': 1, 'circle-stroke-opacity': 1 } });
  }
  if (!map.getSource('stacks')) {
    map.addSource('stacks', { type: 'geojson', data: empty() });
    map.addLayer({ id: 'stacks-bubble', type: 'circle', source: 'stacks', paint: { 'circle-radius': 8, 'circle-color': token('--ink'), 'circle-stroke-color': token('--map-halo'),
      'circle-stroke-width': 1.5, 'circle-translate': [10, -10], 'circle-translate-anchor': 'viewport' } });
    map.addLayer({ id: 'stacks-count', type: 'symbol', source: 'stacks', layout: { 'text-field': ['to-string', ['get', 'n']], 'text-size': 10, 'text-font': ['Noto Sans Bold'],
      'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': token('--surface'), 'text-translate': [10, -10], 'text-translate-anchor': 'viewport' } });
  }
  drawStacks();
}
let anim = 0;
const animate = (ms, step, done) => {
  const id = ++anim, t0 = performance.now();
  if (reduced()) { step(1); done?.(); return; }
  // a frame can carry a time just before the start: t is kept between 0 and 1
  const tick = now => { if (id !== anim || !map) return; const t = Math.max(0, Math.min(1, (now - t0) / ms)); step(t); if (t < 1) requestAnimationFrame(tick); else done?.(); };
  requestAnimationFrame(tick);
};
const ease = t => 1 - (1 - t) ** 3;
// show one feature: geometry + the colour its layer draws it in (the symbol follows the popup's arrows)
export function focusFeature(geometry, { color } = {}) {
  const src = map?.getSource('focus');
  if (!src) return;
  if (!geometry) {   // fade out smoothly
    const was = { fill: 0.22 };
    return animate(220, t => {
      const o = 1 - ease(t);
      map.setPaintProperty('focus-fill', 'fill-opacity', was.fill * o); map.setPaintProperty('focus-line', 'line-opacity', o);
      map.setPaintProperty('focus-point', 'circle-opacity', o); map.setPaintProperty('focus-point', 'circle-stroke-opacity', o);
      map.setPaintProperty('focus-point', 'circle-radius', 9 * (1 - 0.4 * ease(t)));
    }, () => src.setData(empty()));
  }
  const acc = token('--map-select');
  for (const [l, p] of [['focus-fill', 'fill-color'], ['focus-line', 'line-color'], ['focus-pulse', 'circle-color'], ['focus-point', 'circle-stroke-color']]) map.setPaintProperty(l, p, acc);
  src.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties: color ? { color } : {} }] });
  map.setPaintProperty('focus-fill', 'fill-opacity', 0.22); map.setPaintProperty('focus-line', 'line-opacity', 1);
  map.setPaintProperty('focus-point', 'circle-opacity', 1); map.setPaintProperty('focus-point', 'circle-stroke-opacity', 1);
  // the tap: the symbol grows quickly and settles, a ring spreads out and fades; a shape's outline swells and settles
  animate(420, t => {
    const e = ease(t), pop = t < 0.35 ? 1 + 0.45 * (t / 0.35) : 1.45 - 0.45 * ease((t - 0.35) / 0.65);
    map.setPaintProperty('focus-point', 'circle-radius', 9 * pop);
    map.setPaintProperty('focus-pulse', 'circle-radius', 10 + 22 * e); map.setPaintProperty('focus-pulse', 'circle-opacity', 0.45 * (1 - e));
    map.setPaintProperty('focus-line', 'line-width', 3 + 4 * (1 - e) * (t < 0.2 ? t / 0.2 : 1));
  });
}
// the hit the popup shows → its feature and colour
export function focusHit(hit) {
  if (!hit) return focusFeature(null);
  const l = getLayer(hit.layerKey);
  const f = data.get(hit.layerKey)?.features?.find(x => String(x.id) === String(hit.id) || String(x.properties?.id) === String(hit.id));
  if (!f?.geometry) return;
  const col = l?.style?.by ? null : l?.style?.color;
  focusFeature(f.geometry, { color: col || f.properties?.color });
}
// points of the layers that are on that share a spot (about a metre): a bubble with how many
function drawStacks() {
  const src = map?.getSource('stacks');
  if (!src) return;
  const spots = new Map();
  for (const l of catalog) {
    if (!enabled.has(l.key)) continue;
    for (const f of data.get(l.key)?.features || []) {
      if (f.geometry?.type !== 'Point') continue;
      const [x, y] = f.geometry.coordinates, k = `${x.toFixed(5)},${y.toFixed(5)}`;
      const s = spots.get(k); if (s) s.n++; else spots.set(k, { n: 1, c: [x, y] });
    }
  }
  src.setData({ type: 'FeatureCollection', features: [...spots.values()].filter(s => s.n > 1).map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: s.c }, properties: { n: s.n } })) });
}
export function fitGeometries(list) {   // zoom to several geometries (attribute table › Zoom to selected)
  if (!map) return false;
  const b = new maplibregl.LngLatBounds();
  let any = false;
  for (const g of list) if (g) eachCoord(g, c => { b.extend(c); any = true; });
  if (any) map.fitBounds(b, { padding: viewPadding(80), maxZoom: 17, duration: 600 });
  return any;
}

// A loaded feature for a record (the record panel highlights it in yellow).
export function findFeature(entity, id) {
  for (const l of catalog) {
    if (l.entity !== entity) continue;
    const f = data.get(l.key)?.features?.find(x => String(x.id) === String(id));
    if (f) return f;
  }
  return null;
}
