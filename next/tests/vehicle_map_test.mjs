// A car on the map: its dot swaps to its 3D model up close, and a tap on the model opens the Vehicle page.
// Usage: node next/tests/vehicle_map_test.mjs (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures } from './harness.mjs';
import { carGLB, JETTA } from './vehicle_fixtures.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) failures++; };

const server = await serve(8765);
const { browser, context, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
await context.route(/\/storage\/v1\/object\/models\//, r => r.fulfill({ status: 200, contentType: 'model/gltf-binary', headers: { 'access-control-allow-origin': '*' }, body: carGLB() }));
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-vehicle-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const has = (sel, text) => page.waitForFunction(([s, t]) => [...document.querySelectorAll(s)].some(e => e.textContent.includes(t)), [sel, text], { timeout: 8000 }).then(() => true, () => false);

try {
  console.log(`Otto vehicle map test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  // ── map
  // not the map's 'idle' event: with the terrain tiles offline it may never come
  const settled = async () => { await page.waitForFunction(() => { const m = window.__ottoMap; m.triggerRepaint(); return m.loaded() && !m.isMoving(); }, null, { timeout: 8000 }); await page.waitForTimeout(250); };
  const camera = async o => { await page.evaluate(x => { window.__ottoMap.jumpTo(x); }, o); await settled(); };
  const zoom = z => camera({ center: [JETTA.lng, JETTA.lat], zoom: z });
  const dots = () => page.evaluate(() => window.__ottoMap.queryRenderedFeatures().filter(x => x.layer.id === 'L-ms_1-pt').length);
  await page.waitForFunction(() => window.__ottoMap?.getLayer('L-ms_1-pt'));
  if (!WIDE) await page.evaluate(() => { const b = document.querySelector('#sideRail [data-side=layers][aria-expanded=true]'); b?.click(); });
  await zoom(15);
  ok(await dots() === 1 && await page.locator('.car-marker').count() === 0, 'zoomed out: the dot');
  await zoom(19);
  await page.waitForSelector('.car-marker:not(.loading)', { timeout: 20000 });
  await settled();
  ok(await dots() === 0, 'zoomed in: the dot is gone');
  const w19 = (await page.locator('.car-marker').boundingBox()).width;
  await shot('7-map-flat');
  await zoom(21);
  const w21 = (await page.locator('.car-marker').boundingBox()).width;
  ok(w19 >= 44 && w21 > w19, `the model is there and grows with the zoom (${w19} → ${w21} px)`);
  await camera({ pitch: 60, bearing: 40 });
  ok(await page.evaluate(() => document.querySelector('.car-marker model-viewer').cameraOrbit) === '-40deg 60deg auto', 'the car turns and tilts with the map');
  await scan('map'); await shot('8-map-3d');
  await page.evaluate(() => { window.__ottoMap.setStyle({ version: 8, sources: {}, layers: [] }); });
  await page.waitForFunction(() => window.__ottoMap.getLayer('L-ms_1-pt') && window.__ottoMap.getFilter('L-ms_1-pt'), null, { timeout: 8000 }).then(() => ok(true, 'still swapped after a basemap change'), () => ok(false, 'still swapped after a basemap change'));
  await zoom(15);
  ok(await page.locator('.car-marker').count() === 0 && await dots() === 1, 'zoomed back out: the dot returns');
  await zoom(19);
  await page.waitForSelector('.car-marker:not(.loading)');
  await page.locator('.car-marker').click();
  ok(await has('.page-title', 'ZZ Jetta') && page.url().includes('#/vehicle/overview'), 'a tap on the model opens the page of that car');
  ok(await page.locator('.feat-pop').count() === 0, 'and no popup');
  await page.waitForSelector('button:has-text("Show on map")');
  await page.click('button:has-text("Show on map")');
  await page.waitForFunction(() => window.__ottoMap.getZoom() >= 18.9 && document.querySelector('.car-marker:not(.loading)'), null, { timeout: 15000 });
  ok(true, 'Show on map lands on the 3D car');
  // a couch on the same spot must stay reachable
  fixtures.map_sets.push({ id: 2, code: 'MS-2', kind: 'layer', name: 'ZZ Furniture', sort: 1, definition: { source: 'assets', where: [{ field: 'asset_class', op: 'eq', value: 'Furniture' }], style: { color: '#E5484D', symbol: 'square', size: 1 } } });
  await page.reload();
  await page.waitForFunction(() => window.__ottoMap?.getLayer('L-ms_2-pt'));
  await zoom(19);
  await page.waitForSelector('.car-marker:not(.loading)', { timeout: 20000 });
  const b = await page.locator('.car-marker').boundingBox(), p = await page.evaluate(c => { const x = window.__ottoMap.project(c), r = window.__ottoMap.getContainer().getBoundingClientRect(); return { y: x.y + r.top }; }, [JETTA.lng, JETTA.lat]);
  ok(b.y + b.height < p.y, 'the car stands above other things on the same spot');
  await shot('9-map-stacked');
  ok(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) { ok(false, `stopped: ${e.message}`); await shot('stopped'); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
