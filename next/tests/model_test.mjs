// 3D models: an asset's record → View 3D model (real <model-viewer> rendering a generated GLB),
// adding a model to a place, file checks, the Admin › 3D models page.
// Usage: node next/tests/model_test.mjs (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, makeGLB } from './harness.mjs';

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

try {
  console.log(`Otto 3D model test (${tag})`);
  // Asset with a model: quick button by Show on map + Details block
  await page.goto('http://localhost:8765/index.html#/things/all/thing:7');
  await page.waitForSelector('.model-block button:has-text("View 3D model")');
  ok(await page.isVisible('.quick3d button:has-text("3D model")'), 'asset record has a 3D model button next to Show on map');
  ok((await page.textContent('.model-block')).includes('ZZ Guitar model'), 'Details shows the model name and size');
  await scan('asset-with-model');
  await page.click('.quick3d button');
  await page.waitForSelector('dialog.viewer3d[open]');
  await page.waitForSelector('dialog.viewer3d[data-loaded="true"]', { timeout: 20000 });
  ok(true, 'viewer loads model-viewer and renders the GLB from the private bucket');
  ok(calls.some(c => c.path === '/storage/v1/object/models/u1/thing-7/zz-guitar.glb'), 'model file fetched with the signed-in session');
  ok(!(await page.isDisabled('#v3dReset')), 'Reset view is ready once the model loads');
  await page.waitForTimeout(400);
  await scan('viewer');
  await shot('01-viewer');
  // Reset view puts the camera back after it has been turned (drag-to-turn is the library's own;
  // headless Chromium delivers the pointer events but doesn't drive its orbit, so turn it in code)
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

  // Place without a model: add one
  await page.goto('http://localhost:8765/index.html#/places/places/place:1');
  await page.waitForSelector('.model-block button:has-text("Add 3D model")');
  ok(!(await page.isVisible('.quick3d button')), 'no quick 3D button when there is no model');
  await page.setInputFiles('.model-block input[type=file]', { name: 'ZZ farmhouse.glb', mimeType: 'model/gltf-binary', buffer: makeGLB() });
  await page.waitForSelector('.model-block button:has-text("View 3D model")');
  const up = calls.filter(c => c.method === 'POST' && c.path.startsWith('/storage/v1/object/models/u1/place-1/')).pop();
  ok(!!up && /ZZ-farmhouse\.glb$/.test(up.path), `file uploaded into the user's folder: ${up?.path}`);
  const row = calls.filter(c => c.method === 'POST' && c.path === '/rest/v1/models').pop()?.body;
  ok(row?.place_id === 1 && row.file_bytes > 0 && row.source === 'upload' && !('thing_id' in row), `model row saved for the place: ${JSON.stringify(row)}`);
  ok(await page.isVisible('.quick3d button'), 'quick 3D button appears after adding');

  // File checks
  await page.setInputFiles('.model-block input[type=file]', { name: 'zz.obj', mimeType: 'text/plain', buffer: Buffer.from('v 0 0 0') });
  await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('.glb'));
  ok(true, 'non-glTF files are refused with a reason');
  await page.setInputFiles('.model-block input[type=file]', { name: 'zz.gltf', mimeType: 'model/gltf+json',
    buffer: Buffer.from(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'zz.bin', byteLength: 4 }] })) });
  await page.waitForFunction(() => document.getElementById('toast')?.textContent.includes('separate files'));
  ok(true, '.gltf with external files is refused (export as one .glb)');

  // Map popup: tap the asset on the map → fields, Open record, View 3D model
  await page.evaluate(() => localStorage.setItem('otto.next.earlierLayers', '1'));   // asset layers are hidden by default now (fresh start)
  await page.goto('http://localhost:8765/index.html#/map/layers'); await page.reload();
  await page.waitForFunction(() => !!window.__ottoMap?.getLayer('L-asset_2-pt'));
  await page.evaluate(() => { const m = window.__ottoMap; m.jumpTo({ center: [-70.88, 42.5584], zoom: 15 });
    // move the asset into the part of the map not covered by the page panel (left on desktop, bottom sheet on phone)
    const c = m.getCanvas().getBoundingClientRect();
    m.panBy(innerWidth >= 900 ? [-c.width * 0.25, 0] : [0, c.height * 0.28], { animate: false }); });
  await page.waitForTimeout(600);
  const pt = await page.evaluate(() => { const r = window.__ottoMap.getCanvas().getBoundingClientRect();
    const p = window.__ottoMap.project([-70.88, 42.5584]); return { x: r.left + p.x, y: r.top + p.y }; });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForSelector('.feat-pop .pop-actions button:has-text("View 3D model")');
  const popText = await page.textContent('.feat-pop');
  ok(popText.includes('ZZ Guitar') && popText.includes('Brand'), 'tapping an asset shows a popup with its fields');
  const btns = await page.$$eval('.feat-pop .pop-actions button', b => b.map(x => x.textContent));
  ok(btns.join(',') === 'Open record,View 3D model', `popup has just two buttons: ${btns.join(' · ')}`);
  ok(!(await page.isVisible('.record-title')), 'the record page does not open until asked');
  await scan('popup');
  await shot('03-popup');
  await page.click('.feat-pop button:has-text("View 3D model")');
  await page.waitForSelector('dialog.viewer3d[data-loaded="true"]', { timeout: 20000 });
  ok(true, 'View 3D model in the popup opens the viewer');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog.viewer3d', { state: 'detached' });
  await page.click('.feat-pop button:has-text("Open record")');
  await page.waitForSelector('.record-title');
  ok((await page.evaluate(() => location.hash)) === '#/map/layers/thing:7' && !(await page.$('.feat-pop')), 'Open record opens the full record and closes the popup');

  // Admin › 3D models
  await page.goto('http://localhost:8765/index.html#/admin/models');
  await page.waitForSelector('table.data tbody tr');
  ok((await page.textContent('table.data')).includes('ZZ Guitar model'), 'Admin › 3D models lists models with their asset');
  await page.click('table.data tbody tr:has-text("ZZ Guitar model")');
  await page.waitForSelector('.record-body button:has-text("View 3D model")');
  ok(true, 'a model record opens the viewer too');
  await shot('02-admin-models');

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  failures++;
  console.error('  ✗ crashed:', e.message, (e.stack || '').split('\n').find(l => l.includes('model_test')));
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
