// Admin › Layers (Samuel, Dec 26): one list of every layer source (layer_sources). Rename, move to a folder, set a zoom
// range, reorder, hide; the map and Add layer follow. Nothing is deleted.
//   node next/tests/admin_layers_test.mjs     (WIDE=1 for desktop)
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
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const row = key => fixtures.layer_sources.find(r => r.key === key);

try {
  console.log(`Otto admin layers test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin/layers');
  await page.waitForSelector('.ls-row');
  const n = (await page.$$('.ls-row')).length;
  ok(n === fixtures.layer_sources.length, `every layer source is listed (${n})`);
  ok((await page.textContent('.ls-row >> nth=1')).includes('Otto table · todos'), 'each says what it is and where its data is');
  await scan('admin-layers');
  await page.screenshot({ path: path.join(shots, `${tag}-admin-layers-1.png`), fullPage: true });

  // edit Places: folder, zoom range
  await page.click('.ls-row:has(.st-label:text-is("Places"))');
  await page.fill('.st-edit input[id$="-folder"]', 'ZZ My places');
  await page.fill('.st-edit input[id$="-zmin"]', '12');
  await page.fill('.st-edit input[id$="-zmax"]', '9');
  await page.click('.st-edit button[type=submit]');
  ok((await page.textContent('.st-edit .form-msg')).includes('below'), 'a zoom range the wrong way round is refused');
  await page.fill('.st-edit input[id$="-zmax"]', '20');
  await page.click('.st-edit button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('.st-edit'));
  ok(row('places').folder === 'ZZ My places' && row('places').min_zoom === 12 && row('places').max_zoom === 20, 'folder and zoom range saved');

  // hide Trips; reorder
  await page.click('.ls-row:has(.st-label:text-is("Trips"))');
  await page.check('.st-edit input[type=checkbox]');
  await page.click('.st-edit button[type=submit]');
  await page.waitForSelector('.ls-row:has(.st-label:has-text("Trips")) .badge');
  ok(row('trips').hidden === true, 'a source can be hidden');
  const firstBefore = await page.textContent('.ls-row >> nth=0');
  await page.click('button[aria-label^="Move"][aria-label$="down"] >> nth=0');
  await page.waitForFunction(b => document.querySelector('.ls-row')?.textContent !== b, firstBefore);
  ok(row('tasks').sort < row('assets').sort, 'moving one down swaps its order with the next');

  // Add layer follows: Trips isn't offered; Places sits in its new folder
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('#sideRail .rail-btn');
  await page.click('button:has-text("Add layer")');
  await page.waitForSelector('.ap-sec');
  const secs = await page.$$eval('.ap-sec', s => s.map(x => x.querySelector('h3').textContent + ':' + [...x.querySelectorAll('.ap-name')].map(n => n.textContent).join('|')));
  ok(!secs.join().includes('Trips'), 'a hidden source is not offered in Add layer');
  ok(secs.some(s => s.startsWith('ZZ My places:') && s.includes('Places')), `a source shows in its new folder: ${secs.find(s => s.includes('ZZ My'))}`);
  ok(!calls.some(c => c.method === 'DELETE'), 'nothing deleted');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
