// Browser harness for the new Otto app.
// - serves next/ from a local static server
// - unpkg MapLibre → tests/.cache (run tests/setup.sh once); basemap styles → blank offline style
// - Supabase auth / REST / RPC → an in-memory fake built from fixtures below (fake data, tests only)
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { SOURCES } from '../js/sources.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const cache = path.join(here, '.cache');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

// the app's file for a request path, or null (outside next/ or missing)
function fileFor(pathname) {
  let file = path.join(root, decodeURIComponent(pathname));
  if (!file.startsWith(root)) return null;
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  return fs.existsSync(file) ? file : null;
}
// PORT=8766 node next/tests/run.mjs … runs beside another run: the server listens on PORT, and the browser's requests to
// localhost:8765 (written into every test) are answered from the files directly, so two runs never share a port.
const RUN_PORT = Number(process.env.PORT || 8765);
export function serve(port = 8765) {
  const server = http.createServer((req, res) => {
    const file = fileFor(new URL(req.url, 'http://x').pathname);
    if (!file) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(port === 8765 ? RUN_PORT : port, () => r(server)));
}

// ───────────── fake data (tests only), shaped like Personal Database ─────────────
const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); };   // New York days, like the app
const A = (id, item, cls, group, type, typeId, lat, lng, extra = {}) => ({ id, code: `AS-${String(id).padStart(5, '0')}`, item, portfolio: 'ZZ Personal',
  asset_class: cls, asset_group: group, asset_type: type, asset_type_id: typeId, status: 'owned', brand: 'ZZ', model: null, color: null, condition: 'good',
  owner: 'Samuel', purchase_price: null, estimated_value: 500, acquired_date: null, notes: null, location_id: 1, place: 'ZZ Home', lat, lng,
  location_basis: 'own', location_source: 'manual', location_updated_at: null, created_at: '2026-12-01T00:00:00Z', ...extra });
const inventory = [
  A(1, 'ZZ Jetta', 'Vehicle', 'Car', 'Passenger car', 1, 42.5584, -70.8800, { estimated_value: 9000 }),
  A(2, 'ZZ Couch', 'Furniture', 'Seating', 'Sofa', 2, 42.5584, -70.8800),          // same spot as the Jetta: stacked points
  A(3, 'ZZ Guitar', 'Musical Instrument', 'Strings', 'Electric guitar', 3, 42.5700, -70.8950),
  A(4, 'ZZ Tee', 'Clothing', 'Tops', 'Long-sleeve tee', 4, null, null)
];
export const fixtures = {
  map_sets: [],
  v_asset_inventory: inventory,
  assets: inventory.map(a => ({ id: a.id, code: a.code, item: a.item, notes: null, location_note: null, location_lat: a.lat, location_lng: a.lng,
    asset_type_id: a.asset_type_id, import_batch_id: null,
    brand: a.brand ?? null, model: a.model ?? null, color: a.id === 1 ? 'ZZ Black' : null, condition: a.id === 2 ? 'good' : null, acquired_date: null,
    purchase_price: a.id === 2 ? 450 : null, estimated_value: a.estimated_value ?? null,
    attributes: a.id === 3 ? { body_wood: 'Alder', frets: 22 } : {},
    asset_type: { name: a.asset_type, layout: null, field_defs: a.id === 3 ? [{ key: 'body_wood', label: 'Body wood', type: 'text' }, { key: 'frets', label: 'Frets', type: 'number' }] : [] } })),
  asset_portfolios: [{ id: 1, code: 'PF-00001', name: 'ZZ Personal' }],
  // layout null = the starter layout in js/layouts.js; Furniture has one saved in the database (it wins)
  asset_classes: [{ id: 1, name: 'Vehicle', sort: 1, portfolio_id: 1, side_table: 'asset_vehicles', layout: null },
    { id: 2, name: 'Furniture', sort: 2, portfolio_id: 1, side_table: null, layout: { title: 'ZZ Furniture', sections: [{ title: 'ZZ Stored section', fields: [{ path: 'asset.brand', label: 'Maker' },
      { path: 'asset.purchase_price', label: 'Paid' }, { path: 'asset.condition' }] }] } },   // stored as it is since Dec 26: paths; type and choices come from fields
    { id: 3, name: 'Musical Instrument', sort: 3, portfolio_id: 1, side_table: 'asset_instruments', layout: null }, { id: 4, name: 'Clothing', sort: 4, portfolio_id: 1, side_table: 'asset_clothing', layout: null }],
  // one row per field (Dec 26): what a stored layout's paths mean. Fields not here fall back to js/layouts.js
  fields: [{ id: 1, key: 'asset.brand', label: 'Brand', type: 'text', unit: null, digits: null, options: {}, hidden: false, sort: 1, scope: 'record', entity: 'asset', asset_class_id: null, asset_type_id: null, activity_id: null, help: null },
    { id: 2, key: 'asset.purchase_price', label: 'Price paid', type: 'usd', unit: null, digits: null, options: {}, hidden: false, sort: 2, scope: 'record', entity: 'asset', asset_class_id: null, asset_type_id: null, activity_id: null, help: null },
    { id: 3, key: 'asset.condition', label: 'Condition', type: 'choice', unit: null, digits: null, options: { values: ['excellent', 'good', 'fair', 'poor'] }, hidden: false, sort: 3, scope: 'record', entity: 'asset', asset_class_id: null, asset_type_id: null, activity_id: null, help: null }],
  // what the database holds since Dec 26: one row per source in js/sources.js (seeded from it), definitions trimmed
  layer_sources: Object.entries(SOURCES).filter(([, s]) => !s.hidden).map(([key, s], i) =>   // a source hidden in code (parcels) has no row until its migration
    ({ id: i + 1, key, label: s.label, folder: s.group, kind: 'table', definition: { table: s.table },
    url: null, spatial: s.spatial !== false, min_zoom: null, max_zoom: null, hidden: false, sort: (i + 1) * 10, import_batch_id: null, notes: null })),
  app_settings: [], gis_features: [],
  // B1 (Dec 28): libraries, seeded like Personal Database (Feature classes, Place types)
  libraries: [{ id: 1, key: 'feature_classes', name: 'Feature classes', kind: 'coded', min_value: null, max_value: null, description: 'What every asset and layer is', sort: 0 },
    { id: 2, key: 'place_types', name: 'Place types', kind: 'coded', min_value: null, max_value: null, description: 'What a place in My places is', sort: 1 }],
  library_values: [
    ...['Vehicle', 'Electronics', 'Musical Instrument', 'Clothing', 'Accessory', 'Jewelry', 'Furniture', 'Sporting Goods', 'Appliance'].map((n, i) =>
      ({ id: 10 + i, library_id: 1, code: n.toLowerCase().replace(/[^a-z0-9]+/g, '_'), label: n, sort: i, active: true, color: null, icon: null, parent_id: null, asset_class_id: i + 1 })),
    { id: 30, library_id: 1, code: 'land', label: 'Land', sort: 100, active: true, color: null, icon: null, parent_id: null, asset_class_id: null },
    { id: 31, library_id: 1, code: 'parcels', label: 'Parcels', sort: 101, active: true, color: null, icon: null, parent_id: 30, asset_class_id: null },
    { id: 32, library_id: 1, code: 'boundaries', label: 'Boundaries', sort: 102, active: true, color: null, icon: null, parent_id: 30, asset_class_id: null },
    { id: 33, library_id: 1, code: 'landmarks', label: 'Landmarks', sort: 110, active: true, color: null, icon: null, parent_id: null, asset_class_id: null },
    { id: 34, library_id: 1, code: 'imported', label: 'Imported', sort: 150, active: true, color: null, icon: null, parent_id: null, asset_class_id: null },
    ...['Home', 'Family', 'Friends', 'Work', 'Landmark', 'Historic site', 'Trailhead', 'Favourite'].map((n, i) =>
      ({ id: 40 + i, library_id: 2, code: n.toLowerCase().replace(/[^a-z0-9]+/g, '_'), label: n, sort: i, active: true, color: null, icon: null, parent_id: null, asset_class_id: null }))],
  asset_groups: [{ id: 1, code: 'GP-00001', name: 'Car', class_id: 1, sort: 100 }, { id: 2, code: 'GP-00002', name: 'Seating', class_id: 2, sort: 100 }, { id: 3, code: 'GP-00003', name: 'Strings', class_id: 3, sort: 100 }, { id: 4, code: 'GP-00004', name: 'Tops', class_id: 4, sort: 100 }],
  asset_types: [1, 2, 3, 4].map(id => ({ id, code: `TY-0000${id}`, name: inventory[id - 1].asset_type, group_id: id, field_defs: [], sort: 100,
    group: { name: inventory[id - 1].asset_group, class: { name: inventory[id - 1].asset_class } } })),
  activities: [{ id: 1, code: 'AV-00001', name: 'Repair', default_every_months: null, active: true, sort: 0, layout: null, service_kind: 'repair' },
    { id: 2, code: 'AV-00002', name: 'Oil change', default_every_months: 5, active: true, sort: 1, layout: null, service_kind: 'oil' },
    { id: 3, code: 'AV-00003', name: 'General', default_every_months: null, active: true, sort: 2, layout: { title: 'General', sections: [] }, service_kind: null }],
  activity_asset_classes: [{ activity_id: 2, asset_class_id: 1, every_months: 5 }],
  todos: [
    { id: 5, code: 'TD-00005', title: 'ZZ Fix Jetta door', status: 'open', priority: 'high', due_date: ago(-2), category: null, scheduled_start: null,
      project_id: 2, asset_id: 1, activity_id: 1, automation_id: null, details: {}, created_at: '2026-12-10T00:00:00Z',
      project: { title: 'ZZ Otto development' }, asset: { item: 'ZZ Jetta', location_lat: 42.5584, location_lng: -70.8800 }, activity: { name: 'Repair' } },
    { id: 6, code: 'TD-00006', title: 'ZZ Restring guitar', status: 'open', priority: 'low', due_date: ago(1), category: null, scheduled_start: null,
      project_id: null, asset_id: 3, activity_id: null, automation_id: null, details: {}, created_at: '2026-12-11T00:00:00Z',
      project: null, asset: { item: 'ZZ Guitar', location_lat: 42.57, location_lng: -70.895 }, activity: null },
    { id: 7, code: 'TD-00007', title: 'ZZ Call the bank', status: 'open', priority: null, due_date: ago(0), category: null, scheduled_start: null,
      project_id: null, asset_id: null, activity_id: null, automation_id: null, details: {}, created_at: '2026-12-12T00:00:00Z', project: null, asset: null, activity: null }],
  projects: [{ id: 2, code: 'PR-00002', title: 'ZZ Otto development', kind: 'project', status: 'active', target_date: null, parent: null }],
  transactions: [
    { id: 11, code: 'TX-00011', transaction_date: ago(3), merchant: 'ZZ Market Basket', description: 'groceries', amount_cents: -4250, pending: false, account_id: 1, category_id: 1,
      location_lat: 42.57, location_lon: -70.895, location_city: 'Beverly', exclude_from_budget: false, removed_at: null,
      category: { name: 'Groceries', kind: 'expense' }, account: { name: 'ZZ Checking' } },
    { id: 12, code: 'TX-00012', transaction_date: ago(4), merchant: 'ZZ Coffee', description: 'coffee', amount_cents: -575, pending: true, account_id: 2, category_id: 2,
      location_lat: null, location_lon: null, exclude_from_budget: false, removed_at: null, category: { name: 'Dining', kind: 'expense' }, account: { name: 'ZZ Card' } },
    { id: 13, code: 'TX-00013', transaction_date: ago(5), merchant: null, description: 'ZZ Paycheck', amount_cents: 82525, pending: false, account_id: 1, category_id: 3,
      location_lat: null, location_lon: null, exclude_from_budget: false, removed_at: null, category: { name: 'Income', kind: 'income' }, account: { name: 'ZZ Checking' } }],
  accounts: [
    { id: 1, code: 'AC-00001', name: 'ZZ Checking', institution: 'ZZ Bank', account_type: 'checking', type: 'checking', mask: '1234', current_balance_cents: 123456, balance_cents: 123456, balance_updated_at: '2026-12-15T12:00:00Z', status: 'active' },
    { id: 2, code: 'AC-00002', name: 'ZZ Card', institution: 'ZZ Bank', account_type: 'credit card', type: 'credit card', mask: '9876', current_balance_cents: -64577, balance_cents: -64577, balance_updated_at: '2026-12-15T12:00:00Z', status: 'active' }],
  cards: [{ id: 1, code: 'CD-00001', name: 'ZZ Rewards card', last4: '9876', kind: 'credit', account_id: 2, status: 'active', account: { name: 'ZZ Card' } }],
  card_rewards: [
    { id: 1, code: 'CR-00001', card_id: 1, account_id: 2, category_name: 'ZZ Groceries', cashback_rate: 5, spending_cap_cents: 150000, period_start: ago(20), period_end: ago(-20), activated: true, notes: null },
    { id: 2, code: 'CR-00002', card_id: null, account_id: 2, category_name: 'ZZ Everything', cashback_rate: 1, spending_cap_cents: null, period_start: null, period_end: null, activated: true, notes: null },
    { id: 3, code: 'CR-00003', card_id: 1, account_id: 2, category_name: 'ZZ Gas', cashback_rate: 5, spending_cap_cents: 150000, period_start: ago(110), period_end: ago(21), activated: true, notes: 'ZZ shared cap' },
    { id: 4, code: 'CR-00004', card_id: 1, account_id: 2, category_name: 'ZZ Travel', cashback_rate: 5, spending_cap_cents: 150000, period_start: ago(-21), period_end: ago(-110), activated: false, notes: null }],
  credit_snapshots: [
    { id: 1, code: 'CS-00001', captured_on: ago(100), source: 'Credit Karma', score_band: 'GOOD', score_value: null, notes: null },
    { id: 2, code: 'CS-00002', captured_on: ago(70), source: 'Discover', score_band: null, score_value: 701, notes: null },
    { id: 3, code: 'CS-00003', captured_on: ago(35), source: 'Discover', score_band: null, score_value: 712, notes: null }],
  transaction_categories: [{ id: 1, name: 'Groceries' }, { id: 2, name: 'Dining' }, { id: 3, name: 'Income' }],
  balance_snapshots: [
    { account_id: 1, captured_on: ago(64), balance_cents: 100000 }, { account_id: 2, captured_on: ago(64), balance_cents: -45000 },
    { account_id: 1, captured_on: ago(3), balance_cents: 123456 }, { account_id: 2, captured_on: ago(3), balance_cents: -64577 }],
  v_bill_status: [{ id: 1, code: 'RB-00001', name: 'ZZ Rent', amount_cents: 150000, frequency: 'monthly', due_day: 1, autopay: false, status: 'due', next_due_on: ago(-10), paid_on: null },
    { id: 2, code: 'RB-00002', name: 'ZZ Electric', amount_cents: 8400, frequency: 'monthly', due_day: 12, autopay: true, status: 'scheduled', next_due_on: ago(-21), paid_on: null }],
  v_weekly_budget: [['Groceries', 5000, 0, 4250], ['Dining', 500, 0, 575], ['Health', 1500, 6590, 0]].map(([category, planned_cents, carried_in_cents, spent_cents]) => ({
    week_start: ago(3), week_end: ago(-3), category, category_type: 'expense', planned_cents, carried_in_cents, spent_cents })),
  financial_goals: [{ id: 1, name: 'ZZ Rainy day', target_amount_cents: 400000, saved_amount_cents: 100000, target_date: ago(-200), status: 'active' }],
  subscriptions: [{ id: 1, name: 'ZZ Music', amount_cents: 1199, cadence: 'monthly', next_charge_on: ago(-5), last_charge_on: ago(25), status: 'active' }],
  locations: [{ id: 1, code: 'LO-00001', name: 'ZZ Home', address: '1 Test St', lat: 42.5584, lng: -70.88, radius_m: 100 }],
  v_visits: [{ id: 21, code: 'VS-00021', place: 'ZZ Work', arrived_at: '2026-12-15T13:00:00Z', left_at: '2026-12-15T21:00:00Z', minutes: 480, status: 'confirmed', source: 'owntracks', lat: 42.549, lon: -70.877 }],
  people: [{ id: 1, code: 'PE-00001', name: 'ZZ Alex Rivera', relationship: 'Friend', category: 'friend', phone: '+1 978 555 0101', phone_office: '+1 978 555 0199', email: 'zz.alex@example.com', birthday: null, last_seen_on: null, location: null }],
  documents: [{ id: 1, name: 'ZZ Jetta title', kind: 'title', issuer: 'ZZ RMV', issued_on: null, expires_on: null, tags: [], asset_id: 1, file_path: null }],
  models: [{ id: 9, code: 'MD-00009', asset_id: 3, name: 'ZZ Guitar model', file_path: 'u1/asset-3/zz-guitar.glb', file_bytes: 2048, file_type: 'glb',
    created_at: '2026-12-17T20:00:00Z', asset: { item: 'ZZ Guitar' } }],
  vehicle_services: [{ id: 1, service_on: ago(40), kind: 'oil_change', description: 'ZZ oil', odometer_miles: 135000, cost_cents: 6500, shop: 'ZZ Shop', next_due_on: null, asset_id: 1, asset: { item: 'ZZ Jetta' } }],
  change_log: [{ id: 1, table_name: 'assets', row_id: 1, action: 'update', changes: { condition: ['fair', 'good'] }, changed_at: '2026-12-20T10:00:00Z' }],
  automations: [], automation_runs: [], import_batches: [],
  v_bank_connections: [{ id: 2, item_id: 'zz-item-1', institution_name: 'ZZ Mascoma', status: 'good', last_error: null, last_synced_at: new Date(Date.now() - 5 * 60e3).toISOString(), created_at: '2026-11-01T00:00:00Z' },
    { id: 3, item_id: 'zz-item-2', institution_name: 'ZZ Discover', status: 'login_required', last_error: null, last_synced_at: '2026-12-18T12:00:00Z', created_at: '2026-11-02T00:00:00Z' }],
  sleep_nights: [0, 1, 2].map(n => ({ id: 30 + n, sleep_date: ago(n + 1), night_of: ago(n + 1), bedtime: `${ago(n + 1)}T03:30:00Z`, wake_time: `${ago(n)}T11:00:00Z`,
    in_bed_min: 450, asleep_min: 420 - n * 20, deep_min: 60, rem_min: 90, core_min: 240, awake_min: 30 })),
  daily_activity: [0, 1, 2].map(n => ({ id: 40 + n, activity_date: ago(n), on_date: ago(n), steps: 8000 + n * 900, active_energy_kcal: 420, resting_hr_bpm: 58 + n, hrv_ms: 50 })),
  workouts: [], workout_sets: [], body_measurements: [], pantry_items: [], meal_log: [], recipes: [], grocery_list_items: [], food_items: [], apartment_listings: [], trips: [], drone_flights: [],
  // live flights: two planes over Beverly, one over London (outside the view, so the map must not ask for it)
  // the Jetta's vehicle row: columns + specs (grouped JSON, lists), as asset_vehicles holds them
  asset_vehicles: [{ id: 1, asset_id: 1, make: 'ZZ Volkswagen', model: 'ZZ Jetta', year: 2014, vin: 'ZZVIN0000000000001', plate: null, mileage: 120000, odometer_on: '2026-12-01',
    purchased_on: null, tire_psi_front: 32, tire_psi_rear: 32,
    specs: { engine: { name: 'ZZ 2.0L inline-4', horsepower: 115, displacement_l: 2.0 }, fluids: { engine_oil: 'ZZ 5W-30' }, fuel: { tank_gal: 14.5 }, equipment: ['ZZ Sunroof', 'ZZ Cruise control'],
      recalls_to_check: [{ campaign: 'ZZ-001', issue: 'ZZ seat bolts', applies_if: 'ZZ built 2014' }], oddities: { cup_holders: 4 }, source: 'ZZ test specs' } }],
  aircraft_states: [
    { id: 1, icao24: 'zz0001', callsign: 'ZZ123', origin_country: 'United States', altitude_ft: 12000, speed_kt: 310, climb_fpm: 1500, track_deg: 45, on_ground: false, squawk: '1200', contact_at: new Date().toISOString(), lat: 42.60, lon: -70.80 },
    { id: 2, icao24: 'zz0002', callsign: 'ZZ456', origin_country: 'Canada', altitude_ft: 36000, speed_kt: 460, climb_fpm: 0, track_deg: 250, on_ground: false, squawk: null, contact_at: new Date().toISOString(), lat: 42.45, lon: -71.05 },
    { id: 3, icao24: 'zz0003', callsign: 'ZZ789', origin_country: 'United Kingdom', altitude_ft: 8000, speed_kt: 250, climb_fpm: -800, track_deg: 90, on_ground: false, squawk: null, contact_at: new Date().toISOString(), lat: 51.47, lon: -0.45 }],
  flight_pulls: [],
  // OTTO's calendar (migration 20261231160000_otto_calendar): calendars, and events made in OTTO (source 'otto'); tests add their own events
  calendars: [
    { id: 1, code: 'CA-00001', name: 'ZZ Work', color: 'blue', sort: 10, visible: true, source: 'otto', external_name: null, created_at: '2026-12-31T00:00:00Z', updated_at: '2026-12-31T00:00:00Z' },
    { id: 2, code: 'CA-00002', name: 'ZZ Home', color: 'green', sort: 20, visible: true, source: 'otto', external_name: null, created_at: '2026-12-31T00:00:00Z', updated_at: '2026-12-31T00:00:00Z' },
    { id: 3, code: 'CA-00003', name: 'ZZ Birthdays', color: 'red', sort: 30, visible: true, source: 'otto', external_name: null, created_at: '2026-12-31T00:00:00Z', updated_at: '2026-12-31T00:00:00Z' }],
  zones: [], calendar_events: [], courses: [], drone_invoices: [], interactions: [], gifts: []
};
// a calendar event row as Personal Database has it (every column), for tests that add events
export const calendarEvent = (row) => ({ id: row.id, code: `CE-${String(row.id).padStart(5, '0')}`, source: 'otto', calendar_name: null, external_uid: `zz-${row.id}`,
  ends_at: null, all_day: false, location: null, notes: null, url: null, status: null, is_recurring: !!row.recurrence, last_seen_at: '2026-12-31T00:00:00Z',
  created_at: '2026-12-31T00:00:00Z', calendar_id: null, recurrence: null, recurrence_exceptions: [], updated_at: '2026-12-31T00:00:00Z', ...row });
// todos columns the calendar reads (scheduled_end, effort_minutes)
fixtures.todos.forEach(t => { t.scheduled_end ??= null; t.effort_minutes ??= null; });
// columns added Dec 28 (B2 fields.library_id, B3 feature_class, B6 locations.place_type / geojson)
fixtures.fields.forEach(f => { f.library_id ??= null; });
fixtures.layer_sources.forEach(r => { r.feature_class ??= null; });
fixtures.locations.forEach(r => { r.place_type ??= null; r.geojson ??= null; });
let nextId = 100;

// PostgREST filters the app uses, on fixture rows (dotted keys read embedded rows; a missing embed fails the test, like !inner).
export const MAX_ROWS = 1000;   // Supabase returns at most this many rows per request
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'or', 'and']);
const dig = (o, k) => k.split('.').reduce((a, x) => (a == null ? undefined : a[x]), o);
const like = (v, pat) => new RegExp('^' + pat.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i').test(String(v ?? ''));
function test(v, expr) {
  const not = expr.startsWith('not.');
  const e = not ? expr.slice(4) : expr;
  const [op, ...rest] = e.split('.'); const arg = rest.join('.');
  let r;
  switch (op) {
    case 'eq': r = String(v) === arg; break;
    case 'neq': r = v != null && String(v) !== arg; break;
    case 'ilike': r = like(v, arg); break;
    case 'gt': r = v != null && (isNaN(arg) ? String(v) > arg : Number(v) > Number(arg)); break;
    case 'lt': r = v != null && (isNaN(arg) ? String(v) < arg : Number(v) < Number(arg)); break;
    case 'gte': r = v != null && (isNaN(arg) ? String(v) >= arg : Number(v) >= Number(arg)); break;
    case 'lte': r = v != null && (isNaN(arg) ? String(v) <= arg : Number(v) <= Number(arg)); break;
    case 'is': r = arg === 'null' ? v == null : arg === 'true' ? v === true : v === false; break;
    case 'in': r = arg.replace(/^\(|\)$/g, '').split(',').includes(String(v)); break;
    default: r = true;
  }
  if (not && v == null && op !== 'is') return false;   // SQL: NULL is neither in nor not in a list (not.in, not.ilike leave it out)
  return not ? !r : r;
}
// select=alias:column renames (top level only; embeds come ready-made in the fixtures)
function applyAliases(rows, sel) {
  // and JSON paths, like PostgREST: k:properties->>parcel_id (->> gives text)
  const al = String(sel || '').split(/,(?![^(]*\))/).map(x => /^(\w+):(\w+(?:->>?\w+)*)$/.exec(x.trim())).filter(Boolean);
  const read = (r, c) => { const v = dig(r, c.replace(/->>?/g, '.')); return /->>/.test(c) && v != null && typeof v !== 'object' ? String(v) : v; };
  return al.length ? rows.map(r => { const o = { ...r }; for (const [, a, c] of al) o[a] = read(r, c); return o; }) : rows;
}
function filterRows(rows, query) {
  return rows.filter(r => {
    for (const [k, v] of Object.entries(query)) {
      if (RESERVED.has(k)) continue;
      const val = dig(r, k.replace(/->>?/g, '.'));   // JSON paths (specs->engine->>horsepower) read like embeds
      if (val === undefined && !k.includes('.') && !(k in r)) continue;   // a column the fixture doesn't have
      if (!test(val, String(v))) return false;
    }
    if (query.and && !query.and.replace(/^\(|\)$/g, '').split(',').every(p => { const m = /^([\w.]+?)\.((?:not\.)?(?:eq|neq|ilike|gt|lt|gte|lte|is)\..*)$/.exec(p); return m && test(dig(r, m[1]), m[2]); })) return false;
    if (query.or) {
      const parts = query.or.replace(/^\(|\)$/g, '').split(/,(?![^(]*\))/);
      if (!parts.some(p => { const m = /^([\w.]+?)\.((?:not\.)?(?:eq|neq|ilike|gt|lt|gte|lte|is|in)\..*)$/.exec(p); return m && test(dig(r, m[1]), m[2]); })) return false;
    }
    return true;
  });
}

// A test photo (PNG): sky on top, a dark "subject" band at the bottom, so a crop that loses the bottom shows.
export function makePNG([w, h]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    const c = y > h * 0.8 ? [200, 40, 40] : [120, 170, 230];   // red subject band at the bottom 20%, sky above
    for (let x = 0; x < w; x++) raw.set(c, y * (w * 3 + 1) + 1 + x * 3);
  }
  const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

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
  if (p.startsWith('/auth/v1/recover')) return json({});
  if (p === '/auth/v1/user' && req.method() === 'PUT') return body?.password?.length >= 8 ? json({ id: 'u1', email: 'test@example.com' }) : json({ msg: 'Password should be at least 8 characters' }, 422);
  if (p === '/functions/v1/plaid-link-token') return json({ link_token: body?.item_id ? `link-update-${body.item_id}` : 'link-new' });
  if (p === '/functions/v1/plaid-exchange') {
    fixtures.v_bank_connections.push({ id: nextId++, item_id: 'zz-item-new', institution_name: body.institution_name, status: 'good', last_error: null, last_synced_at: new Date().toISOString(), created_at: new Date().toISOString() });
    return json({ ok: true, sync: { added: 3 } });
  }
  if (p === '/functions/v1/otto-chat') {   // streams like the real one: one JSON object per line
    if (body?.undo) return json({ ok: true });
    const lines = [{ t: 'status', s: 'Reading your data' }, { t: 'status', s: 'Thinking' }, { t: 'done', text: 'ZZ answer: nothing is overdue.', sources: [], actions: [] }];
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', headers: { 'access-control-allow-origin': '*' }, body: lines.map(l => JSON.stringify(l)).join('\n') + '\n' });
  }
  if (p === '/functions/v1/flights-live') {   // fixtures.flightsLive = 'off': not deployed yet (404, as Supabase answers)
    if (fixtures.flightsLive === 'off') return json({ code: 'NOT_FOUND', message: 'Requested function was not found' }, 404);
    return json({ shared: false, pulled_at: new Date().toISOString(), aircraft: 2, area: body?.bbox ? 'box' : 'world', credits: 1 });
  }
  if (p === '/functions/v1/plaid-sync') {
    fixtures.v_bank_connections.forEach(c => { c.status = 'good'; c.last_synced_at = new Date().toISOString(); });
    return json({ results: [{ ok: true, added: 2 }] });
  }
  if (p.startsWith('/storage/v1/object/')) {
    const cors = { 'access-control-allow-origin': '*' };
    if (req.method() === 'GET' && /\.(jpe?g|png)$/i.test(p)) return route.fulfill({ status: 200, contentType: 'image/png', headers: cors, body: makePNG(fixtures.photoSize || [600, 900]) });
    if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'model/gltf-binary', headers: cors, body: makeGLB() });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ Key: p.slice('/storage/v1/object/'.length) }) });
  }

  if (p === '/rest/v1/rpc/gis_features_in_view') {   // B5: the features of a layer touching the box (by their first point), at most 8,000
    const inBox = g => { const c = JSON.stringify(g?.coordinates || []).match(/-?\d+\.?\d*/g)?.map(Number) || []; return c[0] >= body.p_west && c[0] <= body.p_east && c[1] >= body.p_south && c[1] <= body.p_north; };
    const rows = (fixtures.gis_features || []).filter(f => f.layer_key === body.p_layer && inBox(f.geojson)).slice(0, 8000);
    return json(rows.map(f => ({ id: f.id, geojson: f.geojson, properties: f.properties })));
  }
  if (p === '/rest/v1/rpc/eval_formula') {
    const f = String(body.formula || '').toLowerCase().replace(/\b[a-z_]\w*\b/g, k => (k in (body.vals || {}) ? `(${body.vals[k]})` : k)).replace(/\^/g, '**');
    try { return json(/^[\d.+\-*/() ]*(sqrt|abs|round)?[\d.+\-*/() a-z]*$/.test(f) ? Function(`"use strict";const {sqrt,abs,round}=Math;return (${f})`)() : null); } catch { return json(null); }
  }
  if (p === '/rest/v1/rpc/run_automation_now') {
    const a = fixtures.automations.find(x => x.id === body.p_id);
    const made = { id: nextId++, code: `TD-ZZ${nextId}`, title: `${a?.action?.title || a?.name} · ZZ Jetta`, status: 'open', asset_id: 1, automation_id: a?.id, project: null, asset: { item: 'ZZ Jetta' }, activity: null };
    fixtures.todos.push(made);
    fixtures.automation_runs.push({ id: nextId++, automation_id: a?.id, ran_at: new Date().toISOString(), status: 'ok', made_table: 'todos', made_id: made.id, note: 'Task made for ZZ Jetta' });
    if (a) a.last_run_at = new Date().toISOString();
    return json(1);
  }
  const table = p.slice('/rest/v1/'.length);
  if (p.startsWith('/rest/v1/') && req.method() === 'POST') {
    const rows = (Array.isArray(body) ? body : [body]).map(r => ({ id: nextId++, code: `ZZ-${nextId}`, created_at: new Date().toISOString(), ...(table === 'gis_features' ? { global_id: crypto.randomUUID() } : {}), ...r }));
    (fixtures[table] ||= []).push(...rows);
    return json(/return=representation/.test(req.headers().prefer || '') ? rows : null, 201);
  }
  if (p.startsWith('/rest/v1/') && req.method() === 'PATCH') {
    const rows = filterRows(fixtures[table] || [], query);
    rows.forEach(r => Object.assign(r, body));
    return json(rows);
  }
  if (p.startsWith('/rest/v1/') && req.method() === 'DELETE') {
    const gone = new Set(filterRows(fixtures[table] || [], query));
    fixtures[table] = (fixtures[table] || []).filter(r => !gone.has(r));
    return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  }
  if (p.startsWith('/rest/v1/')) {
    if (!(table in fixtures)) return json({ message: `relation "public.${table}" does not exist` }, 404);
    // Like the real database since Dec 21 (todo_projects, next_steps): todos → projects needs a named link.
    if (table === 'todos' && /(^|[,:])projects\(/.test(query.select || ''))
      return json({ code: 'PGRST201', message: "Could not embed because more than one relationship was found for 'todos' and 'projects'" }, 300);
    let rows = filterRows(fixtures[table], query);
    const total = rows.length;
    const off = Number(query.offset || 0), lim = Math.min(Number(query.limit || 1000), MAX_ROWS);   // like Supabase's API max rows
    const page = applyAliases(rows.slice(off, off + lim), query.select);
    return json(page, 200, { 'content-range': `${off}-${off + page.length - 1}/${total}` });
  }
  return json({ message: 'not faked' }, 404);
}

const blankStyle = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#11130f' } }] };

export async function launch(opts = {}) {
  const { viewport = { width: 390, height: 844 }, mobile = true, signedIn = false } = opts;
  const ml = path.join(cache, 'maplibre-gl.js');
  if (!fs.existsSync(ml)) throw new Error('Run next/tests/setup.sh first (downloads MapLibre into tests/.cache)');
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  if (RUN_PORT !== 8765) await context.route('http://localhost:8765/**', r => {
    const file = fileFor(new URL(r.request().url()).pathname);
    return file ? r.fulfill({ path: file, contentType: TYPES[path.extname(file)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: 'not found' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await context.route('https://unpkg.com/maplibre-gl@*/dist/maplibre-gl.js', r => r.fulfill({ path: ml, contentType: 'text/javascript' }));
  await context.route('https://unpkg.com/maplibre-gl@*/dist/maplibre-gl.css', r => r.fulfill({ path: path.join(cache, 'maplibre-gl.css'), contentType: 'text/css' }));
  // base map styles → a blank style; the 3D buildings' TileJSON → one with a building layer; its tiles → empty (valid, nothing in them)
  await context.route('https://tiles.openfreemap.org/**', r => {
    const u = r.request().url();
    if (u.includes('/styles/')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(blankStyle) });
    if (/\/planet\/?$/.test(u)) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ tilejson: '3.0.0',
      tiles: ['https://tiles.openfreemap.org/planet/zz/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14, vector_layers: [{ id: 'building', fields: {} }] }) });
    if (u.endsWith('.pbf')) return r.fulfill({ contentType: 'application/x-protobuf', body: Buffer.alloc(0) });
    return r.fulfill({ status: 404 });
  });
  await context.route(/https:\/\/unpkg\.com\/three@[^/]+\/(build|examples)\/.*/, r => {
    const rel = new URL(r.request().url()).pathname.replace(/^\/three@[^/]+\//, '');
    r.fulfill({ path: path.join(cache, 'three', rel), contentType: 'text/javascript' });
  });
  await context.route('https://unpkg.com/@google/model-viewer@*/dist/model-viewer.min.js', r => r.fulfill({ path: path.join(cache, 'model-viewer.min.js'), contentType: 'text/javascript' }));
  await context.route('https://server.arcgisonline.com/**', r => r.fulfill({ status: 404 }));
  await context.route('https://s3.amazonaws.com/elevation-tiles-prod/**', r => r.fulfill({ status: 404 }));   // terrain: offline in tests
  await context.route('https://nominatim.openstreetmap.org/**', r => r.fulfill({ contentType: 'application/json',
    body: JSON.stringify([{ lat: '42.5601', lon: '-70.8755', display_name: '191 Cabot Street, Beverly, Essex County, Massachusetts, 01915, United States' }]) }));
  await context.route(/https:\/\/[a-z0-9]+\.supabase\.co\/.*/, fakeSupabase);
  // Plaid Link: a fake that "logs in" at once (window.__plaidLog records each open)
  await context.route('https://cdn.plaid.com/**', r => r.fulfill({ contentType: 'text/javascript', body: `window.__plaidLog = [];
    window.Plaid = { create: cfg => ({ open: () => { window.__plaidLog.push({ token: cfg.token, redirect: cfg.receivedRedirectUri || null });
      setTimeout(() => cfg.onSuccess('public-zz', { institution: { institution_id: 'ins_zz', name: 'ZZ New Bank' } }), 50); } }) };` }));
  if (signedIn) {
    await context.addInitScript(() => localStorage.setItem('otto.next.session', JSON.stringify({
      access_token: 'test-token', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1', email: 'test@example.com' } })));
  }
  return { browser, context, page, errors };
}

export async function axe(page) {
  const src = path.join(cache, 'axe.min.js');
  if (!fs.existsSync(src)) return null;
  // a toast part-way through fading in or out would be read at half opacity: wait until it is settled
  await page.waitForFunction(() => { const t = document.getElementById('toast'); const o = t && getComputedStyle(t).opacity; return !t || o === '0' || o === '1'; }, null, { timeout: 5000 }).catch(() => {});
  await page.addScriptTag({ path: src });
  return page.evaluate(async () => {
    // no toast fade while scanning (its timer can run out mid-scan): it is either fully shown or gone
    const st = document.createElement('style'); st.textContent = '#toast { transition: none !important; }'; document.head.append(st);
    try {
      return (await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
        exclude: [['.maplibregl-canvas']]
      })).violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, target: v.nodes[0]?.target?.join(' ') }));
    } finally { st.remove(); }
  });
}
