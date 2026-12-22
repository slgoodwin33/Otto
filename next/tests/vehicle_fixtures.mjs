// Made-up cars, fill-ups, drives and a stand-in 3D car for the Vehicle tests (tests only).
import { fixtures } from './harness.mjs';

// A stand-in car, 4.7 m long, front at +Z: body, cabin, headlights, four wheels.
export function carGLB() {
  const parts = [[[1.8, 0.6, 4.7], [0, 0.65, 0], 0], [[1.5, 0.55, 2.3], [0, 1.2, -0.2], 1], [[1.4, 0.15, 0.06], [0, 0.75, 2.36], 2],
    ...[[-0.8, 1.45], [0.8, 1.45], [-0.8, -1.45], [0.8, -1.45]].map(([x, z]) => [[0.25, 0.64, 0.64], [x, 0.32, z], 3])];
  const colors = [[0.05, 0.2, 0.6, 1], [0.15, 0.18, 0.22, 1], [1, 0.95, 0.7, 1], [0.03, 0.03, 0.03, 1]];
  const faces = [[0, 1, 1], [0, 1, -1], [1, 2, 1], [1, 2, -1], [2, 0, 1], [2, 0, -1]];
  const bufs = [], views = [], accessors = [], meshes = []; let off = 0;
  const push = (arr, type, comp, n, extra = {}) => { const b = Buffer.from(arr.buffer); views.push({ buffer: 0, byteOffset: off, byteLength: b.length }); bufs.push(b); off += b.length; accessors.push({ bufferView: views.length - 1, componentType: comp, count: n, type, ...extra }); return accessors.length - 1; };
  for (const [size, at, mat] of parts) {
    const pos = [], nor = [], idx = [];
    for (const [a, b, s] of faces) {
      const c = 3 - a - b, base = pos.length / 3;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [0, 0, 0], n = [0, 0, 0]; p[a] = u; p[b] = v; p[c] = s; n[c] = s; pos.push(...p.map((x, i) => x * size[i] / 2 + at[i])); nor.push(...n); }
      const flip = s * (((b - a + 3) % 3) === 1 ? 1 : -1) < 0;
      idx.push(...(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map(i => i + base));
    }
    const lo = [0, 1, 2].map(i => at[i] - size[i] / 2), hi = [0, 1, 2].map(i => at[i] + size[i] / 2);
    meshes.push({ primitives: [{ attributes: { POSITION: push(new Float32Array(pos), 'VEC3', 5126, 24, { min: lo.map(Math.fround), max: hi.map(Math.fround) }), NORMAL: push(new Float32Array(nor), 'VEC3', 5126, 24) }, indices: push(new Uint32Array(idx), 'SCALAR', 5125, 36), material: mat }] });
  }
  const bin = Buffer.concat(bufs);
  let json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }], nodes: meshes.map((_, mesh) => ({ mesh })), meshes, accessors, bufferViews: views, buffers: [{ byteLength: bin.length }],
    materials: colors.map(c => ({ pbrMetallicRoughness: { baseColorFactor: c, metallicFactor: 0.1, roughnessFactor: 0.5 } })) }));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const u = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  return Buffer.concat([u(0x46546C67, 2, 28 + json.length + bin.length, json.length, 0x4E4F534A), json, u(bin.length, 0x004E4942), bin]);
}

// ───────────── fixtures ─────────────
const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
export const JETTA = fixtures.v_asset_inventory[0];
export const car = (o) => ({ status: 'owned', code: 'AS-00001', plate: null, vin: null, odometer_miles: null, odometer_on: null, place: 'ZZ Home', lat: JETTA.lat, lng: JETTA.lng, ...o });
fixtures.v_assets_vehicles = [car({ id: 1, legacy_vehicle_id: 1, item: 'ZZ Jetta', make: 'ZZ Volkswagen', vehicle_model: 'Jetta', year: 2014, plate: 'ZZ123', odometer_miles: 134000, odometer_on: ago(90) })];
fixtures.asset_vehicles = [{ asset_id: 1 }];
fixtures.vehicles = [];
fixtures.fuel_logs = [[30, 134900, 11, 3400], [15, 135230, 10, 3150], [4, 135560, 11, 3500]].map(([d, odometer_miles, gallons, total_cents], i) =>
  ({ id: i + 1, asset_id: 1, filled_on: ago(d), station: 'ZZ Irving', gallons, total_cents, odometer_miles, full_tank: true, transaction_id: null, asset: { item: 'ZZ Jetta' } })).reverse();
fixtures.transactions.push({ id: 14, code: 'TX-00014', transaction_date: ago(1), merchant: 'ZZ Shell', description: 'fuel', amount_cents: -3025, pending: false, account_id: 1, removed_at: null },
  { id: 15, code: 'TX-00015', transaction_date: ago(4), merchant: 'ZZ Irving', description: 'fuel', amount_cents: -3500, pending: false, account_id: 1, removed_at: null });
fixtures.locations.push({ id: 2, code: 'LO-00002', name: 'ZZ Work', address: null, lat: 42.549, lng: -70.80, radius_m: 100 });
const H = [42.5584, -70.88], W = [42.549, -70.80], pts = [];
const at = (day, min, lat, lon) => { const d = new Date(); d.setDate(d.getDate() - day); d.setHours(8, 0, 0, 0); pts.push({ recorded_at: new Date(+d + min * 60000).toISOString(), lat, lon, speed_kmh: null, accuracy_m: 10 }); };
for (const day of [2, 1]) {
  for (let m = 0; m <= 20; m++) at(day, m, ...H);
  for (let k = 1; k < 24; k++) at(day, 20 + k / 2, H[0] + (W[0] - H[0]) * k / 24, H[1] + (W[1] - H[1]) * k / 24);
  for (let m = 32; m <= 60; m++) at(day, m, ...W);
}
fixtures.location_points = pts;
fixtures.models.push({ id: 10, code: 'MD-00010', asset_id: 1, name: 'ZZ Jetta model', file_path: 'u1/asset-1/zz-jetta.glb', file_bytes: 4096, file_type: 'glb', created_at: '2026-12-17T20:00:00Z', asset: { item: 'ZZ Jetta' } });
fixtures.map_sets.push({ id: 1, code: 'MS-1', kind: 'layer', name: 'ZZ Vehicles', sort: 0, definition: { source: 'assets', where: [{ field: 'asset_class', op: 'eq', value: 'Vehicle' }], style: { color: '#2F80ED', symbol: 'circle', size: 1 } } });

