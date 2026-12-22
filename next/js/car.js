// The car on the map (Samuel, Dec 21): every vehicle with a location is a car icon; zoomed in close (17+) the icon
// turns into the vehicle's own 3D model (its .glb in the `models` bucket) standing on the ground (on the terrain in 3D).
// Tap the car (icon or model) to open it: Vehicle › Overview with that car picked (js/ui/vehicle.js), or its asset record
// if there were no Vehicle module. The Vehicle page's "Show on map" comes back here through showVehicle().
// The vehicle's spot is its asset location (v_asset_inventory lat / lng: pinned or from a source); a live GPS feed can
// write there later without changing this file.
// The car is drawn into the map canvas (not an HTML marker), so a click on a stack of points there still opens the popup.
import { select, downloadBlob } from './api.js';
import { MODULES } from './modules.js';
import { token } from './tokens.js';
import { pickVehicle } from './ui/vehicle.js';

const SRC = 'otto-cars', ICON = 'otto-car-icon', LAYER = 'otto-cars-icon', MODEL_LAYER = 'otto-car-model';
const MODEL_ZOOM = 17;
const THREE_URL = 'three';   // the import map in index.html (GLTFLoader imports 'three' too)
const LOADER_URL = 'https://unpkg.com/three@0.170.0/examples/jsm/loaders/GLTFLoader.js';

let map = null, nav = null, cars = [], model = null, modelCar = null, loading = null;

export function initCars(m, navigate, onStyle) {
  map = m; nav = navigate;
  onStyle(addLayers);
  map.on('zoom', swap);
  map.on('click', onClick);
  map.on('mouseenter', LAYER, () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', LAYER, () => { map.getCanvas().style.cursor = ''; });
}

// (Re)load the vehicles: on start, on sign-in and when a record changes.
export async function loadCars() {
  if (!map) return;
  try {
    const { data } = await select('v_asset_inventory', { select: 'id,code,item,lat,lng', asset_class: 'eq.Vehicle', lat: 'not.is.null', order: 'id.asc' });
    cars = (data || []).map(r => ({ id: r.id, name: r.item, lng: Number(r.lng), lat: Number(r.lat) })).filter(c => isFinite(c.lng) && isFinite(c.lat));
  } catch { cars = []; }
  setData();
  // the first vehicle with a model gets drawn in 3D up close
  modelCar = null; model = null;
  if (!cars.length) return swap();
  try {
    const { data } = await select('models', { select: 'id,asset_id,file_path', asset_id: `in.(${cars.map(c => c.id).join(',')})`, order: 'id.desc' });
    const m = (data || []).find(x => /\.glb$/i.test(x.file_path));
    if (m) modelCar = { ...cars.find(c => c.id === m.asset_id), file_path: m.file_path };
  } catch { /* no models: the icon stays at every zoom */ }
  swap();
}

function setData() {
  map?.getSource(SRC)?.setData({ type: 'FeatureCollection', features: cars.map(c => ({ type: 'Feature', id: c.id,
    properties: { id: c.id, name: c.name }, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } })) });
}

function addLayers() {
  if (!map.hasImage(ICON)) map.addImage(ICON, drawIcon(), { pixelRatio: 2 });
  if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  if (!map.getLayer(LAYER)) map.addLayer({ id: LAYER, type: 'symbol', source: SRC,
    layout: { 'icon-image': ICON, 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 16, 1] } });
  if (!map.getLayer(MODEL_LAYER)) map.addLayer(modelLayer());
  setData(); swap();
}

const close = () => map && modelCar && map.getZoom() >= MODEL_ZOOM;
function swap() {
  if (!map?.getLayer(LAYER)) return;
  const up = close() && model;
  map.setFilter(LAYER, up ? ['!=', ['get', 'id'], modelCar.id] : null);
  if (close() && !model) loadModel();
  map.triggerRepaint();
}

// A car in a dark disc with a white ring (--car-icon-bg / -fg): reads on every basemap.
function drawIcon() {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d'), bg = token('--car-icon-bg'), fg = token('--car-icon-fg');
  g.beginPath(); g.arc(s / 2, s / 2, 28, 0, Math.PI * 2); g.fillStyle = bg; g.fill();
  g.lineWidth = 4; g.strokeStyle = fg; g.stroke();
  g.fillStyle = fg;
  g.beginPath();   // side view: body, cabin, wheels
  g.moveTo(14, 38); g.lineTo(14, 32); g.quadraticCurveTo(15, 29, 19, 28.5); g.lineTo(23, 22); g.quadraticCurveTo(25, 20, 28, 20);
  g.lineTo(39, 20); g.quadraticCurveTo(42, 20, 44, 22.5); g.lineTo(48, 28.5); g.quadraticCurveTo(51, 29.5, 51, 33); g.lineTo(51, 38); g.closePath(); g.fill();
  g.fillStyle = bg;
  g.beginPath(); g.moveTo(25.5, 27.5); g.lineTo(28, 23); g.lineTo(32, 23); g.lineTo(32, 27.5); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(34.5, 27.5); g.lineTo(34.5, 23); g.lineTo(39.5, 23); g.lineTo(42.5, 27.5); g.closePath(); g.fill();
  for (const x of [22, 43]) { g.beginPath(); g.arc(x, 38.5, 5, 0, Math.PI * 2); g.fillStyle = bg; g.fill(); g.beginPath(); g.arc(x, 38.5, 3, 0, Math.PI * 2); g.fillStyle = fg; g.fill(); }
  return g.getImageData(0, 0, s, s);
}

// ───────────── the 3D model (three.js in a MapLibre custom layer) ─────────────
let THREE = null, scene = null, camera = null, renderer = null;
function loadModel() {
  if (loading || !modelCar) return loading;
  const car = modelCar;
  loading = (async () => {
    try {
      const [three, { GLTFLoader }, blob] = await Promise.all([import(THREE_URL), import(LOADER_URL), downloadBlob('models', car.file_path)]);
      THREE = three;
      const url = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: 'model/gltf-binary' }));
      const gltf = await new GLTFLoader().loadAsync(url);
      URL.revokeObjectURL(url);
      if (modelCar !== car) return;
      // real size: the model's units are metres; anything odd is scaled to a 4.6 m car
      const box = new THREE.Box3().setFromObject(gltf.scene), size = box.getSize(new THREE.Vector3());
      const long = Math.max(size.x, size.z);
      const k = long > 2 && long < 8 ? 1 : 4.6 / (long || 1);
      gltf.scene.scale.setScalar(k);
      gltf.scene.position.set(-(box.min.x + size.x / 2) * k, -box.min.y * k, -(box.min.z + size.z / 2) * k);   // centre on the spot, wheels on the ground
      model = gltf.scene;
      scene?.add(model);
      swap();
    } catch (e) { console.warn('car model', e); }
    finally { loading = null; }
  })();
  return loading;
}

function modelLayer() {
  return {
    id: MODEL_LAYER, type: 'custom', renderingMode: '3d',
    onAdd(m, gl) {
      if (!THREE) return;   // three.js arrives with the first model; render() sets it up then
      setup(m, gl);
    },
    onRemove() { renderer?.dispose(); renderer = null; scene = null; },
    render(gl, args) {
      if (!model || !close()) return;
      if (!renderer) setup(map, gl);
      const ll = [modelCar.lng, modelCar.lat];
      const alt = map.getTerrain() ? (map.queryTerrainElevation(ll) || 0) : 0;
      const mc = maplibregl.MercatorCoordinate.fromLngLat(ll, alt);
      const s = mc.meterInMercatorCoordinateUnits();
      const l = new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z)
        .scale(new THREE.Vector3(s, -s, s))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      const matrix = args?.defaultProjectionData?.mainMatrix || args;
      camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(l);
      renderer.resetState();
      renderer.render(scene, camera);
    }
  };
}
function setup(m, gl) {
  scene = new THREE.Scene();
  camera = new THREE.Camera();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(30, 80, 40); scene.add(sun);
  if (model) scene.add(model);
  renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
  renderer.autoClear = false;
}

// ───────────── tap ─────────────
function onClick(e) {
  if (!cars.length) return;
  const pad = 8, box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
  const own = map.getStyle().layers.filter(l => l.id.startsWith('L-')).map(l => l.id);
  if (own.length && map.queryRenderedFeatures(box, { layers: own }).length) return;   // a layer's point is here: its popup wins
  let car = null;
  const hit = map.getLayer(LAYER) && map.queryRenderedFeatures(box, { layers: [LAYER] })[0];
  if (hit) car = cars.find(c => c.id === Number(hit.properties.id));
  else if (model && close()) {   // the model: within about half a car length of its spot
    const p = map.project([modelCar.lng, modelCar.lat]);
    const pxPerMetre = maplibregl.MercatorCoordinate.fromLngLat([modelCar.lng, modelCar.lat]).meterInMercatorCoordinateUnits() * 512 * 2 ** map.getZoom();
    const r = Math.max(24, 2.4 * pxPerMetre);
    if (Math.hypot(e.point.x - p.x, e.point.y - p.y) <= r) car = modelCar;
  }
  if (car) openVehicle(car);
}

export function openVehicle(car) {
  const vehicle = MODULES.find(m => m.key === 'vehicle');
  if (vehicle) pickVehicle(car.id);
  nav(vehicle ? `#/vehicle/${vehicle.pages[0].key}` : `#/map/layers/asset:${car.id}`);
}

// Vehicle page › Show on map: go to the map and fly in close enough (zoom 19) for the 3D model. Reloads the cars first,
// so a location or model added a moment ago shows.
export function showVehicle(v) {
  location.hash = '#/map/layers';
  loadCars();
  setTimeout(() => { map?.resize(); map?.flyTo({ center: [Number(v.lng), Number(v.lat)], zoom: 19 }); }, 120);
}

// tests
export const _cars = () => ({ cars, modelCar: modelCar && { id: modelCar.id }, modelLoaded: !!model });
