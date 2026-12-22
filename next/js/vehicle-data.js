// Vehicle calculations, kept free of the page and the network so they can be unit-tested (tests/vehicle_data_test.mjs):
// drives found in phone location points, fuel economy, service status, tire status.

const RAD = Math.PI / 180;
export function metersBetween(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(s)));
}
export const MI = 1609.344;

// ───────────── drives ─────────────
// Same idea as Traccar's trip report: staying inside a small circle for a few minutes is a stop; what lies between two
// stops is a trip. A trip counts as a drive when it is long and fast enough not to be a walk or a bike ride.
const STOP_RADIUS_M = 150, STOP_MIN = 5, GAP_MIN = 20, DRIVE_MIN_M = 800, DRIVE_MIN_KMH = 30, MAX_ACCURACY_M = 100;

export function detectDrives(points, places = []) {
  const pts = (points || [])
    .map(p => ({ t: Date.parse(p.recorded_at), lat: Number(p.lat), lon: Number(p.lon), kmh: p.speed_kmh == null ? null : Number(p.speed_kmh), acc: p.accuracy_m }))
    .filter(p => Number.isFinite(p.t) && Number.isFinite(p.lat) && Number.isFinite(p.lon) && !(p.acc > MAX_ACCURACY_M))
    .sort((a, b) => a.t - b.t);
  const legs = [];
  let cur = pts.length ? [pts[0]] : [];
  const close = () => { if (cur.length > 1) legs.push(cur); };
  for (let i = 0; i < pts.length - 1;) {
    let j = i;
    while (j + 1 < pts.length && metersBetween(pts[i], pts[j + 1]) < STOP_RADIUS_M) j++;
    if (pts[j].t - pts[i].t >= STOP_MIN * 60000) { close(); cur = [pts[j]]; i = j; if (j === pts.length - 1) break; }
    // the phone went quiet while moving: the route in between is unknown, so it is not counted
    if (pts[i + 1].t - pts[i].t > GAP_MIN * 60000) { close(); cur = [pts[i + 1]]; } else cur.push(pts[i + 1]);
    i++;
  }
  close();
  return legs.map(leg => toDrive(leg, places)).filter(d => d.meters >= DRIVE_MIN_M && d.topKmh >= DRIVE_MIN_KMH);
}

function toDrive(leg, places) {
  let meters = 0;
  const speeds = [];
  for (let i = 1; i < leg.length; i++) {
    const m = metersBetween(leg[i - 1], leg[i]), hours = (leg[i].t - leg[i - 1].t) / 3600000;
    meters += m;
    const kmh = leg[i].kmh ?? (hours > 0 ? m / 1000 / hours : null);
    if (kmh != null) speeds.push(kmh);
  }
  speeds.sort((a, b) => a - b);
  const a = leg[0], b = leg[leg.length - 1];
  return {
    startedAt: new Date(a.t).toISOString(), endedAt: new Date(b.t).toISOString(), minutes: Math.round((b.t - a.t) / 60000), meters: Math.round(meters),
    topKmh: speeds[Math.floor((speeds.length - 1) * 0.95)] ?? 0,   // one wild GPS reading should not set the top speed
    start: { lat: a.lat, lon: a.lon, place: placeAt(a, places) }, end: { lat: b.lat, lon: b.lon, place: placeAt(b, places) }
  };
}
function placeAt(p, places) {
  let best = null, bestM = Infinity;
  for (const l of places) {
    if (l.lat == null || l.lng == null) continue;
    const m = metersBetween(p, { lat: Number(l.lat), lon: Number(l.lng) });
    if (m <= Math.max(Number(l.radius_m) || 0, STOP_RADIUS_M) && m < bestM) { best = l; bestM = m; }
  }
  return best ? { id: best.id, name: best.name } : null;
}

// ───────────── fuel ─────────────
// Miles per gallon needs two full tanks: miles since the last full fill-up ÷ every gallon bought since then
// (a part fill-up in between counts towards the next full one).
export function fuelEconomy(logs) {
  const rows = (logs || []).filter(x => x.odometer_miles != null).sort((a, b) => a.odometer_miles - b.odometer_miles || String(a.filled_on).localeCompare(String(b.filled_on)));
  const byId = new Map();
  let from = null, gallons = 0, known = true, miles = 0, used = 0;
  for (const x of rows) {
    if (from) { if (x.gallons == null) known = false; else gallons += Number(x.gallons); }
    if (!x.full_tank) continue;
    if (from && known && gallons > 0 && x.odometer_miles > from.odometer_miles) {
      const mi = x.odometer_miles - from.odometer_miles;
      byId.set(x.id, mi / gallons); miles += mi; used += gallons;
    }
    from = x; gallons = 0; known = true;
  }
  return { byId, average: used ? miles / used : null };
}

// Latest odometer: the highest reading across the car's own record, fill-ups and services.
export function latestOdometer(vehicle, fuel = [], services = []) {
  return [{ miles: vehicle?.odometer_miles, on: vehicle?.odometer_on }, ...fuel.map(x => ({ miles: x.odometer_miles, on: x.filled_on })),
    ...services.map(x => ({ miles: x.odometer_miles, on: x.service_on }))]
    .filter(x => x.miles != null).map(x => ({ miles: Number(x.miles), on: x.on || null })).sort((a, b) => b.miles - a.miles)[0] || null;
}

// ───────────── service ─────────────
// Typical intervals (the old Car screen's rules). A next-due date or mileage written on the service itself wins.
export const SERVICE_RULES = {
  oil: { label: 'Oil change', miles: 10000, months: 12, also: ['oil_change'] }, rotation: { label: 'Tire rotation', miles: 7500, months: 6, also: ['tire_rotation'] },
  tires: { label: 'Tires', miles: 50000, months: 72 }, brakes: { label: 'Brakes', miles: 30000, months: 24 }, battery: { label: 'Battery', months: 48 },
  wipers: { label: 'Wipers', months: 12 }, filter: { label: 'Air filter', miles: 15000, months: 12 }, inspection: { label: 'Inspection', months: 12 }
};
export const SERVICE_KINDS = ['oil', 'tires', 'rotation', 'brakes', 'battery', 'wipers', 'filter', 'inspection', 'registration', 'repair', 'wash', 'other'];

const addMonths = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10); };
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const RANK = { over: 0, soon: 1, none: 2, ok: 3 };
export function serviceStatus(services, odometer, today) {
  return Object.entries(SERVICE_RULES).map(([kind, rule]) => {
    const last = (services || []).filter(s => (s.kind === kind || rule.also?.includes(s.kind)) && s.service_on).sort((a, b) => b.service_on.localeCompare(a.service_on))[0];
    if (!last) return { kind, label: rule.label, state: 'none', last: null };
    const dueOn = last.next_due_on || addMonths(last.service_on, rule.months);
    const dueMiles = last.next_due_miles ?? (rule.miles && last.odometer_miles != null ? last.odometer_miles + rule.miles : null);
    const days = dayDiff(dueOn, today), milesLeft = dueMiles != null && odometer != null ? dueMiles - odometer : null;
    const state = days < 0 || (milesLeft != null && milesLeft <= 0) ? 'over' : days <= 30 || (milesLeft != null && milesLeft <= 500) ? 'soon' : 'ok';
    return { kind, label: rule.label, state, last, dueOn, dueMiles, days, milesLeft };
  }).sort((a, b) => RANK[a.state] - RANK[b.state]);
}

// ───────────── tires ─────────────
export const TIRES = [['fl', 'Front left'], ['fr', 'Front right'], ['rl', 'Rear left'], ['rr', 'Rear right']];
// Low = 10% or more under the door-jamb pressure; very low = 25% or more, where US cars must light the warning lamp (FMVSS 138).
export function tireState(psi, target) {
  if (psi == null) return 'none';
  if (!target) return 'unknown';
  const r = Number(psi) / Number(target);
  return r <= 0.75 ? 'bad' : r <= 0.9 ? 'low' : r >= 1.15 ? 'high' : 'ok';
}
