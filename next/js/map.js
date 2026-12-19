// The map at the center of Otto. One MapLibre map lives for the whole session; module pages
// turn layers on and off, select features and fly the camera. Every layer comes from the
// database feature service `layer_geojson(layer, bbox, from, to)`.
import { BASEMAPS, DEFAULT_VIEW, TIME_ZONE, LAYERS_FRESH_START } from './config.js';
import { rpc, select } from './api.js';
import { debounce } from './util.js';

const LS_LAYERS = 'otto.next.layers';
const LS_BASEMAP = 'otto.next.basemap';
const LS_VIEW = 'otto.next.view';

let map = null;
let catalog = [];                 // rows of public.map_layers
let enabled = new Set();
const data = new Map();           // layer key → last FeatureCollection
let day = null;                   // 'YYYY-MM-DD' or null (all time)
let basemap = localStorage.getItem(LS_BASEMAP) || 'dark';
let featureHandler = () => {};
// The style JSON is in and layers can be added. Not map.isStyleLoaded(): that is also false while any
// source is still loading (a highlight, a layer refresh), which dropped every layer when Otto opened on a record link.
let styleReady = false;
const changeListeners = new Set();

export function onFeatureClick(fn) { featureHandler = fn; }
export function onLayersChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
const emit = () => changeListeners.forEach(fn => fn());

export function getMap() { return map; }
export function getCatalog() { return catalog; }
export function isEnabled(key) { return enabled.has(key); }
export function layerData(key) { return data.get(sourceOf(key)); }
// Features a layer draws: an asset-group layer shows only its group's assets from the shared assets source.
export function featuresOf(key) {
  const l = catalog.find(x => x.key === key);
  const fs = data.get(sourceOf(key))?.features;
  if (!fs || !l?.asset) return fs;
  return fs.filter(f => String(f.properties?.asset_group_id) === String(l.asset_group_id));
}
const sourceOf = key => catalog.find(x => x.key === key)?.source || key;
export function getBasemap() { return basemap; }
export function getDay() { return day; }

export async function initMap(container) {
  if (map) return map;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(LS_VIEW)); } catch { return null; } })();
  map = new maplibregl.Map({
    container,
    style: BASEMAPS[basemap] || BASEMAPS.dark,
    center: saved?.center || DEFAULT_VIEW.center,
    zoom: saved?.zoom ?? DEFAULT_VIEW.zoom,
    attributionControl: { compact: true },
    maxPitch: 70,
    dragRotate: false
  });
  map.touchZoomRotate.disableRotation();
  if (location.hostname === 'localhost') window.__ottoMap = map;   // tests click features through it
  map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
  map.on('style.load', () => { styleReady = true; addAllLayers(); });
  map.on('moveend', debounce(() => {
    const c = map.getCenter();
    try { localStorage.setItem(LS_VIEW, JSON.stringify({ center: [c.lng, c.lat], zoom: map.getZoom() })); } catch { /* ignore */ }
    refresh();
  }, 300));
  await loadCatalog();
  return map;
}

// Layer catalog (public.map_layers) — needs a signed-in user; called again after sign-in.
export async function loadCatalog() {
  const before = catalog.map(l => l.key);
  catalog = [];
  if (!LAYERS_FRESH_START) try {
    const { data: rows } = await select('map_layers', { select: '*', order: 'sort.asc' });
    catalog = rows || [];
  } catch (e) { console.warn('map_layers', e); catalog = []; }
  // Layers he added in Admin › Import (public.custom_layers), served by custom_layer_geojson.
  try {
    const { data: mine } = await select('custom_layers', { select: 'id,name,group_name,geometry_type,style,sort', order: 'sort.asc,name.asc' });
    catalog = catalog.concat((mine || []).map(l => ({ key: `my_${l.id}`, custom_id: l.id, title: l.name, group_name: l.group_name,
      module: 'admin', geometry_type: l.geometry_type, entity: 'feature', style: l.style, default_visible: false, time_aware: false, sort: 1000 + l.sort })));
  } catch (e) { console.warn('custom_layers', e); }
  // Assets (ISO 55001 style): one layer per asset group, grouped in the panel by asset class.
  // They all draw from the one assets source ('things') with a filter.
  if (!LAYERS_FRESH_START) try {
    const { data: groups } = await select('asset_types', { select: 'id,name,sort,class:asset_groups(id,name,color,sort,portfolio:portfolios(name))',
      archived_at: 'is.null', order: 'sort.asc,name.asc' });
    const palette = ['#E9B35C', '#5FB3F9', '#9BE38D', '#F28AB2', '#B49CF7', '#6FD3C7', '#F29E5F', '#C9D86B'];
    const classIds = [...new Set((groups || []).map(g => g.class?.id))];
    const assets = (groups || []).filter(g => g.class).map(g => ({
      key: `asset_${g.id}`, title: g.name, group_name: g.class.name, portfolio: g.class.portfolio?.name || null, module: 'things',
      geometry_type: 'point', entity: 'thing', source: 'things', asset: true, asset_group_id: g.id, default_visible: true, time_aware: false,
      style: { color: g.class.color || palette[classIds.indexOf(g.class.id) % palette.length] },
      sort: 500 + (g.class.sort || 0) * 100 + (g.sort || 0) }))
      .sort((a, b) => a.sort - b.sort || a.group_name.localeCompare(b.group_name) || a.title.localeCompare(b.title));
    if (assets.length) {
      const base = catalog.find(l => l.key === 'things');
      if (base) base.hidden = true;   // drawn through its group layers
      catalog = catalog.concat(assets);
    }
  } catch (e) { console.warn('asset layers', e); }
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(LS_LAYERS)); } catch { /* ignore */ }
  enabled = new Set(Array.isArray(stored) ? stored : catalog.filter(l => l.default_visible).map(l => l.key));
  // asset group layers that are new since the list was saved start visible
  for (const l of catalog) if (l.asset && Array.isArray(stored) && !stored.includes(l.key) && !stored.includes(`-${l.key}`)) enabled.add(l.key);
  // layers that are gone (an undone import) leave the map too
  for (const key of before) if (!catalog.some(l => l.key === key)) { removeLayer(key); enabled.delete(key); data.delete(key); }
  if (styleReady) addAllLayers();
  emit();
}

export function clearData() {
  data.clear();
  for (const l of catalog) map?.getSource(srcId(l.key))?.setData({ type: 'FeatureCollection', features: [] });
  highlight(null);
  emit();
}

function persist() {
  // remember asset layers he turned off too ('-key'), so new groups can start on without undoing his choice
  const off = catalog.filter(l => l.asset && !enabled.has(l.key)).map(l => `-${l.key}`);
  try { localStorage.setItem(LS_LAYERS, JSON.stringify([...enabled, ...off])); } catch { /* ignore */ }
}

export function setLayer(key, on) {
  on ? enabled.add(key) : enabled.delete(key);
  persist();
  setVisibility(key);
  if (on) loadLayer(key);
  emit();
}
export function ensureLayers(keys = []) {
  let changed = false;
  for (const k of keys) if (catalog.some(l => l.key === k) && !enabled.has(k)) { enabled.add(k); changed = true; setVisibility(k); loadLayer(k); }
  if (changed) { persist(); emit(); }
}

export function setDay(d) { day = d || null; refresh(); emit(); }

export function setBasemap(name) {
  if (!BASEMAPS[name] || !map) return;
  basemap = name;
  try { localStorage.setItem(LS_BASEMAP, name); } catch { /* ignore */ }
  styleReady = false;
  map.setStyle(BASEMAPS[name]);   // style.load re-adds our layers
  document.documentElement.dataset.basemap = name;
  emit();
}

export function togglePitch() {
  if (!map) return false;
  const tilted = map.getPitch() < 5;
  map.easeTo({ pitch: tilted ? 55 : 0, bearing: tilted ? -15 : 0, duration: 700 });
  map.dragRotate[tilted ? 'enable' : 'disable']();
  return tilted;
}

export function flyTo(lng, lat, zoom = 16) {
  if (!map || lng == null || lat == null) return;
  map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), zoom), essential: true, padding: viewPadding() });
}

export function fitAll() {
  if (!map) return;
  const b = new maplibregl.LngLatBounds();
  let any = false;
  for (const key of enabled) {
    for (const f of featuresOf(key) || []) {
      eachCoord(f.geometry, c => { b.extend(c); any = true; });
    }
  }
  if (any) map.fitBounds(b, { padding: viewPadding(60), maxZoom: 16, duration: 700 });
}

export function fitGeometry(g) {
  if (!map || !g) return;
  if (g.type === 'Point') return flyTo(g.coordinates[0], g.coordinates[1]);
  const b = new maplibregl.LngLatBounds();
  eachCoord(g, c => b.extend(c));
  map.fitBounds(b, { padding: viewPadding(60), maxZoom: 17, duration: 700 });
}

let locateMarker = null;
export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location is not available on this device'));
    navigator.geolocation.getCurrentPosition(pos => {
      const { longitude: lng, latitude: lat } = pos.coords;
      if (!locateMarker) {
        const el = document.createElement('div'); el.className = 'me-dot'; el.setAttribute('aria-label', 'You are here');
        locateMarker = new maplibregl.Marker({ element: el });
        el.setAttribute('role', 'img'); el.removeAttribute('tabindex');
      }
      locateMarker.setLngLat([lng, lat]).addTo(map);
      flyTo(lng, lat, 15);
      resolve({ lng, lat });
    }, err => reject(new Error(err.message || 'Could not get your location')), { enableHighAccuracy: true, timeout: 10000 });
  });
}

// Padding so the camera centers in the visible part of the map (not under docked panels).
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

// ───────────── layers on the map ─────────────
const srcId = key => `L-${key}`;
const bound = new Set();   // layer ids with click/hover handlers (these survive setStyle)

function addAllLayers() {
  if (!map || !styleReady) return;
  for (const l of catalog) addLayer(l);
  if (!map.getSource('highlight')) {
    map.addSource('highlight', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'highlight-fill', type: 'fill', source: 'highlight', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#D7FF3D', 'fill-opacity': 0.2 } });
    map.addLayer({ id: 'highlight-line', type: 'line', source: 'highlight', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': '#D7FF3D', 'line-width': 5 } });
    map.addLayer({ id: 'highlight-point', type: 'circle', source: 'highlight', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 13, 'circle-color': 'rgba(215,255,61,0.15)', 'circle-stroke-color': '#D7FF3D', 'circle-stroke-width': 3 } });
  }
  refresh();
}

// Plain GIS symbols (Samuel's review): every layer is a point, a line or a polygon. No glow, no animation.
function addLayer(l) {
  const id = srcId(l.key);
  if (map.getLayer(`${id}-pt`) || map.getLayer(`${id}-line`) || map.getLayer(`${id}-fill`)) return;
  const color = l.style?.color || '#D7FF3D';
  const src = srcId(l.source || l.key);
  if (!map.getSource(src)) map.addSource(src, { type: 'geojson', data: data.get(l.source || l.key) || { type: 'FeatureCollection', features: [] }, promoteId: 'id' });
  const vis = enabled.has(l.key) && !l.hidden ? 'visible' : 'none';
  const filter = l.asset ? { filter: ['==', ['get', 'asset_group_id'], l.asset_group_id] } : {};
  const stroke = basemap === 'light' ? '#1B1D18' : '#FFFFFF';
  if (l.geometry_type === 'polygon') {
    map.addLayer({ id: `${id}-fill`, type: 'fill', source: src, ...filter, layout: { visibility: vis }, paint: { 'fill-color': color, 'fill-opacity': 0.2 } });
    map.addLayer({ id: `${id}-line`, type: 'line', source: src, ...filter, layout: { visibility: vis }, paint: { 'line-color': color, 'line-width': 1.5 } });
  } else if (l.geometry_type === 'line') {
    map.addLayer({ id: `${id}-line`, type: 'line', source: src, ...filter, layout: { visibility: vis, 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 16, 3] } });
  } else {
    map.addLayer({ id: `${id}-pt`, type: 'circle', source: src, ...filter, layout: { visibility: vis },
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3.5, 16, 6], 'circle-color': color,
        'circle-stroke-color': stroke, 'circle-stroke-width': 1 } });
    map.addLayer({ id: `${id}-label`, type: 'symbol', source: src, ...filter, minzoom: 15, layout: { visibility: vis,
      'text-field': ['get', 'title'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true,
      'text-font': ['Noto Sans Regular'] },
      paint: { 'text-color': '#F2F5EA', 'text-halo-color': '#0B0C0A', 'text-halo-width': 1.4 } });
  }
  for (const sub of ['fill', 'line', 'pt']) {
    const lid = `${id}-${sub}`;
    if (!map.getLayer(lid) || bound.has(lid)) continue;
    bound.add(lid);
    map.on('click', lid, e => {
      const f = e.features?.[0];
      if (f && l.entity) featureHandler(l.entity, f.id ?? f.properties?.id, l.key, e.lngLat, f.properties || {});
    });
    map.on('mouseenter', lid, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', lid, () => { map.getCanvas().style.cursor = ''; });
  }
}

function removeLayer(key) {
  if (!map) return;
  for (const sub of ['fill', 'line', 'pt', 'label']) {
    const lid = `${srcId(key)}-${sub}`;
    if (map.getLayer(lid)) map.removeLayer(lid);
  }
  const s = map.getStyle?.();
  if (map.getSource(srcId(key)) && !s?.layers?.some(x => x.source === srcId(key))) map.removeSource(srcId(key));
}

function setVisibility(key) {
  if (!map || !styleReady) return;
  const vis = enabled.has(key) && !catalog.find(l => l.key === key)?.hidden ? 'visible' : 'none';
  for (const sub of ['fill', 'line', 'pt', 'label']) {
    const lid = `${srcId(key)}-${sub}`;
    if (map.getLayer(lid)) map.setLayoutProperty(lid, 'visibility', vis);
  }
}

function dayWindow() {
  if (!day) return {};
  // Local midnight → next local midnight in the user's time zone.
  const off = d => {
    const s = new Date(d).toLocaleString('en-US', { timeZone: TIME_ZONE, timeZoneName: 'shortOffset' });
    const m = /GMT([+-]\d+)(?::(\d+))?/.exec(s);
    return m ? Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] || 0) : 0;
  };
  const start = new Date(`${day}T00:00:00Z`);
  const from = new Date(start.getTime() - off(start) * 60000);
  const to = new Date(from.getTime() + 24 * 3600 * 1000);
  return { p_from: from.toISOString(), p_to: to.toISOString() };
}

const inflight = new Map();
async function loadLayer(key) {
  if (!map) return;
  let l = catalog.find(x => x.key === key);
  if (!l) return;
  if (l.source) { key = l.source; l = catalog.find(x => x.key === key); if (!l) return; }
  inflight.get(key)?.abort();
  const ctl = new AbortController(); inflight.set(key, ctl);
  const b = map.getBounds();
  const pad = 0.5;   // fetch a margin around the view so small pans don't refetch
  const w = b.getWest(), s = b.getSouth(), e = b.getEast(), n = b.getNorth();
  const dx = (e - w) * pad, dy = (n - s) * pad;
  const args = { p_layer: key, p_bbox: [w - dx, s - dy, e + dx, n + dy], ...(l.time_aware ? dayWindow() : {}) };
  try {
    const fc = l.custom_id
      ? await rpc('custom_layer_geojson', { p_layer: l.custom_id, p_bbox: args.p_bbox }, { signal: ctl.signal })
      : await rpc('layer_geojson', args, { signal: ctl.signal });
    data.set(key, fc || { type: 'FeatureCollection', features: [] });
    map.getSource(srcId(key))?.setData(data.get(key));
    emit();
  } catch (err) {
    if (err.name !== 'AbortError') console.warn('layer', key, err);
  }
}

export function refresh() { for (const key of new Set([...enabled].map(sourceOf))) loadLayer(key); }

export function highlight(geometry) {
  const src = map?.getSource('highlight');
  if (!src) return;
  src.setData({ type: 'FeatureCollection', features: geometry ? [{ type: 'Feature', geometry, properties: {} }] : [] });
}

// Find a loaded feature for a record (used to highlight what the side panel shows).
export function findFeature(entity, id) {
  for (const l of catalog) {
    if (l.entity !== entity) continue;
    const f = data.get(sourceOf(l.key))?.features?.find(x => String(x.id) === String(id));
    if (f) return f;
  }
  return null;
}
