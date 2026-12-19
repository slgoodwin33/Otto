// .120 3D models: import a .glb onto the car or an asset, then open it in the 3D viewer.
//   node tests/models_test.mjs        (WIDE=1 for iPad landscape)
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
import { makeGLB } from '../next/tests/harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const WIDE = !!process.env.WIDE, tag = WIDE ? 'wide' : 'phone';
let fails = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if(!c) fails++; };
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
fx.models = [];
fx.asset_vehicles = [{ asset_id: 1, legacy_vehicle_id: 1 }];
fx.assets = [{ id: 1, code: 'AS-00001', item: '2014 Volkswagen Jetta', category: 'Vehicle', status: 'owned', location: null, maintenance: [] }, { id: 31, code: 'AS-00031', item: 'ZZ Guitar', category: 'Instruments', sub_category: 'Electric guitar', status: 'owned', estimated_value: 900, location: null, maintenance: [] }];
const T = await launch({ fixtures: fx, ...(WIDE ? { viewport: { width: 1180, height: 820 }, mobile: false } : {}) });
const { page } = T;
const mv = path.join(here, '.cache', 'model-viewer-4.4.0', 'package', 'dist', 'model-viewer.min.js');
const storage = [];
await page.route('https://unpkg.com/@google/model-viewer@*/dist/model-viewer.min.js', r => r.fulfill({ path: mv, contentType: 'text/javascript' }));
await page.route('**/storage/v1/object/**', r => { const u = new URL(r.request().url()); storage.push({ method: r.request().method(), path: u.pathname, auth: r.request().headers().authorization });
  return r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'model/gltf-binary', body: makeGLB() }) : r.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"x"}' }); });

// Car: no model yet → Add 3D model
await page.evaluate(() => navigateTo('#/car')); await page.waitForTimeout(1600);
await page.waitForSelector('[data-mdl-import="asset:1"]', { timeout: 5000 });
ok((await page.textContent('.mdl-card')).includes('No 3D model yet'), 'Car shows "No 3D model yet"; nothing is loaded for him');
await page.click('[data-mdl-import="asset:1"]');
await page.waitForSelector('dialog.mdl-dialog[open] select option[value="asset:1"]', { state: 'attached' });
ok(await page.$eval('dialog.mdl-dialog select', s => s.value) === 'asset:1', 'import opens with the car (its asset) picked');
ok((await page.$$eval('dialog.mdl-dialog select option', o => o.map(x => x.value))).includes('asset:31'), 'assets are offered too');
const axe1 = await T.axe('dialog.mdl-dialog'); ok(!axe1.length, `import dialog axe: ${JSON.stringify(axe1)}`);
// wrong file first
await page.setInputFiles('dialog.mdl-dialog input[type=file]', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
await page.click('dialog.mdl-dialog button[type=submit]');
await page.waitForFunction(() => document.querySelector('dialog.mdl-dialog .mdl-status')?.textContent.includes('.glb'));
ok(true, 'a non-model file is refused with a plain message');
await page.setInputFiles('dialog.mdl-dialog input[type=file]', { name: 'jetta-2014.glb', mimeType: 'model/gltf-binary', buffer: makeGLB() });
ok(await page.inputValue('dialog.mdl-dialog input[name=name]') === '2014 Volkswagen Jetta', 'name starts as the car\'s name (he can change it)');
await T.shot(`models_${tag}_import`);
await page.click('dialog.mdl-dialog button[type=submit]');
await page.waitForSelector('dialog.mdl-dialog', { state: 'detached', timeout: 5000 });
const up = storage.find(s => s.method === 'POST');
ok(!!up && /^\/storage\/v1\/object\/models\/asset-1\/\d+-jetta-2014\.glb$/.test(up.path) && up.auth === 'Bearer t', `file uploaded to the private models bucket: ${up?.path}`);
const w = T.writes.find(x => x.table === 'models');
ok(w && w.method === 'POST' && w.body.asset_id === 1 && !('vehicle_id' in w.body) && w.body.name === '2014 Volkswagen Jetta' && w.body.file_type === 'glb', `models row saved: ${JSON.stringify(w?.body)}`);

// The saved model now shows on the car → View 3D model
fx.models.push({ id: 5, code: 'MD-00005', name: '2014 Volkswagen Jetta', asset_id: 1, file_path: up.path.split('/models/')[1], file_bytes: 1234, created_at: '2026-12-19T15:00:00Z' });
await page.evaluate(() => loadModels(true)); await page.waitForTimeout(800);
await page.waitForSelector('[data-mdl-open="5"]');
await T.shot(`models_${tag}_car`);
await page.click('[data-mdl-open="5"]');
await page.waitForSelector('dialog.mdl-viewer[data-loaded="true"]', { timeout: 15000 });
ok(storage.some(s => s.method === 'GET' && s.path.startsWith('/storage/v1/object/authenticated/models/asset-1/')), 'viewer downloads the file with his session');
ok(await page.$eval('dialog.mdl-viewer model-viewer', m => m.getAttribute('alt')) === '3D model of 2014 Volkswagen Jetta', 'model shown in <model-viewer>');
await page.waitForTimeout(600);
await T.shot(`models_${tag}_viewer`);
const axe2 = await T.axe('dialog.mdl-viewer'); ok(!axe2.length, `viewer axe: ${JSON.stringify(axe2)}`);
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
ok(!(await page.$('dialog.mdl-viewer')), 'Escape closes the viewer');

// Asset card: model row inside the opened card; tap doesn't fold the card
fx.models.push({ id: 6, code: 'MD-00006', name: 'ZZ Guitar', asset_id: 31, file_path: 'asset-31/1-zz.glb', file_bytes: 2048, created_at: '2026-12-19T15:01:00Z' });
await page.evaluate(() => { expandedAssetCode = 'AS-00031'; allAssets = [{ id: 31, code: 'AS-00031', item: 'ZZ Guitar', category: 'Instruments', status: 'owned', maintenance: [] }]; return loadModels(true); });
await page.waitForTimeout(500);
ok(!!(await page.$('#assetsList [data-mdl-open="6"]')), 'asset card shows View 3D model');
ok(!!(await page.$('[data-mdl-import-any]')), 'Assets has an "Import 3D model" button');

console.log('errors:', T.errors.length ? JSON.stringify(T.errors.slice(0, 5)) : 'none');
if(T.errors.length) fails++;
await T.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
