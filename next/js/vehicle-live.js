// Live car readings, kept free of the page and the network so they can be unit-tested (tests/vehicle_live_data_test.mjs):
// how fresh the feed is, what each reading shows, the one warning line, and drives from the minute history.
import { MI } from './vehicle-data.js';

export const LATE_S = 10, OFFLINE_S = 60, HELD_S = 30;
// feed: { age_s, held_s, readings } from v_vehicle_live · since: seconds since it was fetched.
// The reader repeats its last values when the car's computer stops answering, so "unchanged for a while" counts as not live.
export function liveState(feed, since = 0) {
  if (!feed) return { key: 'none', label: 'Waiting for the car', fresh: false };
  const age = Math.max(0, Number(feed.age_s) + since), rpm = feed.readings?.rpm;
  if (age > OFFLINE_S) return { key: 'offline', label: 'Offline', fresh: false, age };
  if (age > LATE_S) return { key: 'late', label: 'Signal lost', fresh: false, age };
  if (Number(feed.held_s) > HELD_S && rpm !== 0) return { key: 'held', label: 'Readings stopped changing', fresh: false, age };
  if (rpm === 0) return { key: 'parked', label: 'Engine off', fresh: true, age };
  return { key: 'live', label: 'Live', fresh: true, age };
}
export function ago(s) {
  if (s == null) return '';
  if (s < 90) return `${Math.round(s)} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

const n0 = v => Math.round(v).toLocaleString('en-US'), f = c => c * 1.8 + 32;
// every reading the screen knows: [key, label, unit, how to show it]. Missing = null, drawn as a dash, never a made-up value.
export const SHOWN = {
  speed_kmh: ['Speed', 'mph', v => n0(v * 1000 / MI)], rpm: ['Engine speed', 'rpm', n0], fuel_pct: ['Fuel', '%', n0], coolant_c: ['Coolant', '°F', v => n0(f(v))],
  battery_v: ['Battery', 'V', v => v.toFixed(1)], ambient_c: ['Outside', '°F', v => n0(f(v))], throttle_pct: ['Throttle', '%', n0], load_pct: ['Engine load', '%', n0],
  intake_c: ['Intake air', '°F', v => n0(f(v))], oil_c: ['Oil temperature', '°F', v => n0(f(v))], trans_c: ['Transmission temperature', '°F', v => n0(f(v))],
  odometer_km: ['Odometer', 'mi', v => n0(v * 1000 / MI)], tire_fl_psi: ['Tire, front left', 'psi', n0], tire_fr_psi: ['Tire, front right', 'psi', n0],
  tire_rl_psi: ['Tire, rear left', 'psi', n0], tire_rr_psi: ['Tire, rear right', 'psi', n0]
};
export function shown(readings, key) {
  const v = readings?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? SHOWN[key][2](v) : null;
}

// One line, the most serious thing first. Typical limits; the car's own warning lights win.
export function warning(r = {}, fresh = true) {
  if (fresh && r.coolant_c >= 115) return { level: 'bad', text: `Engine is hot: ${n0(f(r.coolant_c))} °F` };
  if (r.mil_on) return { level: 'bad', text: `Check engine light is on${r.dtc_count ? `, ${r.dtc_count} code${r.dtc_count === 1 ? '' : 's'} stored` : ''}` };
  if (fresh && r.rpm > 0 && r.battery_v < 12) return { level: 'bad', text: `Battery is not charging: ${r.battery_v.toFixed(1)} V` };
  if (r.fuel_pct <= 10) return { level: 'warn', text: `Low fuel: ${n0(r.fuel_pct)}%` };
  if (r.rpm === 0 && r.battery_v < 11.8) return { level: 'warn', text: `Battery is low: ${r.battery_v.toFixed(1)} V` };
  return r.mil_on === false ? { level: 'ok', text: 'No warnings' } : { level: 'none', text: 'Check engine light: no reading' };
}

// Minutes with the engine running → drives. More than 5 minutes without a row is the end of one.
export function drivesFromMinutes(rows) {
  const out = []; let d = null;
  for (const m of [...(rows || [])].sort((a, b) => Date.parse(a.minute) - Date.parse(b.minute))) {
    const t = Date.parse(m.minute);
    if (!d || t - d.last > 5 * 60000) out.push(d = { start: t, last: t, meters: 0, topKmh: 0 });
    d.last = t; d.meters += Number(m.distance_m) || 0; d.topKmh = Math.max(d.topKmh, Number(m.speed_max_kmh) || 0);
  }
  return out.map(x => ({ startedAt: new Date(x.start).toISOString(), minutes: (x.last - x.start) / 60000 + 1, meters: x.meters, topKmh: x.topKmh })).filter(x => x.meters >= 100).reverse();
}
