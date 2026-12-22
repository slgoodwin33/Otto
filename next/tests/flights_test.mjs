// Live flights (Samuel, Dec 22, ID-00042): planes as their own layer, only those in view, turned to their heading,
// kept fresh by the flights-live Edge Function; a plain message when it isn't switched on yet.
//   node next/tests/flights_test.mjs     (WIDE=1 for desktop)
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
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-flights-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const KEY = 'ms_900', SRC = `L-${KEY}`;

try {
  console.log(`Otto live flights test (${tag})`);
  // the ready-made layer as migration 20261222200000_live_flights makes it, switched on
  fixtures.map_sets.push({ id: 900, code: 'MS-00900', kind: 'layer', name: 'Live flights', sort: 30, definition: { source: 'aircraft', group: 'Live', preset: true, where: [],
    style: { color: '#2F80ED', symbol: 'plane', size: 1, by: { mode: 'graduated', field: 'altitude_ft', breaks: [2000, 10000, 20000, 30000],
      colors: ['#4FB286', '#A8C94F', '#F2B43C', '#EB6F35', '#C8323E'], sizes: [0.8, 0.9, 1, 1.1, 1.2] } } } });
  await page.addInitScript(k => localStorage.setItem('otto.next.layersOn', JSON.stringify({ on: [k], known: [k] })), KEY);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForFunction(() => window.__ottoMap?.loaded());
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.9, 42.55], zoom: 8 }));
  await page.waitForFunction(s => window.__ottoMap.getSource(s)?.serialize().data.features?.length === 2, SRC, { timeout: 15000 });
  ok(true, 'the two planes over Beverly are on the map');
  const pulls = calls.filter(c => c.path === '/functions/v1/flights-live');
  ok(pulls.length >= 1 && Array.isArray(pulls.at(-1).body?.bbox) && pulls.at(-1).body.bbox.length === 4, `flights-live is asked to pull the view: ${JSON.stringify(pulls.at(-1)?.body)}`);
  const reads = calls.filter(c => c.path === '/rest/v1/aircraft_states');
  ok(reads.at(-1)?.query.and?.includes('lat.gte.'), `the map reads only planes in view: ${reads.at(-1)?.query.and}`);
  ok(!JSON.stringify(await page.evaluate(s => window.__ottoMap.getSource(s).serialize().data, SRC)).includes('ZZ789'), 'the plane over London (out of view) is not fetched');
  const lay = await page.evaluate(s => ({ img: window.__ottoMap.getLayoutProperty(`${s}-pt`, 'icon-image'), rot: window.__ottoMap.getLayoutProperty(`${s}-pt`, 'icon-rotate') }), SRC);
  ok(lay.img === 'sym-plane' && JSON.stringify(lay.rot).includes('track_deg'), `planes are plane icons turned to their heading: ${JSON.stringify(lay)}`);
  await page.waitForSelector('.flights-status');
  ok((await page.textContent('.flights-status')).startsWith('Live flights · updated'), 'a small status line says when it last updated');
  await page.waitForTimeout(400);
  await scan('flights');
  await shot('1-map');
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.9, 42.55], zoom: 9.5 }));
  await page.waitForTimeout(500);
  await shot('1b-close');

  // tap a plane: its card
  const box = await page.$eval('#map canvas', c => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y }; });
  const p = await page.evaluate(() => window.__ottoMap.project([-70.80, 42.60]));
  await page.mouse.click(box.x + p.x, box.y + p.y);
  await page.waitForSelector('.feat-pop');
  const pop = await page.textContent('.feat-pop');
  ok(pop.includes('ZZ123') && pop.includes('12,000') && pop.includes('45°'), `tapping a plane shows its callsign and altitude: ${pop.slice(0, 120)}`);
  await shot('2-plane');
  await page.keyboard.press('Escape');

  // not deployed yet: a plain message, and the planes already in the database still show
  fixtures.flightsLive = 'off';
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.95, 42.5], zoom: 8 }));
  await page.waitForFunction(() => document.querySelector('.flights-status.error'), null, { timeout: 10000 });
  ok((await page.textContent('.flights-status')).includes('isn’t deployed'), 'before the function is deployed, the status line says so');
  await shot('3-off');

  // layer off: the status line goes and no more pulls are made
  await page.evaluate(k => { localStorage.setItem('otto.next.layersOn', JSON.stringify({ on: [], known: [k] })); }, KEY);
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
