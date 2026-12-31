// Layers: the catalog (public.map_sets), turning layers on and off, symbols and styles, drawing each layer on the map.
import { select, insert, update, remove } from '../api.js';
import { SOURCES, applyLayerSources, BIG_LAYER } from '../sources.js';
import { loadLibraries, groupOfClass, valuesOf } from '../libraries.js';
import { token, tokens } from '../tokens.js';
import { LS_ON, basemap, emit, map, styleReady } from './core.js';
import { loadLayer } from './load.js';
import { addFocusLayers, highlight } from './select.js';
import { addRadar, forgetRadar, initLive } from '../live.js';

// The 8 map layer colours and the selection colour from css/tokens.css (--layer-1…8, --map-select = his accent since Dec 27): readable on light and dark basemaps.
export const PALETTE = tokens(...[1, 2, 3, 4, 5, 6, 7, 8].map(i => `--layer-${i}`));
export const PALETTE_NAMES = ['Blue', 'Red', 'Teal', 'Orange', 'Purple', 'Magenta', 'Ochre', 'Olive'];
export const SYMBOLS = ['circle', 'square', 'triangle', 'diamond', 'star', 'cross', 'plane'];
export const SELECT_COLOR = token('--map-select');   // selection is his accent colour (read again when drawn: the accent can change)
export let catalog = [];                 // layers (map_sets rows of kind layer / work_layer, read into objects)
export let enabled = new Set();
export let knownKeys = null;             // keys seen before, so a new layer starts on
export const data = new Map();           // layer key → FeatureCollection (+ .rows)
export function getCatalog(kind) { return kind ? catalog.filter(l => l.kind === kind) : catalog; }
export function getLayer(key) { return catalog.find(l => l.key === key); }
export function isEnabled(key) { return enabled.has(key); }
export function layerData(key) { return data.get(key); }
export function featuresOf(key) { return data.get(key)?.features; }
// ───────────── catalog (public.map_sets) ─────────────
export function groupFor(d, src, fc) {
  if (d.group) return d.group;
  const byClass = groupOfClass(fc);   // B3: the layer's feature class (Land, Vehicle…)
  if (byClass) return byClass;
  const cls = (d.where || []).find(c => c.field === 'asset_class' && c.op === 'eq');
  if (src?.key === 'assets') return cls?.value || 'Assets';
  return src?.group || 'Other';
}
export function fromRow(r) {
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

export function persist() {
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

// ───────────── symbols (SDF images, so one image takes any colour) ─────────────
export function drawSymbol(name, s = 48) {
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
export function addSymbols() {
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
export const byValue = by => { let v = ['to-number', ['get', by.age ? `${by.field}~age` : by.field], 0]; return by.abs ? ['abs', v] : v; };
export const stepOf = (by, list) => ['step', byValue(by), list[0], ...by.breaks.flatMap((b, i) => [b, list[i + 1] ?? list[list.length - 1]])];
export function colorExpr(style) {
  const by = style.by;
  if (!by) return style.color;
  if (by.mode === 'unique') {
    const pairs = Object.entries(by.values || {}).flatMap(([k, c]) => [k, c]);
    return pairs.length ? ['match', ['to-string', ['get', by.field]], ...pairs, by.other || OTHER_COLOR] : (by.other || OTHER_COLOR);
  }
  return by.breaks?.length ? stepOf(by, by.colors) : by.colors?.[0] || style.color;
}
export const sizeExpr = style => (style.by?.mode === 'graduated' && style.by.sizes && style.by.breaks?.length ? stepOf(style.by, style.by.sizes) : 1);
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
export const srcId = key => `L-${key}`;
export const SUBS = ['raster', 'raster-a', 'raster-b', 'fill', 'line', 'pt', 'label'];   // raster-a / -b: the live radar's two slots
export const clickable = () => catalog.flatMap(l => ['fill', 'line', 'pt'].map(s => `${srcId(l.key)}-${s}`)).filter(id => map.getLayer(id));

export function addAll() {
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
  initLive();   // the live radar's refresh loop (once)
  for (const key of enabled) if (!data.has(key)) loadLayer(key);
}

export const hovered = new Set();
export function addMapLayer(l) {
  if (!l.spatial) return;
  const id = srcId(l.key);
  if (SUBS.some(s => map.getLayer(`${id}-${s}`))) return;
  const vis0 = enabled.has(l.key) ? 'visible' : 'none', rs = SOURCES[l.source];
  if (rs?.raster) {   // an outside service's tiles (XYZ, WMS, ArcGIS MapServer): a picture over the base map, under our features
    if (!map.getSource(id)) map.addSource(id, { type: 'raster', tiles: rs.tiles, tileSize: 256, ...(rs.attribution ? { attribution: rs.attribution } : {}) });
    const under = catalog.map(c => `${srcId(c.key)}-fill`).find(x => map.getLayer(x)) || catalog.map(c => `${srcId(c.key)}-pt`).find(x => map.getLayer(x)) || (map.getLayer('highlight-fill') ? 'highlight-fill' : undefined);
    // the live radar (js/live.js): its own two slots, so a newer scan replaces the picture without a gap
    if (rs.liveKind === 'radar') return addRadar(l, rs, under, Number(l.definition?.style?.opacity ?? 0.85));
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

export function removeMapLayers(key) {
  if (!map || !styleReady) return;
  for (const s of SUBS) { const lid = `${srcId(key)}-${s}`; if (map.getLayer(lid)) map.removeLayer(lid); }
  for (const sid of [srcId(key), `${srcId(key)}-a`, `${srcId(key)}-b`]) if (map.getSource(sid)) map.removeSource(sid);
  forgetRadar(key);
}

export function setVisibility(key) {
  if (!map || !styleReady) return;
  const vis = enabled.has(key) ? 'visible' : 'none';
  for (const s of SUBS) { const lid = `${srcId(key)}-${s}`; if (map.getLayer(lid)) map.setLayoutProperty(lid, 'visibility', vis); }
}
