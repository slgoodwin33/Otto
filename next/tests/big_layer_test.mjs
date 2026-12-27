// A big imported layer (a town of parcels is ~10,000 polygons): the API returns at most 1,000 rows a request, so the map reads
// every feature in pages, keeps the layer on the phone, and reads it again only when it changed.
//   node next/tests/big_layer_test.mjs     (WIDE=1 for desktop)
import { serve, launch, fixtures, calls, MAX_ROWS } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const N = 2500, KEY = 'gis_zzbig';
fixtures.layer_sources.push({ id: 900, key: KEY, label: 'ZZ Big parcels', folder: 'ZZ', kind: 'gis', spatial: true, sort: 1000, hidden: false, min_zoom: null, max_zoom: null,
  definition: { geometry: 'polygon', title: 'addr', properties: [{ key: 'addr', label: 'Address' }], features: N }, notes: null, created_at: '2026-12-27T12:00:00Z' });
const sq = (x, y, d = 0.0002) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
for (let i = 1; i <= N; i++) fixtures.gis_features.push({ id: i, layer_key: KEY, import_batch_id: null, geojson: sq(-70.9 + (i % 50) * 0.0003, 42.55 + Math.floor(i / 50) * 0.0003), properties: { addr: `ZZ ${i} Lot St` } });

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const gets = () => calls.filter(c => c.method === 'GET' && c.path.endsWith('/gis_features') && c.query?.order !== 'id.desc');   // full reads, not the "has it changed?" check
const load = async () => page.evaluate(async k => {
  const M = await import('/js/map.js');
  await M.loadCatalog();
  const key = await M.addLayer('layer', { name: 'ZZ Big parcels', source: k });
  M.setLayer(key, true);
  await M.loadLayer(key);
  return { key, n: M.layerData(key)?.features.length, ids: new Set(M.layerData(key)?.rows.map(r => r.id)).size };
}, KEY);

try {
  console.log(`Otto big layer test (${tag})`);
  ok(MAX_ROWS === 1000, 'the fake API caps a request at 1,000 rows, like Supabase');
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForSelector('.maplibregl-canvas');
  let before = gets().length;
  const r1 = await load();
  ok(r1.n === N && r1.ids === N, `every feature is drawn, none twice: ${r1.n} of ${N} (${r1.ids} different)`);
  ok(gets().length - before >= 3, `read in pages of 1,000 (${gets().length - before} requests)`);

  // again: from the phone's copy (one small request to see whether it changed)
  before = gets().length;
  const r2 = await load();
  ok(r2.n === N && gets().length - before === 0, `the second time it comes from the phone's copy (${gets().length - before} full reads, ${r2.n} features)`);

  // the layer changes: read again
  fixtures.gis_features.push({ id: N + 1, layer_key: KEY, import_batch_id: null, geojson: sq(-70.95, 42.5), properties: { addr: 'ZZ new lot' } });
  before = gets().length;
  const r3 = await load();
  ok(r3.n === N + 1 && gets().length - before >= 3, `a changed layer is read again (${r3.n} features)`);
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
