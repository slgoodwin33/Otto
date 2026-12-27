// Map in 3D like Apple Maps (Samuel, Dec 26): every base map starts flat; tilting turns on 3D (terrain, buildings), the 3D
// button follows; turning the map shows a compass that puts north up; flat again turns 3D off.
//   node next/tests/map3d_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const m = fn => page.evaluate(fn);
const ease = opts => page.evaluate(o => new Promise(r => { const map = window.__ottoMap; map.once('pitchend', r); map.easeTo({ ...o, duration: 100 }); setTimeout(r, 1500); }), opts);
const pressed = () => page.getAttribute('button[aria-label="3D terrain"]', 'aria-pressed');

try {
  console.log(`Otto 3D map test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded());
  await page.waitForTimeout(800);
  ok(await m(() => window.__ottoMap.getPitch()) === 0 && await pressed() === 'false', 'the map starts flat');
  ok(await m(() => window.__ottoMap.touchPitch.isEnabled() && window.__ottoMap.touchZoomRotate.isEnabled() && window.__ottoMap.dragRotate.isEnabled()),
    'two-finger tilt and rotate work without tapping 3D first');
  ok(await m(() => window.__ottoMap.getLayoutProperty('otto-buildings-3d', 'visibility')) === 'none', 'buildings are flat (hidden) in 2D');
  await ease({ pitch: 45 });
  await page.waitForTimeout(300);
  ok(await pressed() === 'true', 'tilting turns 3D on, and the 3D button shows it');
  ok(await m(() => window.__ottoMap.getLayoutProperty('otto-buildings-3d', 'visibility')) === 'visible' && await m(() => !!window.__ottoMap.getTerrain()),
    '3D buildings and terrain are on');
  await m(() => window.__ottoMap.setBearing(40));
  ok(!(await page.$eval('.map-compass', b => b.hidden)), 'turning the map shows the compass');
  await page.waitForTimeout(200);
  const v = await axe(page); if (v) ok(v.length === 0, `axe 3d map: ${v.length ? JSON.stringify(v) : 'no violations'}`);
  await page.screenshot({ path: path.join(shots, `${tag}-map3d.png`) });
  await page.click('.map-compass');
  await page.waitForFunction(() => Math.abs(window.__ottoMap.getBearing()) < 1 && document.querySelector('.map-compass')?.hidden, null, { timeout: 5000 }).catch(() => {});   // a slow machine eases slower
  ok(Math.abs(await m(() => window.__ottoMap.getBearing())) < 1 && await page.$eval('.map-compass', b => b.hidden), 'the compass puts north up and hides');
  await ease({ pitch: 0 });
  await page.waitForTimeout(300);
  ok(await pressed() === 'false' && await m(() => window.__ottoMap.getLayoutProperty('otto-buildings-3d', 'visibility')) === 'none', 'flat again turns 3D off');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
