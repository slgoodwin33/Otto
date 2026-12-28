// 3D models (Personal Database: models.asset_id): an asset's record → 3D model button by Show on map (real <model-viewer>
// rendering a generated GLB), the Attachments tab, adding a model to an asset, file checks, the map popup, Admin › 3D models.
// Usage: node next/tests/model_test.mjs (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, makeGLB, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
const tag = WIDE ? 'wide' : 'phone';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-3d-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const attachments = () => page.click('.record-tab:has-text("Attachments")');

try {
  console.log(`Otto 3D model test (${tag})`);
  // Asset with a model: quick button by Show on map + the Attachments tab
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:3');
  await page.waitForSelector('.quick3d button');
  ok((await page.textContent('.quick3d button')).includes('3D model'), 'asset record has a 3D model button next to Show on map');
  await attachments();
  await page.waitForSelector('.model-block button:has-text("View 3D model")');
  ok((await page.textContent('.model-block')).includes('ZZ Guitar model'), 'Attachments shows the model name and size');
  await scan('asset-with-model');
  await page.click('.quick3d button');
  await page.waitForSelector('dialog.viewer3d[open]');
  await page.waitForSelector('dialog.viewer3d[data-loaded="true"]', { timeout: 20000 });
  ok(true, 'viewer loads model-viewer and renders the GLB from the private bucket');
  ok(calls.some(c => c.path === '/storage/v1/object/models/u1/asset-3/zz-guitar.glb'), 'model file fetched with the signed-in session');
  ok(!(await page.isDisabled('#v3dReset')), 'Reset view is ready once the model loads');
  await page.waitForTimeout(400);
  await scan('viewer');
  await shot('01-viewer');
  const theta = () => page.evaluate(() => document.querySelector('model-viewer').getCameraOrbit().theta);
  const start = await theta();
  await page.evaluate(() => { document.querySelector('model-viewer').cameraOrbit = '60deg 70deg auto'; });
  await page.waitForFunction(s => Math.abs(document.querySelector('model-viewer').getCameraOrbit().theta - s) > 0.5, start);
  await page.click('#v3dReset');
  await page.waitForFunction(s => Math.abs(document.querySelector('model-viewer').getCameraOrbit().theta - s) < 0.01, start);
  ok(true, `Reset view returns the camera to the start (θ ${start.toFixed(2)})`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog.viewer3d', { state: 'detached' });
  ok(true, 'Escape closes the viewer');

  // Asset without a model: add one
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:2');
  await page.waitForSelector('.record-tab');
  await attachments();
  await page.waitForSelector('.model-block button:has-text("Add 3D model")');
  ok(!(await page.isVisible('.quick3d button')), 'no quick 3D button when there is no model');
  await page.setInputFiles('.model-block input[type=file]', { name: 'ZZ couch.glb', mimeType: 'model/gltf-binary', buffer: makeGLB() });
  await page.waitForSelector('.model-block button:has-text("View 3D model")');
  const up = calls.filter(c => c.method === 'POST' && c.path.startsWith('/storage/v1/object/models/u1/asset-2/')).pop();
  ok(!!up && /ZZ-couch\.glb$/.test(up.path), `file uploaded into the user's folder: ${up?.path}`);
  const row = calls.filter(c => c.method === 'POST' && c.path === '/rest/v1/models').pop()?.body;
  ok(row?.asset_id === 2 && row.file_bytes > 0 && row.file_type === 'glb' && !('source' in row), `model row saved for the asset: ${JSON.stringify(row)}`);
  ok(await page.isVisible('.quick3d button'), 'quick 3D button appears after adding');

  // File checks
  await page.setInputFiles('.model-block input[type=file]', { name: 'zz.obj', mimeType: 'text/plain', buffer: Buffer.from('v 0 0 0') });
  await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('.glb'));
  ok(true, 'non-glTF files are refused with a reason');
  await page.setInputFiles('.model-block input[type=file]', { name: 'zz.gltf', mimeType: 'model/gltf+json',
    buffer: Buffer.from(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'zz.bin', byteLength: 4 }] })) });
  await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('separate files'));
  ok(true, '.gltf with external files is refused (export as one .glb)');

  // Map popup: a Musical Instrument layer, tap the guitar → popup with Open record + View 3D model
  fixtures.map_sets.push({ id: 50, code: 'MS-00050', kind: 'layer', name: 'Musical Instrument', sort: 0,
    definition: { source: 'assets', where: [{ field: 'asset_class', op: 'eq', value: 'Musical Instrument' }], style: { color: '#7FD1FF', symbol: 'circle', size: 1 } } });
  await page.goto('http://localhost:8765/index.html#/map/layers'); await page.reload();
  await page.waitForFunction(() => !!window.__ottoMap?.getLayer('L-ms_50-pt'));
  await page.evaluate(() => { const m = window.__ottoMap; m.jumpTo({ center: [-70.895, 42.57], zoom: 15 });
    const c = m.getCanvas().getBoundingClientRect();
    m.panBy(innerWidth >= 900 ? [-c.width * 0.25, 0] : [0, c.height * 0.28], { animate: false }); });
  await page.waitForTimeout(600);
  const pt = await page.evaluate(() => { const r = window.__ottoMap.getCanvas().getBoundingClientRect();
    const p = window.__ottoMap.project([-70.895, 42.57]); return { x: r.left + p.x, y: r.top + p.y }; });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForSelector('.feat-pop .pop-actions button:has-text("View 3D model")');
  ok((await page.textContent('.feat-pop')).includes('ZZ Guitar'), 'tapping the asset shows its popup');
  const btns = await page.$$eval('.feat-pop .pop-actions button', b => b.map(x => x.textContent));
  ok(btns.join(',') === 'Open record,Move,View 3D model', `popup buttons: ${btns.join(' · ')}`);
  await scan('popup');
  await shot('03-popup');
  await page.click('.feat-pop button:has-text("View 3D model")');
  await page.waitForSelector('dialog.viewer3d[data-loaded="true"]', { timeout: 20000 });
  ok(true, 'View 3D model in the popup opens the viewer');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog.viewer3d', { state: 'detached' });

  // Admin › 3D models
  await page.goto('http://localhost:8765/index.html#/admin/models');
  await page.waitForSelector('table.data tbody tr');
  ok((await page.textContent('table.data')).includes('ZZ Guitar model'), 'Admin › 3D models lists models with their asset');
  await page.click('table.data tbody tr:has-text("ZZ Guitar model")');
  await page.waitForSelector('.record-actions button:has-text("View 3D model")');
  ok(true, 'a model record opens the viewer too');
  await shot('02-admin-models');

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  failures++;
  console.error('  ✗ crashed:', e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
