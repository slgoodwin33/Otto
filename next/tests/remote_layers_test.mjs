// Outside-service layers (Admin › Layers › Add an outside layer): an ArcGIS feature layer gives tappable features in view
// from zoom 14; XYZ tiles draw as a picture. The service here is fake (zz-gis.example); nothing real is asked.
//   node next/tests/remote_layers_test.mjs     (WIDE=1 for desktop)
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

const URL0 = 'https://zz-gis.example/arcgis/rest/services/ZZ_Hydrants/FeatureServer/0';
const sq = (x, y, d = 0.0004) => [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]];
const asked = [];
await (context || page).route('https://zz-gis.example/**', r => {
  const u = new URL(r.request().url());
  asked.push(u);
  if (u.pathname.endsWith('/FeatureServer/0')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({
    name: 'ZZ Hydrant areas', geometryType: 'esriGeometryPolygon', displayField: 'ZZ_NAME', copyrightText: 'ZZ City GIS',
    fields: [{ name: 'OBJECTID', type: 'esriFieldTypeOID', alias: 'OBJECTID' }, { name: 'ZZ_NAME', type: 'esriFieldTypeString', alias: 'Name' },
      { name: 'FLOW_GPM', type: 'esriFieldTypeDouble', alias: 'Flow' }, { name: 'Shape__Area', type: 'esriFieldTypeDouble', alias: 'Shape__Area' }] }) });
  if (u.pathname.endsWith('/query')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', id: 1, geometry: { type: 'Polygon', coordinates: sq(-70.8802, 42.5578) }, properties: { OBJECTID: 1, ZZ_NAME: 'ZZ Area one', FLOW_GPM: 1200 } },
    { type: 'Feature', id: 2, geometry: { type: 'Polygon', coordinates: sq(-70.8790, 42.5590) }, properties: { OBJECTID: 2, ZZ_NAME: 'ZZ Area two', FLOW_GPM: 800 } }] }) });
  return r.fulfill({ status: 404 });
});
await (context || page).route('https://zz-tiles.example/**', r => r.fulfill({ status: 404 }));

try {
  console.log(`Otto outside layers test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin/layers');
  await page.waitForSelector('.ls-row');
  await page.click('.ol-add summary');
  await scan('add-outside-layer');
  await page.fill('#ol-url', 'http://zz-gis.example/x');
  await page.click('.ol-add button[type=submit]');
  ok((await page.textContent('.ol-add .form-msg')).includes('https://'), 'an address without https is refused');
  await page.fill('#ol-url', URL0);
  await page.click('.ol-add button:has-text("Check the address")');
  await page.waitForFunction(() => /feature layer/.test(document.querySelector('.ol-add p.small')?.textContent || ''));
  ok(await page.inputValue('#ol-name') === 'ZZ Hydrant areas', 'the service names the layer');
  ok((await page.textContent('.ol-add p.small')).includes('polygons, 3 fields'), `it reads the fields, leaving out the shape ones: ${await page.textContent('.ol-add p.small')}`);
  await page.screenshot({ path: path.join(shots, `${tag}-remote-add.png`), fullPage: true });
  await page.click('.ol-add button[type=submit]');
  await page.waitForFunction(() => /added to the map/.test(document.body.textContent));
  const ls = fixtures.layer_sources.find(r => r.url === URL0);
  ok(ls?.kind === 'arcgis' && ls.min_zoom === 14 && ls.definition?.mode === 'features' && ls.definition.title === 'ZZ_NAME', 'saved as an ArcGIS layer source, from zoom 14');
  const ms = fixtures.map_sets.find(m => m.definition?.source === ls?.key);
  ok(!!ms, 'a map layer was made from it');

  // on the map: nothing asked below zoom 14; features in view at 17
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded());
  await page.waitForTimeout(800);
  const before = asked.filter(u => u.pathname.endsWith('/query')).length;
  ok(before === 0, 'below its zoom the service is not asked');
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.8800, 42.5580], zoom: 17 }));
  await page.waitForFunction(id => { const s = window.__ottoMap.getSource(`L-ms_${id}`); return (s?._data?.features || s?.serialize?.().data?.features || []).length === 2; }, ms?.id, { timeout: 10000 }).catch(() => {});
  const q = asked.find(u => u.pathname.endsWith('/query'));
  ok(q && q.searchParams.get('geometryType') === 'esriGeometryEnvelope' && q.searchParams.get('outSR') === '4326', 'asks for the features in view, in WGS 84');
  const n = await page.evaluate(id => { const s = window.__ottoMap.getSource(`L-ms_${id}`); return (s?._data?.features || s?.serialize?.().data?.features || []).length; }, ms?.id);
  ok(n === 2, `the features in view are drawn (${n})`);

  // tap one: its own fields, no Open record
  await page.waitForTimeout(500);
  const pt = await page.evaluate(() => { const p = window.__ottoMap.project([-70.8800, 42.5580]); return { x: p.x, y: p.y }; });
  const box = await page.locator('#map canvas, .maplibregl-canvas').first().boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await page.waitForSelector('.feat-pop', { timeout: 5000 }).catch(() => {});
  const pop = await page.textContent('.feat-pop').catch(() => '');
  ok(pop.includes('ZZ Area one') && pop.includes('1200'), `the popup shows the service's fields: ${pop.slice(0, 80)}`);
  ok(!(await page.$('.feat-pop button:has-text("Open record")')), 'no Open record for an outside feature');
  await page.screenshot({ path: path.join(shots, `${tag}-remote-map.png`) });

  // XYZ tiles
  await page.goto('http://localhost:8765/index.html#/admin/layers');
  await page.waitForSelector('.ls-row');
  await page.click('.ol-add summary');
  await page.selectOption('#ol-kind', 'xyz');
  await page.fill('#ol-url', 'https://zz-tiles.example/tiles/{z}/{x}/{y}.png');
  await page.fill('#ol-name', 'ZZ Tiles');
  await page.click('.ol-add button[type=submit]');
  await page.waitForFunction(() => /ZZ Tiles added/.test(document.body.textContent));
  const xyz = fixtures.layer_sources.find(r => r.label === 'ZZ Tiles');
  ok(xyz?.kind === 'xyz' && xyz.min_zoom == null, 'XYZ tiles saved');
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded());
  const xm = fixtures.map_sets.find(m => m.definition?.source === xyz?.key);
  await page.waitForFunction(id => !!window.__ottoMap.getLayer(`L-ms_${id}-raster`), xm?.id, { timeout: 8000 }).catch(() => {});
  ok(await page.evaluate(id => window.__ottoMap.getLayer(`L-ms_${id}-raster`)?.type === 'raster', xm?.id), 'tiles draw as a raster layer');
  ok(!errors.filter(e => !/zz-(gis|tiles)\.example|404|Failed to load resource/.test(e)).length, `no page errors ${errors.join(' | ').slice(0, 300)}`);
} catch (e) { ok(false, `crashed: ${e.message}`); }
console.log(failures ? `${failures} failed` : 'all passed');
await browser.close(); server.close();
process.exit(failures ? 1 : 0);
