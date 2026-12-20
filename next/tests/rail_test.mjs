// Map layout (Dec 19): one slim rail on the left of the map with Layers and Work, each opening its own left panel,
// one at a time; the layer list starts fresh (layers live in map_sets; the old map's layers are not drawn).
//   node next/tests/rail_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-rail-${name}.png`) });
const state = () => page.evaluate(() => ({ side: document.body.dataset.side,
  layers: !document.getElementById('layersPanel').hidden, work: !document.getElementById('pagePanel').hidden,
  exp: [...document.querySelectorAll('#sideRail [data-side]')].map(b => b.dataset.side + ':' + b.getAttribute('aria-expanded')).join(' ') }));
try {
  console.log(`Otto rail test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('#sideRail .rail-btn');
  await page.waitForTimeout(1200);
  ok((await page.$$eval('#sideRail .rail-label', l => l.map(x => x.textContent))).join(',') === 'Layers,Work', 'left rail has Layers and Work');
  let s = await state();
  ok(s.layers && !s.work && s.exp === 'layers:true work:false', `Map opens with the Layers panel: ${JSON.stringify(s)}`);
  const txt = await page.textContent('#layersPanel');
  ok(/No layers yet/.test(txt) && (await page.$$('#layersPanel .layer-row')).length === 0, 'layer list starts fresh (no earlier layers listed)');
  ok(!calls.some(c => c.path.endsWith('/map_layers')) && !calls.some(c => c.path.endsWith('/rpc/layer_geojson')), 'earlier layers are not loaded or drawn');
  ok(calls.some(c => c.path.endsWith('/map_sets')), 'layers come from map_sets');
  const v1 = await axe(page); ok(!v1 || v1.length === 0, `axe layers panel: ${JSON.stringify(v1)}`);
  await shot('1-layers');

  await page.click('#sideRail [data-side=work]');
  s = await state(); ok(!s.layers && s.work && s.exp === 'layers:false work:true', `Work replaces Layers (one at a time): ${JSON.stringify(s)}`);
  await shot('2-work');
  await page.click('#sideRail [data-side=work]');
  s = await state(); ok(!s.layers && !s.work && s.side === 'none', 'pressing the open one closes it: map only');
  await shot('3-none');

  await page.click('#modtabs .modtab[data-mod=money]');
  await page.waitForTimeout(800);
  s = await state(); ok(s.work && !s.layers, 'opening a module shows its page in Work');
  await page.click('#sideRail [data-side=layers]');
  s = await state(); ok(s.layers && !s.work, 'Layers from anywhere swaps the panel');
  await page.click('#layersPanel button:has-text("Add")');
  await page.waitForTimeout(300);
  ok(await page.$('#layersPanel select') !== null, 'Add opens the add-layer form in the Layers panel');
  await page.click('#sideRail [data-side=work]');
  await page.waitForTimeout(300);
  await page.reload(); await page.waitForTimeout(1200);
  s = await state(); ok(s.work && !s.layers, 'the open panel is remembered');
  const v2 = await axe(page); ok(!v2 || v2.length === 0, `axe work panel: ${JSON.stringify(v2)}`);
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
