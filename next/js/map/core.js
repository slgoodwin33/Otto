// The map itself: start-up, basemaps, 3D (terrain, sky, buildings), the camera and the view. Shared state lives here.
import { BASEMAPS, DEFAULT_VIEW } from '../config.js';
import { SOURCES } from '../sources.js';
import { debounce } from '../util.js';
import { token } from '../tokens.js';
import { effectiveTheme, onThemeChange } from '../theme.js';
import { addAll, addSymbols, enabled, featuresOf, getLayer, loadCatalog } from './layers.js';
import { loadLayer } from './load.js';
import { drawStacks, highlight, onClick } from './select.js';

export const LS_ON = 'otto.next.layersOn';
export const LS_BASEMAP = 'otto.next.basemap';
export const LS_VIEW = 'otto.next.view';

export let map = null;
// No basemap chosen yet → follow the app theme (light app, light basemap)
export const chosenBasemap = () => { try { return localStorage.getItem(LS_BASEMAP); } catch { return null; } };
export let basemap = chosenBasemap() || (effectiveTheme() === 'light' ? 'light' : 'dark');
onThemeChange(t => { if (!chosenBasemap() && map) setBasemap(t === 'light' ? 'light' : 'dark', false); });
export let featureHandler = () => {};
export let styleReady = false;
export const changeListeners = new Set();
export const viewListeners = new Set();

export function onFeatureClick(fn) { featureHandler = fn; }
export function onLayersChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
export function onViewChange(fn) { viewListeners.add(fn); return () => viewListeners.delete(fn); }
export const emit = () => (map && styleReady && drawStacks(), changeListeners).forEach(fn => { try { fn(); } catch (e) { console.warn(e); } });

export function getMap() { return map; }
// Run fn now if the style is ready, and again after every basemap change (the car layer uses this)
export const styleHooks = [];
export function onStyle(fn) { styleHooks.push(fn); if (styleReady) fn(); }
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
export const DARK_TUNE = [
  ['background', 'background-color', 'bg'], ['landuse_residential', 'fill-color', 'bg'], ['building', 'fill-color', 'building'],
  ['landcover_wood', 'fill-color', 'green'], ['landuse_park', 'fill-color', 'green'], ['water', 'fill-color', 'water'], ['waterway', 'line-color', 'water'],
  ['highway_path', 'line-color', 'path'], ['highway_minor', 'line-color', 'road'], ['highway_major_inner', 'line-color', 'road-major'],
  ['highway_major_subtle', 'line-color', 'road-major'], ['highway_major_casing', 'line-color', 'casing'], ['highway_motorway_casing', 'line-color', 'casing'],
  ['highway_motorway_subtle', 'line-color', 'road-major'], ['railway', 'line-color', 'path'], ['railway_minor', 'line-color', 'path'], ['railway_transit', 'line-color', 'path'],
  ['highway_name_other', 'text-color', 'label'], ['highway_name_motorway', 'text-color', 'label'],
];
export function tuneBasemap() {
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
export const TERRAIN = { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], tileSize: 256, encoding: 'terrarium', maxzoom: 14,
  attribution: 'Elevation: Mapzen Terrain Tiles (AWS Open Data)' };
export let threeD = false;
export const isPitched = () => threeD;
export const bearingListeners = new Set();
export const onBearing = fn => { bearingListeners.add(fn); return () => bearingListeners.delete(fn); };
export function northUp() { if (map) map.easeTo({ bearing: 0, duration: 500 }); }
// 3D turned on or off by a gesture (not the button): tell the button
export function setThreeD(on) { threeD = on; addRelief(); document.dispatchEvent(new CustomEvent('otto:3d', { detail: on })); }

// 3D buildings (Dec 26): OSM footprints and heights from the OpenFreeMap vector tiles the base maps already use, raised when
// the map is tilted, under every base map (imagery included). Colours are tokens; Otto's own layers stay on top.
export const BUILDINGS = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };
export function addBuildings() {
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
export function firstSymbolId() { return map.getStyle()?.layers?.find(l => l.type === 'symbol')?.id; }
export function addRelief() {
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


export function viewPadding(base = 40) {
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
export function eachCoord(g, fn) {
  if (!g) return;
  const walk = a => (typeof a[0] === 'number' ? fn(a) : a.forEach(walk));
  walk(g.coordinates);
}
// The view as [south, west, north, east], or null when it is too wide to box (the world, or across the date line).
export function viewBox() {
  if (!map) return null;
  const b = map.getBounds(), s = Math.max(-90, b.getSouth()), n = Math.min(90, b.getNorth()), w = b.getWest(), e = b.getEast();
  if (w < -180 || e > 180 || e - w > 300) return null;
  return [s, w, n, e].map(v => Math.round(v * 1000) / 1000);
}
export function viewFilter() {
  const v = viewBox();
  return v ? { and: `(lat.gte.${v[0]},lat.lte.${v[2]},lon.gte.${v[1]},lon.lte.${v[3]})` } : {};
}
