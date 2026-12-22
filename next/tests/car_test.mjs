// The car on the map (Samuel, Dec 21): an icon at the vehicle's spot, its 3D model when zoomed in close, tap → the vehicle.
// Also part 2's shared bits: sync when Otto opens, charge reds, the Money table's Map button, an account card opens its details.
//   node next/tests/car_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, autoSync: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-car-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const JETTA = [-70.8800, 42.5584];

const PICK = 'otto.next.vehicle';   // LS_PICK in js/ui/vehicle.js
try {
  console.log(`Otto car + part 2 test (${tag})`);
  // the Jetta gets a model for this test (the harness serves a small .glb for any download)
  fixtures.models.push({ id: 10, code: 'MD-00010', asset_id: 1, name: 'ZZ Jetta model', file_path: 'u1/asset-1/zz-jetta.glb', file_bytes: 4096, file_type: 'glb', created_at: '2026-12-21T12:00:00Z' });
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForFunction(() => window.__ottoMap?.getSource('otto-cars'));
  await page.waitForFunction(() => window.__ottoMap.getSource('otto-cars').serialize().data.features?.length === 1);
  ok(true, 'the vehicle is on the map as a car (with no layers on)');
  const s1 = calls.find(c => c.path.endsWith('/plaid-sync'));
  ok(!!s1, 'opening Otto syncs the banks');
  await page.waitForFunction(() => /2 new transactions from your bank/.test(document.getElementById("toast")?.textContent || ""));
  ok(true, 'and says what came in');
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

  // Money › Transactions: charges are red, deeper the bigger; the Map button goes to the map
  fixtures.map_sets.push({ id: 900, code: 'MS-00900', kind: 'layer', name: 'ZZ Purchases', sort: 0, definition: { source: 'transactions', where: [], style: { color: '#1C9C8A', symbol: 'circle', size: 1 } } });
  await page.goto('http://localhost:8765/index.html#/money/transactions');
  await page.reload();
  await page.waitForSelector('table.data tbody tr');
  const reds = await page.$$eval('table.data tbody td.num', t => t.filter(x => /charge-\d/.test(x.className)).map(x => `${x.textContent}:${x.className.match(/charge-(\d)/)[1]}`));
  ok(reds.length >= 2 && reds.every(r => /^−/.test(r)), `charges are red by size: ${reds.join(', ')}`);
  ok(await page.$('table.data tbody td.pos') !== null, 'money in stays green');
  await scan('transactions-reds');
  await shot('3-reds');
  await page.click('.toolbar button:has-text("Map")');
  await page.waitForFunction(() => document.body.dataset.view === 'map');
  await page.waitForFunction(() => Math.abs(window.__ottoMap.getCenter().lng + 70.895) < 0.01, null, { timeout: 8000 });
  ok(true, "the table's Map button goes to the map and fits to the layer");
  // Money › Accounts: tapping an account opens its details
  await page.goto('http://localhost:8765/index.html#/money/accounts');
  await page.waitForSelector('.acct-card');
  const first = await page.$eval('.acct-card .acct-name', e => e.textContent);
  await page.click('.acct-card >> nth=0');
  await page.waitForSelector(`.record-title:has-text("${first}")`);
  ok((await page.$$eval('.page-accounts h3', l => l.some(x => /^Transactions · /.test(x.textContent)))) && /account:\d+$/.test(await page.evaluate(() => location.hash)), 'an account card opens its details and filters the transactions');
  await scan('account');
  await shot('4-account');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
