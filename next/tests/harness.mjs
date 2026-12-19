// Browser harness for the new Otto app.
// - serves next/ from a local static server
// - unpkg MapLibre → tests/.cache (run tests/setup.sh once); basemap styles → blank offline style
// - Supabase auth / REST / RPC → an in-memory fake built from fixtures below (fake data, tests only)
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const cache = path.join(here, '.cache');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

export function serve(port = 8765) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(port, () => r(server)));
}

// ───────────── fake data (tests only) ─────────────
const P = (id, code, name, kind, lat, lng) => ({ id, code, name, kind, address: `${id} Test St`, lat, lng, radius_m: 100, archived_at: null });
const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
export const fixtures = {
  map_layers: [
    { key: 'track', title: 'Route', group_name: 'Your day', module: 'map', geometry_type: 'line', entity: null, style: { color: '#D7FF3D' }, default_visible: true, time_aware: true, sort: 10 },
    { key: 'visits', title: 'Stops', group_name: 'Your day', module: 'map', geometry_type: 'point', entity: 'visit', style: { color: '#F2F5EA' }, default_visible: true, time_aware: true, sort: 20 },
    { key: 'spending', title: 'Purchases', group_name: 'Money', module: 'money', geometry_type: 'point', entity: 'transaction', style: { color: '#EF7A52' }, default_visible: false, time_aware: true, sort: 30 },
    { key: 'places', title: 'Saved places', group_name: 'Places & people', module: 'places', geometry_type: 'point', entity: 'place', style: { color: '#8FB4E8' }, default_visible: true, time_aware: false, sort: 40 },
    { key: 'zones', title: 'Zones', group_name: 'Places & people', module: 'places', geometry_type: 'polygon', entity: 'zone', style: { color: '#8FB4E8' }, default_visible: false, time_aware: false, sort: 60 },
    { key: 'things', title: 'Things', group_name: 'Things', module: 'things', geometry_type: 'point', entity: 'thing', style: { color: '#E9B35C' }, default_visible: false, time_aware: false, sort: 70 }
  ],
  places: [P(1, 'PL-00001', 'ZZ Home', 'home', 42.5584, -70.8800), P(2, 'PL-00002', 'ZZ Work', 'work', 42.5490, -70.8770), P(3, 'PL-00003', 'ZZ Market', 'store', 42.5700, -70.8950)],
  transactions: [
    { id: 11, code: 'TX-00011', posted_on: '2026-12-14', merchant: 'ZZ Market Basket', description: 'groceries', amount_cents: -4250, pending: false, account_id: 1, category: { name: 'Groceries' }, account: { name: 'ZZ Checking' }, lat: 42.57, lng: -70.895, place: { name: 'ZZ Market' } },
    { id: 12, code: 'TX-00012', posted_on: '2026-12-13', merchant: 'ZZ Coffee', description: 'coffee', amount_cents: -575, pending: true, account_id: 2, category: { name: 'Dining' }, account: { name: 'ZZ Card' }, lat: null, lng: null },
    { id: 13, code: 'TX-00013', posted_on: '2026-12-12', merchant: null, description: 'ZZ Paycheck', amount_cents: 82525, pending: false, account_id: 1, category: { name: 'Income' }, account: { name: 'ZZ Checking' } }
  ],
  v_accounts: [
    { id: 1, code: 'AC-00001', name: 'ZZ Checking', institution: 'ZZ Bank', type: 'checking', mask: '1234', balance_cents: 123456, balance_at: '2026-12-15T12:00:00Z', status: 'open' },
    { id: 2, code: 'AC-00002', name: 'ZZ Card', institution: 'ZZ Bank', type: 'credit', mask: '9876', balance_cents: -64577, balance_at: '2026-12-15T12:00:00Z', status: 'open' }
  ],
  accounts: [{ id: 1, name: 'ZZ Checking' }, { id: 2, name: 'ZZ Card' }],
  balance_snapshots: [
    { account_id: 1, captured_on: ago(95), balance_cents: 90000 }, { account_id: 2, captured_on: ago(95), balance_cents: -30000 },
    { account_id: 1, captured_on: ago(64), balance_cents: 100000 }, { account_id: 2, captured_on: ago(64), balance_cents: -45000 },
    { account_id: 1, captured_on: ago(33), balance_cents: 110000 }, { account_id: 2, captured_on: ago(33), balance_cents: -50000 },
    { account_id: 1, captured_on: ago(3), balance_cents: 123456 }, { account_id: 2, captured_on: ago(3), balance_cents: -64577 }],
  tasks: [{ id: 5, code: 'T-00005', title: 'ZZ Restring guitar', status: 'open', priority: 2, due_on: '2026-12-18', thing_id: 7,
    fields: { strings: 'Ernie Ball 10s', cost: 899 },
    activity: { name: 'ZZ Restring', area: { name: 'ZZ Errands' }, layout: { sections: [
      { title: 'Parts', fields: [{ key: 'strings', label: 'Strings', type: 'text' }, { key: 'cost', label: 'Cost', type: 'money' }] },
      { title: 'Check', fields: [{ key: 'tuned', label: 'Tuned after', type: 'bool' }] }] } },
    project: { title: 'ZZ Apartment' }, place: { name: 'ZZ Market' }, thing: { name: 'ZZ Guitar' } }],
  activities: [{ id: 3, code: 'AC-00003', name: 'ZZ Restring', description: 'New strings', area: { name: 'ZZ Errands' }, asset_type: { name: 'ZZ Electric guitar' },
    layout: { sections: [{ title: 'Parts', fields: [{ key: 'strings', label: 'Strings', type: 'text' }, { key: 'cost', label: 'Cost', type: 'money' }] }] } }],
  v_assets: [{ id: 7, code: 'TH-00007', name: 'ZZ Guitar', asset_group: 'ZZ Instruments', asset_type: 'ZZ Electric guitar', brand: 'ZZ', model: 'Strat', status: 'owned', estimated_value_cents: 90000, place_name: 'ZZ Home' }],
  things: [{ id: 7, code: 'TH-00007', name: 'ZZ Guitar', brand: 'ZZ', model: 'Strat', status: 'owned', estimated_value_cents: 90000, place: { name: 'ZZ Home' },
    attributes: { body_wood: 'Alder' },
    asset_type: { name: 'ZZ Electric guitar', group: { name: 'ZZ Instruments' }, layout: { sections: [{ title: 'Specs', fields: [
      { key: 'body_wood', label: 'Body wood', type: 'text' }, { key: 'frets', label: 'Frets', type: 'number' }] }] } } }],
  links: [{ id: 1, from_type: 'transaction', from_id: 11, to_type: 'place', to_id: 3, relation: 'bought_at', note: null }],
  asset_groups: [{ id: 1, code: 'AG-00001', name: 'ZZ Instruments', sort: 0 }],
  asset_types: [{ id: 2, code: 'AT-00002', group_id: 1, name: 'ZZ Electric guitar', sort: 0, group: { name: 'ZZ Instruments' },
    class: { id: 1, name: 'ZZ Instruments', color: null, sort: 0, portfolio: { name: 'ZZ Personal' } },
    layout: { sections: [{ title: 'Specs', fields: [{ key: 'body_wood', label: 'Body wood', type: 'text' }] }] } }],
  life_areas: [{ id: 4, code: 'AR-00004', key: 'errands', name: 'ZZ Errands', sort: 0 }],
  imports: [],
  models: [{ id: 9, code: 'MD-00009', thing_id: 7, place_id: null, name: 'ZZ Guitar model', file_path: 'u1/thing-7/zz-guitar.glb', file_bytes: 2048,
    created_at: '2026-12-17T20:00:00Z', thing: { name: 'ZZ Guitar' }, place: null }],
  enrollments: [{ id: 1, code: 'EN-00001', school: 'ZZ State College', status: 'attended', starts_on: '2022-09-01', ends_on: '2022-12-31', credits_earned: null,
    notes: 'ZZ fall only', place: null, project: null, created_at: '2026-12-18T00:00:00Z', updated_at: '2026-12-18T00:00:00Z' }],
  portfolios: [{ id: 1, code: 'PF-00001', name: 'ZZ Personal', description: 'Things he owns' }],
  projects: [{ id: 1, code: 'PR-00001', title: 'ZZ Finish degree', kind: 'project', status: 'active', target_date: null, parent_id: null },
    { id: 2, code: 'PR-00002', title: 'ZZ Transfer paperwork', kind: 'project', status: 'active', target_date: null, parent_id: 1, parent: { title: 'ZZ Finish degree' } }],
  people: [{ id: 1, code: 'PE-00001', name: 'ZZ Alex Rivera', relationship: 'Friend', circle: 'friend', phone: '+1 978 555 0101', email: 'zz.alex@example.com', birthday: null, last_seen_on: null },
    { id: 2, code: 'PE-00002', name: 'ZZ Mom', relationship: 'Mother', circle: 'family', phone: null, email: null, birthday: '1970-03-04', last_seen_on: null }],
  sleep_nights: [0, 1, 2, 3].map(n => ({ id: 30 + n, night_of: ago(n + 1), bedtime: `${ago(n + 1)}T03:30:00Z`, wake_at: `${ago(n)}T11:00:00Z`,
    in_bed_min: 450, asleep_min: 420 - n * 20, deep_min: 60, rem_min: 90, core_min: 240, awake_min: 30 })),
  daily_metrics: [0, 1, 2].map(n => ({ id: 40 + n, on_date: ago(n), steps: 8000 + n * 900, active_kcal: 420, distance_m: 6000, resting_hr_bpm: 58 + n, hrv_ms: 50 })),
  custom_layers: [],
  custom_features: []
};
let nextId = 100;
const empty = { type: 'FeatureCollection', features: [] };
const pt = (id, lng, lat, props) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { id, ...props } });
const layerFC = {
  places: { type: 'FeatureCollection', features: fixtures.places.map(p => pt(p.id, p.lng, p.lat, { code: p.code, title: p.name, subtitle: p.address, kind: p.kind })) },
  track: { type: 'FeatureCollection', features: [{ type: 'Feature', id: 9480, geometry: { type: 'LineString', coordinates: [[-70.88, 42.5584], [-70.877, 42.549], [-70.895, 42.57]] }, properties: { id: 9480, code: '2026-12-15', title: 'Tue Dec 15', kind: 'track' } }] },
  visits: { type: 'FeatureCollection', features: [pt(21, -70.877, 42.549, { code: 'VS-00021', title: 'ZZ Work', kind: 'confirmed' })] },
  spending: { type: 'FeatureCollection', features: [pt(11, -70.895, 42.57, { code: 'TX-00011', title: 'ZZ Market Basket', subtitle: '$42.50', kind: 'Groceries', amount_cents: -4250 })] },
  zones: empty, things: { type: 'FeatureCollection', features: [pt(7, -70.88, 42.5584, { code: 'TH-00007', title: 'ZZ Guitar', kind: 'ZZ Instruments',
    asset_class_id: 1, asset_class: 'ZZ Instruments', asset_group_id: 2, asset_group: 'ZZ Electric guitar', portfolio: 'ZZ Personal' })] }
};

// A tiny valid GLB (a coloured box), for the 3D viewer tests.
export function makeGLB() {
  const P = [-1,-1,-1, 1,-1,-1, 1,1,-1, -1,1,-1, -1,-1,1, 1,-1,1, 1,1,1, -1,1,1].map(v => v * 0.5);
  const I = [0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 3,7,6, 3,6,2, 1,2,6, 1,6,5, 0,4,7, 0,7,3];
  const pos = Buffer.from(new Float32Array(P).buffer), idx = Buffer.from(new Uint16Array(I).buffer);
  const bin = Buffer.concat([pos, idx, Buffer.alloc((4 - (pos.length + idx.length) % 4) % 4)]);
  const gltf = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.84, 1, 0.24, 1], metallicFactor: 0, roughnessFactor: 0.6 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.length, target: 34962 }, { buffer: 0, byteOffset: pos.length, byteLength: idx.length, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }] };
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  header.writeUInt32LE(0x46546C67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
  bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004E4942, 4);
  return Buffer.concat([header, jh, json, bh, bin]);
}

export const calls = [];   // every Supabase request the app made: { method, path, query, body }

async function fakeSupabase(route) {
  const req = route.request();
  const url = new URL(req.url());
  let body = null;
  try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch { body = '(binary)'; }   // storage uploads are files
  const p = url.pathname;
  const query = Object.fromEntries(url.searchParams);
  calls.push({ method: req.method(), path: p, query, body });
  const json = (data, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...headers }, body: JSON.stringify(data) });
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' } });

  if (p.startsWith('/auth/v1/token')) {
    if (body?.password === 'wrong-password') return json({ error_description: 'Invalid login credentials' }, 400);
    return json({ access_token: 'test-token', refresh_token: 'test-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1', email: body?.email || 'test@example.com' } });
  }
  if (p.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204 });
  if (p.startsWith('/storage/v1/object/')) {
    const cors = { 'access-control-allow-origin': '*' };
    if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'model/gltf-binary', headers: cors, body: makeGLB() });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ Key: p.slice('/storage/v1/object/'.length) }) });
  }

  if (p === '/rest/v1/rpc/layer_geojson') return json(layerFC[body.p_layer] || empty);
  if (p === '/rest/v1/rpc/custom_layer_geojson') return json({ type: 'FeatureCollection', features: fixtures.custom_features
    .filter(f => f.layer_id === body.p_layer).map(f => ({ type: 'Feature', id: f.id, geometry: f.geojson, properties: { id: f.id, title: f.properties.trail || `#${f.id}` } })) });
  if (p === '/rest/v1/rpc/undo_import') {
    const imp = fixtures.imports.find(i => i.id === body.p_import);
    if (imp) imp.undone_at = new Date().toISOString();
    return json(imp?.row_count ?? 0);
  }
  if (p === '/rest/v1/rpc/search_all') {
    const q = String(body.q).toLowerCase();
    const rows = [
      ...fixtures.transactions.map(t => ({ entity: 'transaction', id: t.id, code: t.code, title: t.merchant || t.description, subtitle: t.posted_on, module: 'money', lat: t.lat ?? null, lng: t.lng ?? null })),
      ...fixtures.places.map(x => ({ entity: 'place', id: x.id, code: x.code, title: x.name, subtitle: x.address, module: 'places', lat: x.lat, lng: x.lng }))
    ].filter(r => (r.title || '').toLowerCase().includes(q));
    return json(rows);
  }
  if (p.startsWith('/rest/v1/') && req.method() === 'POST') {
    const table = p.slice('/rest/v1/'.length);
    const defaults = { custom_layers: { group_name: 'My layers', sort: 0 } }[table] || {};   // database column defaults
    const rows = (Array.isArray(body) ? body : [body]).map(r => ({ id: nextId++, code: `ZZ-${nextId}`, created_at: new Date().toISOString(), ...defaults, ...r }));
    (fixtures[table] ||= []).push(...rows);
    return json(/return=representation/.test(req.headers().prefer || '') ? rows : null, 201);
  }
  if (p.startsWith('/rest/v1/') && req.method() === 'PATCH') {
    const table = p.slice('/rest/v1/'.length);
    const row = (fixtures[table] || []).find(r => `eq.${r.id}` === query.id);
    if (row) Object.assign(row, body);
    return json(row ? [row] : []);
  }
  if (p.startsWith('/rest/v1/')) {
    const table = p.slice('/rest/v1/'.length);
    let rows = fixtures[table] || [];
    if (query.id?.startsWith('eq.')) rows = rows.filter(r => String(r.id) === query.id.slice(3));
    for (const [k, v] of Object.entries(query)) {   // simple eq. filters on columns the fixture rows have
      if (k === 'id' || k.includes('.') || !String(v).startsWith('eq.')) continue;
      rows = rows.filter(r => !(k in r) || String(r[k]) === String(v).slice(3));
    }
    if (query.or && table !== 'links') {
      const term = /ilike\.\*(.*?)\*/.exec(query.or)?.[1]?.toLowerCase() || '';
      rows = rows.filter(r => JSON.stringify(r).toLowerCase().includes(term));
    }
    const total = rows.length;
    const off = Number(query.offset || 0), lim = Number(query.limit || 1000);
    const page = rows.slice(off, off + lim);
    return json(page, 200, { 'content-range': `${off}-${off + page.length - 1}/${total}` });
  }
  return json({ message: 'not faked' }, 404);
}

const blankStyle = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#11130f' } }] };

export async function launch({ viewport = { width: 390, height: 844 }, mobile = true, signedIn = false } = {}) {
  const ml = path.join(cache, 'maplibre-gl.js');
  if (!fs.existsSync(ml)) throw new Error('Run next/tests/setup.sh first (downloads MapLibre into tests/.cache)');
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await context.route('https://unpkg.com/maplibre-gl@*/dist/maplibre-gl.js', r => r.fulfill({ path: ml, contentType: 'text/javascript' }));
  await context.route('https://unpkg.com/maplibre-gl@*/dist/maplibre-gl.css', r => r.fulfill({ path: path.join(cache, 'maplibre-gl.css'), contentType: 'text/css' }));
  await context.route('https://tiles.openfreemap.org/**', r => r.request().url().includes('/styles/')
    ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(blankStyle) }) : r.fulfill({ status: 404 }));
  await context.route('https://unpkg.com/@google/model-viewer@*/dist/model-viewer.min.js', r => r.fulfill({ path: path.join(cache, 'model-viewer.min.js'), contentType: 'text/javascript' }));
  await context.route('https://server.arcgisonline.com/**', r => r.fulfill({ status: 404 }));
  await context.route('https://nominatim.openstreetmap.org/**', r => r.fulfill({ contentType: 'application/json',
    body: JSON.stringify([{ lat: '42.5601', lon: '-70.8755', display_name: '191 Cabot Street, Beverly, Essex County, Massachusetts, 01915, United States' }]) }));
  await context.route(/https:\/\/[a-z0-9]+\.supabase\.co\/.*/, fakeSupabase);
  if (signedIn) {
    await context.addInitScript(() => localStorage.setItem('otto.next.session', JSON.stringify({
      access_token: 'test-token', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1', email: 'test@example.com' } })));
  }
  return { browser, context, page, errors };
}

export async function axe(page) {
  const src = path.join(cache, 'axe.min.js');
  if (!fs.existsSync(src)) return null;
  await page.addScriptTag({ path: src });
  return page.evaluate(async () => (await window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    exclude: [['.maplibregl-canvas']]
  })).violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, target: v.nodes[0]?.target?.join(' ') })));
}
