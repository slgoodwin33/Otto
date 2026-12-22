// A car on the map: its dot swaps to its 3D model up close, and a tap on the model opens the Vehicle page (Samuel, Dec 21).
// This sits beside map.js and only uses its public functions, so the map itself is unchanged. The model is a <model-viewer>
// inside a normal map marker: no second 3D library, and the marker is a real button (tap, keyboard, screen reader).
// The dot is hidden only once the model has loaded; with no model, or if loading fails, the dot simply stays.
import { h } from '../util.js';
import { select } from '../api.js';
import * as M from '../map.js';
import { loadLib, modelUrl } from './viewer3d.js';
import { pickVehicle } from './vehicle.js';

export const SWAP_ZOOM = 17;
const MIN_PX = 96, MAX_PX = 340;      // never too small to see or tap; true to size from about zoom 20
const CAR_M = 4.7;                    // length used when a model has no real-world size
const FLAT_TILT = 40;                 // on the flat map, tilt the car a little so it reads as a car, not a roof
const FRAME = 1.35;                   // room around the car inside its box

const cars = new Map();               // asset id → { marker, el, viewer, lng, lat, meters, ready, name }
let shown = null;                     // asset id shown because "Show on map" asked for it, whatever layers are on
let models = null, modelsAt = 0;
let hiddenKey = '';

export function mountVehicleMap(nav) {
  const map = M.getMap();
  if (!map) return;
  const update = () => refresh(map, nav);
  map.on('zoomend', update);
  map.on('move', () => { for (const c of cars.values()) fit(map, c); });
  map.on('style.load', () => { hiddenKey = ''; update(); });   // a new basemap draws the dots again
  M.onLayersChange(() => { hiddenKey = ''; update(); });       // layers can be redrawn without their filter
  update();
}

// Vehicle page › Show on map
export function showVehicle(v) {
  shown = String(v.id);
  models = null;                       // a model added a moment ago
  location.hash = '#/map/layers';
  setTimeout(() => { const map = M.getMap(); map?.resize(); M.flyTo(v.lng, v.lat, 19); map?.once('moveend', () => map.fire('zoomend')); }, 120);
}

async function loadModels() {
  if (models && Date.now() - modelsAt < 60000) return models;
  const [{ data: rows }, { data: vehicles }] = await Promise.all([
    select('models', { select: 'id,name,file_path,asset_id', asset_id: 'not.is.null', order: 'id.asc' }),
    select('v_assets_vehicles', { select: 'id,item,lat,lng' })]);
  const byAsset = new Map((rows || []).map(m => [String(m.asset_id), m]));
  models = new Map((vehicles || []).filter(v => byAsset.has(String(v.id))).map(v => [String(v.id), { ...v, model: byAsset.get(String(v.id)) }]));
  modelsAt = Date.now();
  return models;
}

const assetLayers = () => M.getCatalog().filter(l => l.assetLayer && M.isEnabled(l.key));

let seq = 0;
async function refresh(map, nav) {
  const mine = ++seq;
  if (map.getZoom() < SWAP_ZOOM) { for (const id of [...cars.keys()]) drop(id); hideDots(map); return; }
  const layers = assetLayers();
  if (!layers.length && !shown) { for (const id of [...cars.keys()]) drop(id); return; }
  let withModel;
  try { withModel = await loadModels(); } catch { return; }   // offline: keep the dots
  if (mine !== seq) return;
  const want = new Map();
  const others = [];                   // other things standing on the same spot must stay tappable
  for (const l of layers) for (const f of M.featuresOf(l.key) || []) {
    if (withModel.has(String(f.id))) want.set(String(f.id), f.geometry.coordinates); else others.push(f.geometry.coordinates);
  }
  const s = shown && withModel.get(shown);
  if (s?.lat != null && !want.has(shown)) want.set(shown, [Number(s.lng), Number(s.lat)]);
  for (const id of [...cars.keys()]) if (!want.has(id)) drop(id);
  for (const [id, [lng, lat]] of want) {
    const stacked = others.some(c => Math.abs(c[0] - lng) < 2e-5 && Math.abs(c[1] - lat) < 2e-5);
    const c = cars.get(id) || add(map, id, withModel.get(id), nav);
    c.stacked = stacked;
    if (c.lng !== lng || c.lat !== lat) { c.lng = lng; c.lat = lat; c.marker.setLngLat([lng, lat]).addTo(map); }
    fit(map, c);
  }
  hideDots(map);
}

function add(map, id, v, nav) {
  const el = h('button.car-marker', { type: 'button', 'aria-label': `Open ${v.item} in Vehicle`, hidden: true,
    onClick: e => { e.stopPropagation(); pickVehicle(id); nav('#/vehicle/overview'); } });   // stopPropagation: no popup for what lies underneath
  const c = { el, viewer: null, ready: false, meters: CAR_M, name: v.item, marker: new maplibregl.Marker({ element: el, anchor: 'center' }) };
  cars.set(id, c);
  Promise.all([modelUrl(v.model), loadLib()]).then(([src]) => {
    if (cars.get(id) !== c) return;
    const mv = document.createElement('model-viewer');
    Object.entries({ src, alt: `3D model of ${v.item}`, 'interaction-prompt': 'none', 'environment-image': 'neutral', 'shadow-intensity': '1', loading: 'eager',
      'min-camera-orbit': '-Infinity 0deg auto', 'max-camera-orbit': 'Infinity 90deg auto', 'field-of-view': '25deg', 'interpolation-decay': '1' })
      .forEach(([k, val]) => mv.setAttribute(k, val));
    c.viewer = mv;
    mv.addEventListener('load', () => {
      if (cars.get(id) !== c) return;
      const d = mv.getDimensions?.(), len = d ? Math.max(d.x, d.z) : 0;
      if (len > 2 && len < 12) c.meters = len;   // the file is in real metres
      c.ready = true;
      fit(map, c); hideDots(map);
    });
    mv.addEventListener('error', () => { if (cars.get(id) === c) { c.el.hidden = true; c.ready = false; hideDots(map); } });
    // model-viewer loads only what it can see: lay the marker out (unseen) while the model loads
    el.hidden = false; el.classList.add('loading');
    el.append(mv);
    fit(map, c);
  }).catch(e => console.warn('car model', e));   // the dot stays
  return c;
}

function drop(id) { cars.get(id)?.marker.remove(); cars.delete(id); }

// Size from the ground scale, seen from the same side and tilt as the map.
function fit(map, c) {
  if (!c.viewer) return;
  c.el.classList.toggle('loading', !c.ready);
  const metersPerPx = 40075016.686 * Math.cos(c.lat * Math.PI / 180) / (512 * 2 ** map.getZoom());
  const px = Math.round(Math.min(MAX_PX, Math.max(MIN_PX, c.meters / metersPerPx * FRAME)));
  if (c.px !== px) { c.px = px; c.el.style.width = c.el.style.height = `${px}px`; }
  c.marker.setOffset([0, c.stacked ? -Math.round(px / 2 + 10) : 0]);
  const pitch = map.getPitch(), orbit = `${Math.round(-map.getBearing())}deg ${Math.round(pitch > 5 ? pitch : FLAT_TILT)}deg auto`;
  if (c.orbit !== orbit) { c.orbit = orbit; c.viewer.cameraOrbit = orbit; if (c.ready) c.viewer.jumpCameraToGoal?.(); }
}

// Take the dots (and their labels) of cars whose model is showing off the asset layers; put them back otherwise.
function hideDots(map) {
  const ids = [...cars].filter(([, c]) => c.ready).map(([id]) => Number(id)).sort((a, b) => a - b);
  const key = JSON.stringify(ids);
  if (key === hiddenKey) return;
  let all = true;
  for (const l of M.getCatalog()) {
    if (!l.assetLayer) continue;
    for (const s of ['pt', 'label']) {
      const lid = `L-${l.key}-${s}`;
      if (map.getLayer(lid)) map.setFilter(lid, ids.length ? ['!', ['in', ['get', 'id'], ['literal', ids]]] : null); else all = false;
    }
  }
  if (all) hiddenKey = key;
}
