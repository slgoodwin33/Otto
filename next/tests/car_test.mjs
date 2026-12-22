// The car on the map (Samuel, Dec 21): an icon at the vehicle's spot, its 3D model when zoomed in close, tap → the vehicle.
// (The Money bits once here are in money_test.mjs, from OTTO: Money.)
//   node next/tests/car_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-car-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const JETTA = [-70.8800, 42.5584];

const PICK = 'otto.next.vehicle';   // LS_PICK in js/ui/vehicle.js
try {
  console.log(`Otto car + part 2 test (${tag})`);
  // the Jetta gets a model for this test (the harness serves a small .glb for any download)
  fixtures.models.push({ id: 10, code: 'MD-00010', asset_id: 1, name: 'ZZ Jetta model', file_path: 'app:models/jetta-2014.glb', file_bytes: 593820, file_type: 'glb', created_at: '2026-12-21T12:00:00Z' });
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForFunction(() => window.__ottoMap?.getSource('otto-cars'));
  await page.waitForFunction(() => window.__ottoMap.getSource('otto-cars').serialize().data.features?.length === 1);
  ok(true, 'the vehicle is on the map as a car (with no layers on)');
  // tap the icon
  if (!WIDE) await page.click('#sideRail [data-side=layers]').catch(() => {});
  await page.evaluate(c => window.__ottoMap.jumpTo({ center: c, zoom: 15 }), JETTA);
  await page.waitForTimeout(700);
  ok(await page.evaluate(() => window.__ottoMap.getFilter('otto-cars-icon')) == null, 'at zoom 15 it is the icon');
  const box = await page.$eval('#map canvas', c => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y }; });
  let p = await page.evaluate(c => window.__ottoMap.project(c), JETTA);
  await page.mouse.click(box.x + p.x, box.y + p.y);
  await page.waitForFunction(() => location.hash === '#/vehicle/overview');
  ok(await page.evaluate(k => localStorage.getItem(k), PICK) === '1', 'tapping the car opens Vehicle › Overview with that car picked');
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForFunction(() => window.__ottoMap?.getSource('otto-cars')?.serialize().data.features?.length === 1);
  await page.evaluate(c => window.__ottoMap.jumpTo({ center: c, zoom: 15 }), JETTA);
  await page.waitForTimeout(500);
  await scan('car');
  await shot('1-icon');
  // up close: the model replaces the icon
  await page.evaluate(c => window.__ottoMap.jumpTo({ center: c, zoom: 19, pitch: 55 }), JETTA);
  await page.waitForFunction(() => JSON.stringify(window.__ottoMap.getFilter('otto-cars-icon') || null).includes('!='), null, { timeout: 15000 });
  ok(true, 'zoomed in close, the icon gives way to the 3D model');
  await page.waitForTimeout(600);
  await shot('2-model');
  p = await page.evaluate(c => window.__ottoMap.project(c), JETTA);
  await page.evaluate(k => localStorage.removeItem(k), PICK);
  await page.mouse.click(box.x + p.x, box.y + p.y);
  await page.waitForFunction(() => location.hash === '#/vehicle/overview');
  ok(await page.evaluate(k => localStorage.getItem(k), PICK) === '1', 'tapping the model opens the vehicle too');

  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
