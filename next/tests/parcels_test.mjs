// Parcels I visit (TD-00193): hidden until its layer source exists; asks the parcel service for a ~500 m square, never the
// exact spot; keeps only parcels a visit falls in, without owner names; a visit can be put on the neighbour's parcel.
// The service is faked (MassGIS's address, answered here); nothing real is asked.
//   node next/tests/parcels_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors, context } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };

// two lots side by side; the visit is in the first
const VISIT = { lat: 42.55612, lon: -70.87734 };
const lot = (x0, x1) => ({ type: 'Polygon', coordinates: [[[x0, 42.5558], [x1, 42.5558], [x1, 42.5565], [x0, 42.5565], [x0, 42.5558]]] });
const FEATS = [
  { type: 'Feature', geometry: lot(-70.8778, -70.8770), properties: { OBJECTID: 7, LOC_ID: 'ZZ_F_1', SITE_ADDR: 'ZZ 10 ELM ST', CITY: 'ZZ BEVERLY', USE_CODE: '101', LOT_SIZE: 9147.6, LOT_UNITS: 'S', OWNER1: 'ZZ SOMEONE ELSE', OWN_ADDR: 'ZZ 1 PRIVATE WAY' } },
  { type: 'Feature', geometry: lot(-70.8770, -70.8762), properties: { OBJECTID: 8, LOC_ID: 'ZZ_F_2', SITE_ADDR: 'ZZ 12 ELM ST', CITY: 'ZZ BEVERLY', USE_CODE: '101', LOT_SIZE: 0.19, OWNER1: 'ZZ NEIGHBOUR' } }];
const asked = [];
let down = false;   // the service failing (first call)
const offered = async () => {
  await page.goto('http://localhost:8765/index.html#/map/layers'); await page.reload();
  await page.waitForSelector('#sideRail .rail-btn');
  await page.click('button:has-text("Add layer")');
  await page.waitForSelector('.ap-sec');
  return page.$$eval('.ap-sec', s => s.map(x => x.querySelector('h3').textContent + ':' + [...x.querySelectorAll('.ap-name')].map(n => n.textContent).join('|')));
};
await context.route('https://services1.arcgis.com/**', r => {
  const u = new URL(r.request().url());
  if (down) return r.fulfill({ status: 503 });
  asked.push(u);
  if (u.pathname.endsWith('/FeatureServer')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ layers: [{ id: 0, name: 'ZZ Points' }, { id: 1, name: 'L3_TAXPAR_POLY' }] }) });
  if (u.pathname.endsWith('/FeatureServer/1')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ name: 'L3_TAXPAR_POLY', geometryType: 'esriGeometryPolygon' }) });
  if (u.pathname.endsWith('/FeatureServer/0')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ name: 'ZZ Points', geometryType: 'esriGeometryPoint' }) });
  if (u.pathname.endsWith('/FeatureServer/1/query')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'FeatureCollection', features: FEATS }) });
  return r.fulfill({ status: 404 });
});
await context.route('https://nhgeodata.unh.edu/**', r => r.fulfill({ status: 404 }));

try {
  console.log(`Otto parcels test (${tag})`);
  // before the database change: not offered
  const before = await offered();
  ok(before.some(x => x.startsWith('Places:')) && !before.join().includes('Parcels I visit'), 'not offered in Add layer until its layer source exists');

  // the database change applied: its layer source, a visit without a parcel
  fixtures.layer_sources.push({ id: 900, key: 'parcels', label: 'Parcels I visit', folder: 'Places', kind: 'table', definition: {}, url: null, spatial: true, min_zoom: null, max_zoom: null, hidden: false, sort: 5, import_batch_id: null, notes: null });
  fixtures.visits = [{ id: 21, ...VISIT, status: 'confirmed', parcel_id: null }];
  fixtures.v_visits[0] = { ...fixtures.v_visits[0], ...VISIT };
  fixtures.v_visit_parcels = [{ visit_id: 21, code: 'VS-00021', arrived_at: '2026-12-15T13:00:00Z', left_at: null, status: 'confirmed', place_name: 'ZZ Work', ...VISIT, parcel_id: null, corrected: false },
    { visit_id: 22, code: 'VS-00022', arrived_at: '2026-12-16T13:00:00Z', left_at: null, status: 'suggested', place_name: null, ...VISIT, parcel_id: null, corrected: false }];
  fixtures.parcels = []; fixtures.v_parcels_visited = [];

  await page.goto('http://localhost:8765/index.html#/admin/layers');
  await page.waitForSelector('.ls-row');
  // the service down: nothing stored, and the square isn't marked as tried
  down = true;
  const r0 = await page.evaluate(async () => { localStorage.removeItem('otto.parcels.cells'); localStorage.removeItem('otto.parcels.layer');
    const P = await import('/js/parcels.js'); return P.syncParcels({ force: true }); });
  const tried0 = await page.evaluate(() => localStorage.getItem('otto.parcels.cells'));
  ok(r0.found === 0 && r0.errors.length > 0 && (!tried0 || tried0 === '{}'), `a failed service call isn't marked as tried, so it's asked again next time (${tried0})`);
  down = false;
  const r = await page.evaluate(async () => { localStorage.removeItem('otto.parcels.cells'); localStorage.removeItem('otto.parcels.layer');
    const P = await import('/js/parcels.js'); return P.syncParcels({ force: true }); });
  ok(r.found === 1 && r.looked === 2 && !r.errors.length, `two visits in one square: one parcel found (${JSON.stringify(r)})`);
  const q = asked.find(u => u.pathname.endsWith('/query'));
  const box = q?.searchParams.get('geometry')?.split(',').map(Number) || [];
  ok(box.length === 4 && Math.abs(box[2] - box[0] - 0.005) < 1e-9 && Math.abs(box[3] - box[1] - 0.005) < 1e-9, `asks for a 0.005° square: ${box.join(', ')}`);
  ok(box[0] !== VISIT.lon && box[1] !== VISIT.lat && !q.search.includes(String(VISIT.lat)) && !q.search.includes(String(VISIT.lon)), 'the exact spot is never sent');
  ok(asked.filter(u => u.pathname.endsWith('/query')).length === 1, 'the square is asked once for both visits');
  ok(asked.some(u => u.pathname.endsWith('/FeatureServer/1')) && q.pathname.endsWith('/FeatureServer/1/query'), 'the parcel layer is found by its name and shape');
  const p = fixtures.parcels[0];
  ok(fixtures.parcels.length === 1 && p.source === 'massgis' && p.source_id === 'ZZ_F_1' && p.address === 'ZZ 10 ELM ST' && p.town === 'ZZ BEVERLY' && p.use_code === '101' && p.lot_acres === 0.21 && p.state === 'MA',
    `only the parcel he was in is kept, with address, town, use, lot (9147.6 sq ft = 0.21 acres): ${JSON.stringify({ ...p, geojson: undefined, properties: undefined })}`);
  ok(!JSON.stringify(p.properties).includes('SOMEONE') && !('OWNER1' in p.properties) && !('OWN_ADDR' in p.properties), 'owner names are left out');
  const again = await page.evaluate(async () => (await import('/js/parcels.js')).syncParcels());
  ok(again.skipped, 'not asked again right away');

  // the layer: offered now, drawn from v_parcels_visited
  fixtures.v_parcels_visited = [{ id: p.id, source: 'massgis', source_id: 'ZZ_F_1', address: 'ZZ 10 ELM ST', town: 'ZZ BEVERLY', state: 'MA', use_code: '101', lot_acres: 0.21,
    geojson: p.geojson, visit_count: 2, confirmed_count: 1, first_visit: '2026-12-15T13:00:00Z', last_visit: '2026-12-16T13:00:00Z', place_name: 'ZZ Work' }];
  fixtures.v_visit_parcels.forEach(v => { v.parcel_id = p.id; });
  const after = await offered();
  ok(after.some(x => x.startsWith('Places:') && x.includes('Parcels I visit')), 'offered in Add layer › Places once its layer source exists');

  // a parcel's record: its visits
  await page.goto(`http://localhost:8765/index.html#/map/layers/parcel:${p.id}`);
  await page.waitForSelector('.pv-list li', { timeout: 10000 }).catch(() => {});
  const rec = await page.textContent('.record-panel').catch(() => '');
  ok(rec.includes('ZZ 10 ELM ST') && rec.includes('Visits here (2)') && rec.includes('suggested'), 'a parcel shows its address and visits');
  await scan('parcel-record');
  await page.screenshot({ path: path.join(shots, `${tag}-parcel-record.png`) });

  // a visit: Wrong parcel? → the neighbour
  await page.goto('http://localhost:8765/index.html#/more/visits/visit:21'); await page.reload();
  await page.waitForSelector('.vp button:has-text("Wrong parcel?")', { timeout: 10000 });
  ok((await page.textContent('.vp')).includes('ZZ 10 ELM ST'), 'a visit shows its parcel');
  await page.click('.vp button:has-text("Wrong parcel?")');
  await page.waitForSelector('.vp-pick button');
  const picks = await page.$$eval('.vp-pick button', b => b.map(x => x.textContent));
  ok(picks[0].includes('ZZ 10 ELM ST') && picks.some(t => t.includes('ZZ 12 ELM ST')), `the parcels around it, its own first: ${picks.join(' | ')}`);
  await scan('visit-wrong-parcel');
  await page.screenshot({ path: path.join(shots, `${tag}-visit-parcel.png`) });
  fixtures.v_visit_parcels[0].corrected = true;   // what the view says once visits.parcel_id is set
  await page.click('.vp-pick button:has-text("ZZ 12 ELM ST")');
  await page.waitForFunction(() => !document.querySelector('.vp-pick'));
  const n2 = fixtures.parcels.find(x => x.source_id === 'ZZ_F_2');
  ok(n2 && fixtures.visits[0].parcel_id === n2.id, 'the visit is put on the neighbour (that parcel stored once)');
  fixtures.v_visit_parcels[0].parcel_id = n2.id;
  await page.goto('http://localhost:8765/index.html#/more/visits/visit:21');
  await page.waitForSelector('.vp button:has-text("Back to automatic")');
  await page.click('.vp button:has-text("Back to automatic")');
  await page.waitForTimeout(400);
  ok(fixtures.visits[0].parcel_id === null, 'Back to automatic clears the correction');
  ok(!calls.some(c => c.method === 'DELETE'), 'nothing deleted');
  ok(!errors.filter(e => !/404|Failed to load resource/.test(e)).length, `no page errors ${errors.join(' | ').slice(0, 300)}`);
} catch (e) { ok(false, `crashed: ${e.message.split('\n')[0]}`); }
console.log(failures ? `${failures} failed` : 'all passed');
await browser.close(); server.close();
process.exit(failures ? 1 : 0);
