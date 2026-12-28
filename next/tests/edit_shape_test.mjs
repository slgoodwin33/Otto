// B6 / B7 (Dec 28): editing shapes in the app (drag a point, + adds one, Delete point, Undo / Redo, Save, Undo after saving),
// moving a point (an asset), a place's type (a lookup on Place types) and the Landmarks layer (My places of those types).
//   node next/tests/edit_shape_test.mjs     (WIDE=1 for desktop)
import { serve, launch, fixtures, axe } from './harness.mjs';
import path from 'node:path';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(new URL(import.meta.url).pathname), 'shots');
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const KEY = 'gis_zzlots';
fixtures.layer_sources.push({ id: 902, key: KEY, label: 'ZZ Lots', folder: 'ZZ', kind: 'gis', spatial: true, sort: 1000, hidden: false, min_zoom: null, max_zoom: null, feature_class: 'parcels',
  definition: { geometry: 'polygon', title: 'addr', properties: [{ key: 'addr', label: 'Address' }], features: 1 }, notes: null, created_at: '2026-12-28T12:00:00Z' });
const lot = { type: 'Polygon', coordinates: [[[-70.881, 42.558], [-70.879, 42.558], [-70.879, 42.5595], [-70.881, 42.5595], [-70.881, 42.558]]] };
fixtures.gis_features.push({ id: 7001, layer_key: KEY, import_batch_id: null, geojson: structuredClone(lot), properties: { addr: 'ZZ 9 Elm St' } });
fixtures.locations.push({ id: 2, code: 'LO-00002', name: 'ZZ Dad’s house', address: '2 Test St', lat: 42.56, lng: -70.87, radius_m: 80, place_type: 'family', geojson: null });

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const handles = () => page.$$eval('.edit-vertex', e => e.length);
try {
  console.log(`Otto shape editing test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForSelector('.maplibregl-canvas');
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.88, 42.5588], zoom: 17 }));
  await page.evaluate(() => import('/js/ui/edit-shape.js').then(E => E.editShape('gis_feature', 7001, { title: 'ZZ 9 Elm St' })));
  await page.waitForSelector('.edit-bar');
  ok(await handles() === 4 && (await page.$$('.edit-mid')).length === 4, `a handle on each of the lot's 4 points (closing point left out), a + between each (${await handles()})`);
  ok(await page.isDisabled('.edit-bar [data-act=undo]') && await page.isDisabled('.edit-bar [data-act=delete]'), 'nothing to undo yet; Delete point waits for a chosen point');
  let v = await axe(page); if (v) ok(v.length === 0, `axe edit bar: ${v.length ? JSON.stringify(v) : 'no violations'}`);
  await page.screenshot({ path: path.join(shots, `${tag}-edit-shape.png`) });

  // drag the first point (once the map has eased to the lot)
  await page.waitForTimeout(800);
  const b = await page.$eval('.edit-vertex', el => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.move(b[0], b[1]); await page.mouse.down(); await page.mouse.move(b[0] - 30, b[1] + 20, { steps: 6 }); await page.mouse.up();
  ok(!(await page.isDisabled('.edit-bar [data-act=undo]')), 'dragging a point can be undone');
  await page.click('.edit-bar [data-act=undo]');
  await page.click('.edit-bar [data-act=redo]');
  // + adds a point, then delete it again
  await page.click('.edit-mid >> nth=1');
  ok(await handles() === 5, 'the + adds a point between two');
  await page.click('.edit-vertex[aria-pressed=true]');
  await page.click('.edit-bar [data-act=delete]');
  ok(await handles() === 4, 'a chosen point can be deleted');
  await page.click('.edit-bar [data-act=save]');
  await page.waitForSelector('.edit-undo');
  const g = fixtures.gis_features.find(f => f.id === 7001).geojson;
  ok(g.type === 'Polygon' && g.coordinates[0].length === 5 && JSON.stringify(g.coordinates[0][0]) === JSON.stringify(g.coordinates[0][4]) && g.coordinates[0][0][0] < -70.881,
    'Save writes the reshaped lot back to its feature, closed again (the first point moved west)');
  await page.click('.edit-undo button');
  for (let i = 0; i < 30 && JSON.stringify(fixtures.gis_features.find(f => f.id === 7001).geojson) !== JSON.stringify(lot); i++) await page.waitForTimeout(100);
  ok(JSON.stringify(fixtures.gis_features.find(f => f.id === 7001).geojson) === JSON.stringify(lot), 'Undo after saving puts the old shape back');
  ok(!(await page.$('.edit-bar')) && !(await page.evaluate(() => !!window.__ottoMap.getSource('edit-shape'))), 'the edit bar and the handles are gone after saving');

  // Esc cancels without saving
  await page.evaluate(() => import('/js/ui/edit-shape.js').then(E => E.editShape('gis_feature', 7001, { title: 'ZZ 9 Elm St' })));
  await page.waitForSelector('.edit-bar');
  await page.click('.edit-mid >> nth=0');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.edit-bar', { state: 'detached' });
  ok(JSON.stringify(fixtures.gis_features.find(f => f.id === 7001).geojson) === JSON.stringify(lot), 'Esc (Cancel) leaves the shape as it was');

  // move a point: an asset, by tapping the map
  const a = fixtures.assets[0];
  await page.evaluate(id => import('/js/ui/edit-shape.js').then(E => E.editShape('asset', id, { mode: 'point', title: 'ZZ asset' })), a.id);
  await page.waitForSelector('.edit-bar [data-act=here]');
  const box = await page.$eval('.maplibregl-canvas', el => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 3]; });
  await page.mouse.click(box[0], box[1]);
  await page.click('.edit-bar [data-act=save]');
  await page.waitForSelector('.edit-undo');
  ok(Math.abs(fixtures.assets[0].location_lat - 42.5588) < 0.01 && fixtures.assets[0].location_source === 'manual', `Move: a tap on the map moves the asset there (${fixtures.assets[0].location_lat?.toFixed(5)})`);

  // a place's type is a lookup on Place types; Landmarks shows the places that have one
  await page.goto('http://localhost:8765/index.html#/more/places/place:2');
  await page.waitForSelector('.record-panel dd');
  ok(/Family/.test(await page.textContent('.record-panel')), "Dad's house shows its type: Family (the label, not the code)");
  const lm = await page.evaluate(async () => {
    const M = await import('/js/map.js'); await M.loadCatalog();
    const k = await M.addLayer('layer', { name: 'Landmarks', source: 'landmarks' }); M.setLayer(k, true); await M.loadLayer(k);
    return M.layerData(k).rows.map(r => r.name);
  });
  ok(lm.length === 1 && /Dad/.test(lm[0]), `Landmarks is My places with a type other than Home or Work (${lm.join(', ')})`);
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
