// AR (Samuel, Dec 21: an AR button on the button panel). Like the AR view in GIS field apps: the rear camera fills the
// screen and the records of the layers that are on float where they are, placed by GPS + compass, with their distance.
// Tap a label to open its record. Works in Safari on iPhone (asks for camera, location and motion), and without a
// camera or compass it still lists what is near, in compass order.
import { h, clear, icon, toast } from '../util.js';
import * as M from '../map.js';
import { routeFor } from '../modules.js';

const RANGES = [[150, '500 ft'], [800, '½ mile'], [3200, '2 miles']];
const FOV = 60;   // degrees across the screen (iPhone main camera in portrait is about 50–65)
const R = 6371008.8, rad = d => (d * Math.PI) / 180, deg = r => (r * 180) / Math.PI;
function distBearing(a, b) {   // [lng, lat] → { d metres, b degrees from north }
  const f1 = rad(a[1]), f2 = rad(b[1]), dl = rad(b[0] - a[0]);
  const x = Math.sin(dl) * Math.cos(f2), y = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  const hav = Math.sin(rad(b[1] - a[1]) / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  return { d: 2 * R * Math.asin(Math.sqrt(hav)), b: (deg(Math.atan2(x, y)) + 360) % 360 };
}
const feetOrMiles = m => (m < 300 ? `${Math.round(m * 3.28084 / 10) * 10} ft` : `${(m / 1609.34).toFixed(m < 1609 ? 2 : 1)} mi`);
const firstCoord = g => { let c = null; const walk = a => { if (c) return; typeof a[0] === 'number' ? (c = a) : a.forEach(walk); }; if (g) walk(g.coordinates); return c; };

let view = null;
export async function openAR(nav) {
  if (view) return;
  // iOS asks for motion only from a tap, before anything is awaited
  let motionAsk = null;
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') motionAsk = DeviceOrientationEvent.requestPermission().catch(() => 'denied');
  let range = 0, heading = null, here = null, stream = null, watch = null;
  const video = h('video.ar-video', { autoplay: true, muted: true, playsinline: true, 'aria-hidden': 'true' });
  video.setAttribute('playsinline', '');
  const labels = h('div.ar-labels');
  const status = h('p.ar-status', { role: 'status' }, 'Finding you…');
  const compass = h('span.ar-compass', { 'aria-hidden': 'true' });
  const rangeBtn = h('button.btn.sm.ar-range', { type: 'button', onClick: () => { range = (range + 1) % RANGES.length; rangeBtn.textContent = `Within ${RANGES[range][1]}`; draw(); } }, `Within ${RANGES[0][1]}`);
  const list = h('ul.ar-list', { 'aria-label': 'Nearby records' });
  const close = () => {
    stream?.getTracks().forEach(t => t.stop());
    if (watch != null) navigator.geolocation.clearWatch(watch);
    removeEventListener('deviceorientationabsolute', onTurn); removeEventListener('deviceorientation', onTurn);
    document.removeEventListener('keydown', onKey, true);
    view?.remove(); view = null;
    document.querySelector('.rail-btn[aria-label^="Augmented"]')?.focus();
  };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  view = h('div.ar-view', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'AR view' }, video, labels,
    h('div.ar-top', h('button.icon-btn.ar-close', { type: 'button', 'aria-label': 'Close AR', onClick: close }, icon('close', 22)), compass, h('span.spacer'), rangeBtn),
    h('div.ar-bottom', status, list));
  document.body.append(view);
  document.addEventListener('keydown', onKey, true);
  view.querySelector('.ar-close').focus();

  function onTurn(e) {
    let hd = null;
    if (typeof e.webkitCompassHeading === 'number') hd = e.webkitCompassHeading;
    else if (e.absolute && typeof e.alpha === 'number') hd = (360 - e.alpha) % 360;
    if (hd == null) return;
    heading = heading == null ? hd : heading + (((hd - heading + 540) % 360) - 180) * 0.25;   // smooth
    heading = (heading + 360) % 360;
    draw();
  }
  const near = () => {
    if (!here) return [];
    const out = [], seen = new Set(), max = RANGES[range][0];
    for (const l of M.getCatalog()) {
      if (!M.isEnabled(l.key) || !l.spatial) continue;
      for (const f of M.featuresOf(l.key) || []) {
        const c = firstCoord(f.geometry), id = f.id ?? f.properties?.id, tag = `${l.entity}:${id}`;
        if (!c || seen.has(tag)) continue;
        const db = distBearing(here, c);
        if (db.d > max) continue;
        seen.add(tag);
        out.push({ ...db, title: f.properties?.title || l.title, layer: l.title, color: l.style.color, entity: l.entity, id });
      }
    }
    return out.sort((a, b) => a.d - b.d).slice(0, 40);
  };
  const open = it => { const r = routeFor(it.entity, it.id); close(); if (r) nav(r); };
  let last = 0;
  function draw() {
    const now = performance.now(); if (now - last < 60) return; last = now;
    const items = near(), W = view.clientWidth, H = view.clientHeight, max = RANGES[range][0];
    compass.textContent = heading == null ? '' : `${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(heading / 45) % 8]} ${Math.round(heading)}°`;
    clear(labels, heading == null ? null : items.map((it, i) => {
      const rel = ((it.b - heading + 540) % 360) - 180;
      if (Math.abs(rel) > FOV / 2 + 5) return null;
      const x = W / 2 + (rel / (FOV / 2)) * (W / 2), y = H * 0.4 + (1 - Math.min(1, it.d / max)) * H * 0.22 + (i % 3) * 22;   // nearer = lower, like the ground
      return h('button.ar-label', { type: 'button', style: { left: `${x}px`, top: `${y}px`, '--c': it.color }, onClick: () => open(it) },
        h('span.ar-name', it.title), h('span.ar-dist', `${feetOrMiles(it.d)} · ${it.layer}`));
    }));
    status.textContent = !here ? 'Finding you…' : !items.length ? `Nothing from the layers that are on within ${RANGES[range][1]}. Turn on layers or widen the range.`
      : heading == null ? `${items.length} nearby. Turn on motion access to place them in the camera; listed nearest first.` : `${items.length} nearby`;
    clear(list, (heading == null ? items : items.slice(0, 6)).map(it => h('li', h('button.ar-row', { type: 'button', onClick: () => open(it) },
      h('span.ar-dot', { 'aria-hidden': 'true', style: { background: it.color } }), h('span.ar-row-name', it.title),
      h('span.ar-row-d', `${feetOrMiles(it.d)} ${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(it.b / 45) % 8]}`)))));
  }

  try {
    stream = await navigator.mediaDevices?.getUserMedia?.({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    if (stream && view) { video.srcObject = stream; await video.play().catch(() => {}); } else view?.classList.add('no-camera');
  } catch { view?.classList.add('no-camera'); }
  if (!view) { stream?.getTracks().forEach(t => t.stop()); return; }
  if (motionAsk && (await motionAsk) !== 'granted' && view) toast('Motion access is off: AR lists what is near instead of placing it');
  if (!view) return;
  addEventListener('deviceorientationabsolute', onTurn); addEventListener('deviceorientation', onTurn);
  if (!navigator.geolocation) { status.textContent = 'Location is not available on this device'; return; }
  watch = navigator.geolocation.watchPosition(p => { here = [p.coords.longitude, p.coords.latitude]; last = 0; draw(); },
    e => { status.textContent = `Could not get your location: ${e.message}`; }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
}
