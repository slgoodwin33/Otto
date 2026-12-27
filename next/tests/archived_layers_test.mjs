// Clearing the Layers panel (Samuel, Dec 27: "clear the layers … don't get rid of my work records"): a layer whose
// definition is archived stays in map_sets but leaves the panel; its records stay; a view whose layers are all archived leaves
// the picker, one with a layer still there stays.
//   node next/tests/archived_layers_test.mjs     (WIDE=1 for desktop)
import { serve, launch, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const def = (name, extra = {}) => ({ source: 'assets', where: [{ field: 'asset_class', op: 'eq', value: name }], style: { color: '#2F80ED', symbol: 'circle', size: 1 }, ...extra });
fixtures.map_sets.push(
  { id: 701, code: 'MS-00701', kind: 'layer', name: 'ZZ Old vehicle layer', definition: def('Vehicle', { archived: '2026-12-27' }), sort: 0 },
  { id: 702, code: 'MS-00702', kind: 'layer', name: 'ZZ Kept furniture layer', definition: def('Furniture'), sort: 1 },
  { id: 703, code: 'MS-00703', kind: 'view', name: 'ZZ View of archived only', definition: { layers: ['ms_701'], fit: true }, sort: 0 },
  { id: 704, code: 'MS-00704', kind: 'view', name: 'ZZ View with a kept layer', definition: { layers: ['ms_701', 'ms_702'], fit: true }, sort: 1 });

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
try {
  console.log(`Otto archived layers test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('#layersPanel .layer-row:not(.base-row):has-text("ZZ Kept furniture layer")');
  const txt = await page.textContent('#layersPanel');
  ok(!txt.includes('ZZ Old vehicle layer'), 'an archived layer is off the panel');
  ok(!!(await page.$('#layersPanel .base-row:has-text("Vehicle")')), 'its asset class is still listed, ready to make a fresh layer');
  ok(fixtures.map_sets.some(r => r.id === 701) && fixtures.v_asset_inventory.some(a => a.asset_class === 'Vehicle'), 'the archived layer is kept in the database, and its records stay');
  const opts = await page.$$eval('#layersPanel .pick-sel option', o => o.map(x => x.textContent));
  ok(!opts.includes('ZZ View of archived only') && opts.includes('ZZ View with a kept layer'), `a view of only archived layers leaves the picker; one with a kept layer stays (${opts.join(' | ')})`);
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
