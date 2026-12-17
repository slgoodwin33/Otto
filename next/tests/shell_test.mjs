// End-to-end check of the new Otto shell. Usage: node next/tests/shell_test.mjs   (WIDE=1 for desktop)
// Covers: sign-in, header + module tabs + page tabs, map layers from layer_geojson, overview counts,
// data table (search, sort, filter), record side panel + Linked, attribute table, global search,
// iPhone sheet, axe WCAG scan. Screenshots go to next/tests/shots/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
const tag = WIDE ? 'wide' : 'phone';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };

const server = await serve(8765);
const { browser, page, errors } = await launch(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {});
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-${name}.png`) });
const violations = [];
const scan = async name => { const v = await axe(page); if (v) { violations.push(...v.map(x => ({ ...x, screen: name }))); ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); } };

try {
  console.log(`Otto shell test (${tag})`);
  await page.goto('http://localhost:8765/index.html');
  await page.waitForSelector('.signin-card');
  ok(await page.isVisible('.signin-card'), 'signed out → sign-in card over the map');
  await scan('signin');
  await shot('01-signin');

  await page.fill('#si-email', 'test@example.com');
  await page.fill('#si-pass', 'wrong-password');
  await page.click('.signin-card button[type=submit]');
  await page.waitForFunction(() => document.querySelector('.form-msg')?.textContent.length > 0);
  ok((await page.textContent('.form-msg')).includes('Invalid'), 'wrong password shows the server message');
  await page.fill('#si-pass', 'correct-password');
  await page.click('.signin-card button[type=submit]');
  await page.waitForSelector('.signin', { state: 'hidden' });
  ok(true, 'signs in');

  // Header + tabs
  const mods = await page.$$eval('#modtabs .modtab', a => a.map(x => x.textContent));
  ok(mods.join(',') === 'Map,Money,Plan,Body,Kitchen,Assets,People,Places,Docs,More,Admin', `module tabs: ${mods.join(' · ')}`);
  ok(await page.getAttribute('#modtabs .modtab[data-mod=map]', 'aria-current') === 'page', 'Map tab is current');
  await page.waitForSelector('.layer-row');
  const groups = await page.$$eval('.layer-group h3', h => h.map(x => x.textContent));
  ok(groups.includes('Your day') && groups.includes('Money'), `layer groups: ${groups.join(', ')}`);
  await page.waitForFunction(() => window.maplibregl && document.querySelector('.maplibregl-canvas'));
  await page.waitForFunction(() => [...document.querySelectorAll('.layer-n')].some(e => e.textContent === '3'));
  ok(true, 'places layer reports 3 features from layer_geojson');
  const lg = calls.find(c => c.path.endsWith('/rpc/layer_geojson'));
  ok(lg && Array.isArray(lg.body.p_bbox) && lg.body.p_bbox.length === 4, 'layer_geojson called with a bbox');
  await page.waitForTimeout(600);
  await scan('map-layers');
  await shot('02-map-layers');

  // Toggle a layer
  await page.check('#lyr-spending');
  await page.waitForFunction(() => document.querySelector('#lyr-spending')?.closest('.layer-row')?.querySelector('.layer-n')?.textContent === '1');
  ok(true, 'turning on Purchases loads its features');

  // Money overview
  await page.click('#modtabs .modtab[data-mod=money]');
  await page.waitForSelector('.tiles .tile');
  await page.waitForFunction(() => [...document.querySelectorAll('.tile-num')].every(n => n.textContent !== '–'));
  const tiles = await page.$$eval('.tile', t => t.map(x => x.textContent));
  ok(tiles.some(t => t.startsWith('Transactions') && t.endsWith('3')), `Money overview counts: ${tiles.join(' | ')}`);
  const pages = await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent));
  ok(pages[0] === 'Overview' && pages.includes('Transactions') && pages.includes('Accounts'), `Money page tabs: ${pages.join(' · ')}`);
  await scan('money-overview');
  await shot('03-money-overview');

  // Transactions table
  await page.click('#pagetabs .pagetab:has-text("Transactions")');
  await page.waitForSelector('table.data tbody tr');
  ok(await page.$$eval('table.data tbody tr', r => r.length) === 3, 'transactions table shows 3 rows');
  ok((await page.textContent('table.data tbody')).includes('−$42.50'), 'money formatted with sign');
  ok((await page.textContent('table.data tbody')).includes('ZZ Paycheck'), 'merchant falls back to description');
  await page.waitForFunction(() => document.querySelectorAll('select.filter option').length >= 3);
  ok(true, 'account filter lists accounts');
  await scan('transactions');
  await shot('04-transactions');
  await page.fill('.search-field', 'coffee');
  await page.waitForFunction(() => document.querySelectorAll('table.data tbody tr').length === 1);
  const searchCall = calls.filter(c => c.path.endsWith('/transactions') && c.query.or).pop();
  ok(searchCall?.query.or.includes('merchant.ilike.*coffee*'), 'table search sends an ilike filter');
  await page.fill('.search-field', '');
  await page.waitForFunction(() => document.querySelectorAll('table.data tbody tr').length === 3);
  await page.click('th:has-text("Amount") .sort');
  await page.waitForTimeout(200);
  const sortCall = calls.filter(c => c.path.endsWith('/transactions') && c.query.order?.startsWith('amount_cents')).pop();
  ok(!!sortCall, `sorting asks the server: ${sortCall?.query.order}`);

  // Record panel
  await page.click('table.data tbody tr:has-text("ZZ Market Basket")');
  await page.waitForSelector('.record-title');
  ok((await page.textContent('.record-title')) === 'ZZ Market Basket', 'record panel opens with the title');
  ok((await page.evaluate(() => location.hash)) === '#/money/transactions/transaction:11', 'route carries the record');
  ok((await page.getAttribute('.record-tab:has-text("Details")', 'aria-selected')) === 'true', 'record opens on the Details tab');
  await page.click('.record-tab:has-text("Linked")');
  await page.waitForFunction(() => document.querySelector('.linked a'));
  ok(await page.isVisible('.linked a'), 'Linked tab shows its list');
  ok((await page.textContent('.linked')).includes('Place #3'), 'Linked tab shows the linked place');
  await page.focus('.record-tab:has-text("Linked")');
  await page.keyboard.press('ArrowLeft');
  ok((await page.evaluate(() => document.activeElement.textContent)) === 'Details' && await page.isHidden('.linked'), 'arrow keys move between record tabs');
  ok(await page.isVisible('button:has-text("Show on map")'), 'record with a location offers Show on map');
  await scan('record');
  await shot('05-record');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#recordPanel', { state: 'hidden' });
  ok(true, 'Escape closes the record (back one level)');

  // Attribute table
  await page.click('#modtabs .modtab[data-mod=map]');
  await page.click('.rail-btn[aria-label="Attribute table"]');
  await page.waitForSelector('#attrTable:not([hidden]) table.data tbody tr');
  ok((await page.$$eval('#attrTable tbody tr', r => r.length)) >= 1, 'attribute table lists features');
  await page.selectOption('#attrTable select', 'places');
  await page.waitForFunction(() => document.querySelectorAll('#attrTable tbody tr').length === 3);
  await shot('06-attribute-table');
  await page.click('#attrTable tbody tr:has-text("ZZ Work")');
  await page.waitForSelector('.record-title');
  ok((await page.evaluate(() => location.hash)).endsWith('place:2'), 'attribute table row opens the place record');
  await page.click('.record-head button');
  await page.click('#attrTable .attr-head button[aria-label="Close attribute table"]');

  // Global search
  await page.fill('#globalSearch', 'market');
  await page.waitForSelector('#searchResults:not([hidden]) li[role=option]');
  const results = await page.$$eval('#searchResults li[role=option]', l => l.map(x => x.textContent));
  ok(results.some(r => r.includes('ZZ Market Basket')) && results.some(r => r.includes('ZZ Market')), `search finds records: ${results.length} results`);
  await scan('search');
  await shot('07-search');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.record-title');
  ok((await page.evaluate(() => location.hash)).includes('transaction:11'), 'Enter opens the first result');
  await page.click('.record-head button');

  // Address search
  await page.fill('#globalSearch', '191 Cabot');
  await page.waitForSelector('#searchResults li:has-text("191 Cabot Street")');
  ok(true, 'address results from the geocoder');
  await page.keyboard.press('Escape');

  // Things + phone sheet
  await page.goto('http://localhost:8765/index.html#/things/all');
  await page.waitForSelector('table.data tbody tr');
  ok((await page.textContent('table.data')).includes('ZZ Guitar'), 'deep link to Assets › All assets');
  ok((await page.textContent('table.data')).includes('ZZ Electric guitar'), 'asset table shows group and type');

  // Task record: the activity's layout as Details sections
  await page.goto('http://localhost:8765/index.html#/plan/tasks/task:5');
  await page.waitForSelector('.record-title');
  const task = await page.textContent('.record-body');
  ok((await page.textContent('.record-class')) === 'ZZ Errands › ZZ Restring', 'task shows its area › activity');
  ok(task.includes('Parts') && task.includes('Ernie Ball 10s') && task.includes('$8.99'), 'Details shows the activity sections with values');
  ok(task.includes('Check') && task.includes('Tuned after'), 'empty layout fields still show');
  await scan('task-record');
  await shot('10-task-record');

  // Asset record: type layout + open tasks on the asset
  await page.goto('http://localhost:8765/index.html#/things/all/thing:7');
  await page.waitForSelector('.record-class');
  ok((await page.textContent('.record-class')) === 'ZZ Instruments › ZZ Electric guitar', 'asset shows its group › type');
  ok((await page.textContent('.record-body')).includes('Body wood'), 'asset Details shows the type attributes');
  await page.click('.record-tab:has-text("Linked")');
  await page.waitForSelector('.linked a:has-text("T-00005")');
  ok(true, 'asset Linked tab lists its open tasks');
  await scan('asset-record');
  await shot('11-asset-record');
  await page.click('.record-head button');

  // Activity library
  await page.goto('http://localhost:8765/index.html#/plan/activities');
  await page.waitForSelector('table.data tbody tr');
  await page.click('table.data tbody tr:has-text("ZZ Restring")');
  await page.waitForSelector('.record-title');
  ok((await page.textContent('.record-body')).includes('Money'), 'activity record previews its field layout');
  await page.click('.record-head button');
  await page.goto('http://localhost:8765/index.html#/things/all');
  await page.waitForSelector('table.data tbody tr');
  if (!WIDE) {
    ok(await page.getAttribute('#pagePanel', 'data-size') === 'full', 'phone: table pages open the sheet full');
    await page.click('#sheetHandle');
    ok(await page.getAttribute('#pagePanel', 'data-size') === 'peek', 'phone: handle collapses the sheet to show the map');
    await shot('08-phone-sheet-peek');
  }

  // Empty state + settings
  await page.goto('http://localhost:8765/index.html#/body/workouts');
  await page.waitForSelector('.empty:not([hidden])');
  ok((await page.textContent('.empty')).includes('No workouts yet'), 'empty tables explain themselves');
  await page.goto('http://localhost:8765/index.html#/admin/settings');
  await page.waitForSelector('dl.fields');
  ok((await page.textContent('dl.fields')).includes('test@example.com'), 'settings shows the signed-in account');
  await scan('settings');
  await shot('09-settings');

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  failures++;
  console.error('  ✗ crashed:', e.message);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
