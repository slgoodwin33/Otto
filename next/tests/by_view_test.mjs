// B5 (Dec 28): a layer that asks to be read by view (definition.by_view; since build .8 only one that asks, or one over 250,000
// features: every other layer is read whole and drawn at every zoom) is read for the view only, through
// gis_features_in_view, from zoom 13; below that it asks for nothing and says to zoom in. Its conditions still apply.
//   node next/tests/by_view_test.mjs     (WIDE=1 for desktop)
import { serve, launch, fixtures, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const KEY = 'gis_zzview';
fixtures.layer_sources.push({ id: 901, key: KEY, label: 'ZZ All parcels', folder: 'ZZ', kind: 'gis', spatial: true, sort: 1000, hidden: false, min_zoom: 13, max_zoom: null,
  feature_class: 'parcels',
  definition: { geometry: 'polygon', title: 'addr', properties: [{ key: 'addr', label: 'Address' }, { key: 'town', label: 'Town' }], features: 47000, by_view: true }, notes: null, created_at: '2026-12-28T12:00:00Z' });
const sq = (x, y, d = 0.0002) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
// 300 lots in Beverly (in view) and 300 in Lebanon NH (far away)
for (let i = 1; i <= 300; i++) fixtures.gis_features.push({ id: 5000 + i, layer_key: KEY, import_batch_id: null, geojson: sq(-70.881 + (i % 20) * 0.0001, 42.558 + Math.floor(i / 20) * 0.0001), properties: { addr: `ZZ ${i} Cabot St`, town: i % 2 ? 'Beverly' : 'Salem' } });
for (let i = 1; i <= 300; i++) fixtures.gis_features.push({ id: 6000 + i, layer_key: KEY, import_batch_id: null, geojson: sq(-72.25 + i * 0.0001, 43.64), properties: { addr: `ZZ ${i} Main St`, town: 'Lebanon' } });

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const rpcs = () => calls.filter(c => c.path.endsWith('/rpc/gis_features_in_view')).length;
const full = () => calls.filter(c => c.method === 'GET' && c.path.endsWith('/gis_features') && c.query?.layer_key === `eq.${KEY}`).length;
try {
  console.log(`Otto by-view layer test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForSelector('.maplibregl-canvas');
  const key = await page.evaluate(async k => {
    const M = await import('/js/map.js');
    window.__ottoMap.jumpTo({ center: [-70.88, 42.559], zoom: 10 });
    await M.loadCatalog();
    const key = await M.addLayer('layer', { name: 'ZZ All parcels', source: k });
    M.setLayer(key, true); await M.loadLayer(key);
    return key;
  }, KEY);
  let fc = await page.evaluate(k => import('/js/map.js').then(M => ({ n: M.layerData(k).features.length, zoomIn: M.layerData(k).zoomIn })), key);
  ok(fc.n === 0 && fc.zoomIn === 13 && rpcs() === 0 && full() === 0, `zoomed out it asks for nothing and says to zoom in (zoom ${fc.zoomIn})`);
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.88, 42.559], zoom: 16 }));
  await page.waitForTimeout(800);   // the app reads the view 200 ms after the map stops; a check polled meanwhile can hold that timer back in the test browser
  await page.waitForFunction(k => import('/js/map.js').then(M => M.layerData(k)?.features.length > 0), key, { timeout: 10000, polling: 100 }).catch(() => {});   // every 100 ms: polling each frame starves the app's 200 ms move timer
  fc = await page.evaluate(k => import('/js/map.js').then(M => ({ n: M.layerData(k).features.length, towns: [...new Set(M.layerData(k).rows.map(r => r.p_town))].sort() })), key);
  ok(fc.n > 0 && fc.n <= 300 && !fc.towns.includes('Lebanon'), `zoomed in it reads only the lots in view (${fc.n}, towns ${fc.towns.join(', ')})`);
  ok(rpcs() >= 1 && full() === 0, `through gis_features_in_view, never the whole layer (${rpcs()} calls)`);
  const n2 = await page.evaluate(async k => {
    const M = await import('/js/map.js');
    await M.updateLayer(k, { definition: { where: [{ field: 'p_town', op: 'eq', value: 'Beverly' }] } });
    return [...new Set(M.layerData(k).rows.map(r => r.p_town))];
  }, key);
  ok(n2.length === 1 && n2[0] === 'Beverly', `a condition (town is Beverly) still applies: ${n2.join(', ')}`);
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
