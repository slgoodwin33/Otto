// Locate: the blue dot that follows him, with the heading cone.
import { flyTo, map } from './core.js';

export let locateMarker = null;
// Locate (Apple Maps style): the blue dot follows him while Otto is open, with a cone pointing where the phone faces (the compass,
// or the GPS course while moving). The compass needs motion permission on iPhone, asked on this tap; without it there is no cone.
export let watchId = null, heading = null, headingFrom = null, turning = false;
export const smooth = (old, hd) => (old == null ? hd : (old + (((hd - old + 540) % 360) - 180) * 0.3 + 360) % 360);
export function setHeading(hd, from) {
  if (from === 'gps' && headingFrom === 'compass') return;   // the compass wins while it reports
  heading = smooth(heading, hd); headingFrom = from;
  if (!locateMarker) return;
  locateMarker.setRotation(heading);
  locateMarker.getElement().classList.add('has-heading');
}
export function onTurn(e) {
  let hd = null;
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) hd = e.webkitCompassHeading;
  else if (e.absolute && typeof e.alpha === 'number') hd = (360 - e.alpha) % 360;
  if (hd != null) setHeading(hd, 'compass');
}
export function startCompass() {
  if (turning || typeof window === 'undefined') return;
  const go = () => { turning = true; addEventListener('deviceorientationabsolute', onTurn); addEventListener('deviceorientation', onTurn); };
  const D = window.DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') D.requestPermission().then(s => { if (s === 'granted') go(); }).catch(() => {});
  else go();
}
export function stopFollowing() {
  if (watchId != null) navigator.geolocation?.clearWatch(watchId);
  watchId = null;
  if (turning) { removeEventListener('deviceorientationabsolute', onTurn); removeEventListener('deviceorientation', onTurn); turning = false; }
}
export function placeMe(pos) {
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
