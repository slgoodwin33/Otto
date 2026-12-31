// Taps on the map, the highlight and focus of a feature, stacked points, finding a feature.
import { SOURCES } from '../sources.js';
import { token } from '../tokens.js';
import { eachCoord, featureHandler, map, viewPadding } from './core.js';
import { catalog, clickable, data, enabled, getLayer } from './layers.js';
import { liveHits } from '../live.js';

// Every feature under the tap (several layers, stacked points): the popup pages through them.
// while a shape is being edited (js/ui/edit-shape.js), taps on the map belong to the editor, not to the popups
export let editingShape = false;
export function setEditing(on) { editingShape = !!on; }
export function onClick(e) {
  if (editingShape) return;
  const ids = clickable();
  const pad = 6;
  const hits = ids.length ? map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: ids }) : [];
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
  // live layers that are on (radar, warnings, snow depth: js/live.js) add a page each, after the features (TD-00203)
  out.push(...liveHits(e.lngLat, { alone: !out.length }));
  if (out.length) featureHandler(out, e.lngLat);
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
export const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const empty = () => ({ type: 'FeatureCollection', features: [] });
export function addFocusLayers() {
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
export let anim = 0;
export const animate = (ms, step, done) => {
  const id = ++anim, t0 = performance.now();
  if (reduced()) { step(1); done?.(); return; }
  // a frame can carry a time just before the start: t is kept between 0 and 1
  const tick = now => { if (id !== anim || !map) return; const t = Math.max(0, Math.min(1, (now - t0) / ms)); step(t); if (t < 1) requestAnimationFrame(tick); else done?.(); };
  requestAnimationFrame(tick);
};
export const ease = t => 1 - (1 - t) ** 3;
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
  if (hit.live) return focusFeature(hit.geometry);   // a live layer's page: the spot that was asked about
  const l = getLayer(hit.layerKey);
  const f = data.get(hit.layerKey)?.features?.find(x => String(x.id) === String(hit.id) || String(x.properties?.id) === String(hit.id));
  if (!f?.geometry) return;
  const col = l?.style?.by ? null : l?.style?.color;
  focusFeature(f.geometry, { color: col || f.properties?.color });
}
// points of the layers that are on that share a spot (about a metre): a bubble with how many
export function drawStacks() {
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
