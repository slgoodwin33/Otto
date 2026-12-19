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
  // the earlier layers are hidden in the app now (fresh start); this test keeps exercising the layer engine with them
  await page.addInitScript(() => localStorage.setItem('otto.next.earlierLayers', '1'));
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
  ok(mods.join(',') === 'Map,Money,Plan,Health,Kitchen,Assets,People,Docs,More,Admin', `module tabs: ${mods.join(' · ')}`);
  ok(await page.getAttribute('#modtabs .modtab[data-mod=map]', 'aria-current') === 'page', 'Map tab is current');
  await page.waitForSelector('.layer-row');
  await page.waitForSelector('.layer-class label');
  const groups = await page.$$eval('.layer-class-name, .layer-class label', h => h.map(x => x.textContent));
  ok(groups.includes('Your day') && groups.includes('Money') && groups.includes('ZZ Instruments'), `layer groups (assets by class first): ${groups.join(', ')}`);
  ok(await page.isChecked('#lyr-asset_2'), 'asset group ZZ Electric guitar is a layer under its class');
  const rail = await page.$$eval('#toolRail .rail-label', l => l.map(x => x.textContent));
  ok(rail.join(',') === 'Basemaps,Locate,Fit all,3D,Table', `map tools on the right: ${rail.join(' · ')}`);
  const side = await page.$$eval('#sideRail .rail-label', l => l.map(x => x.textContent));
  ok(side.join(',') === 'Layers,Work', `left rail: ${side.join(' · ')}`);
  await page.waitForFunction(() => window.maplibregl && document.querySelector('.maplibregl-canvas'));
  await page.waitForFunction(() => [...document.querySelectorAll('.layer-n')].some(e => e.textContent === '3'));
  ok(true, 'places layer reports 3 features from layer_geojson');
  const lg = calls.find(c => c.path.endsWith('/rpc/layer_geojson'));
  ok(lg && Array.isArray(lg.body.p_bbox) && lg.body.p_bbox.length === 4, 'layer_geojson called with a bbox');
  await page.waitForTimeout(600);
  await scan('map-layers');
  await shot('02-map-layers');

  // Basemaps chooser
  await page.click('.rail-btn[aria-controls=basemapPanel]');
  await page.waitForSelector('#basemapPanel:not([hidden]) .bm-opt');
  ok((await page.textContent('#basemapTitle')) === 'Basemaps', 'Basemaps panel is titled Basemaps');
  ok((await page.$$eval('.bm-opt .bm-name', n => n.map(x => x.textContent))).join(',') === 'Dark gray,Light gray,Streets,Imagery', 'four basemaps');
  await scan('basemaps');
  await shot('02b-basemaps');
  await page.click('.bm-opt:has-text("Light gray")');
  ok((await page.getAttribute('.bm-opt:has-text("Light gray")', 'aria-checked')) === 'true', 'picking a basemap marks it');
  await page.keyboard.press('Escape');
  ok(await page.isHidden('#basemapPanel'), 'Escape closes Basemaps');
  await page.click('.rail-btn[aria-controls=basemapPanel]');
  await page.click('.bm-opt:has-text("Dark gray")');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.layer-row'));

  // Toggle a layer
  await page.check('#lyr-spending');
  await page.waitForFunction(() => document.querySelector('#lyr-spending')?.closest('.layer-row')?.querySelector('.layer-n')?.textContent === '1');
  ok(true, 'turning on Purchases loads its features');

  // Money overview
  await page.click('#modtabs .modtab[data-mod=money]');
  await page.waitForSelector('.page-dash .kpi');
  const kp = await page.$$eval('.kpi', t => t.map(x => x.textContent));
  ok(kp.some(t => t.startsWith('Cash') && t.includes('$1,235')), `Money dashboard key numbers: ${kp.join(' | ')}`);
  ok(kp.some(t => t.startsWith('Net worth') && t.includes('$589')), 'Net worth = all accounts minus what is owed');
  const mt = await page.$$eval('.page-dash .chart-title', a => a.map(x => x.textContent).join(' | '));
  ok(/Cash flow/.test(mt) && /Spending by category/.test(mt) && /Net worth/.test(mt), `Money charts: ${mt}`);
  const flowRows = await page.$$eval('.page-dash figure.chart table.sr-only', t => t[0].textContent);
  ok(flowRows.includes('Money in') && flowRows.includes('$825'), 'Cash flow lists money in and out per month');
  const pages = await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent));
  ok(pages.join(',') === 'Overview,Transactions,Accounts,Recurring', `Money page tabs: ${pages.join(' · ')}`);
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

  // Accounts: cards on top, one picks the transactions below
  await page.click('#pagetabs .pagetab:has-text("Accounts")');
  await page.waitForSelector('.acct-card');
  ok((await page.$$('.acct-card')).length === 2, 'Accounts shows one card per account');
  await page.waitForFunction(() => document.querySelectorAll('.page-accounts table.data tbody tr').length === 3);
  await page.click('.acct-card:has-text("ZZ Card")');
  await page.waitForFunction(() => document.querySelectorAll('.page-accounts table.data tbody tr').length === 1);
  ok(calls.some(c => c.path.endsWith('/transactions') && c.query.account_id === 'eq.2'), 'picking a card filters its transactions');
  ok((await page.getAttribute('.acct-card:has-text("ZZ Card")', 'aria-pressed')) === 'true', 'the picked card is marked');
  await scan('accounts');
  await shot('04b-accounts');
  await page.click('#pagetabs .pagetab:has-text("Transactions")');
  await page.waitForSelector('table.data tbody tr');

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
  if (WIDE) {   // move and dock the panel
    const before = await page.$eval('#recordPanel', e => e.getBoundingClientRect().left);
    const hb = await page.$eval('.record-kind', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width + 30, y: r.y + r.height / 2 }; });
    await page.mouse.move(hb.x, hb.y); await page.mouse.down(); await page.mouse.move(hb.x - 300, hb.y + 80, { steps: 6 }); await page.mouse.up();
    const after = await page.$eval('#recordPanel', e => e.getBoundingClientRect().left);
    ok(Math.abs(before - after - 300) < 4, `dragging the header moves the panel (${Math.round(before)} → ${Math.round(after)})`);
    await shot('05b-record-moved');
    await page.focus('.rp-grip'); await page.keyboard.press('Shift+ArrowRight');
    ok((await page.$eval('#recordPanel', e => e.getBoundingClientRect().width)) > 380, 'Shift + arrow on the grip resizes');
    await page.click('.rp-dock');
    ok(Math.abs((await page.$eval('#recordPanel', e => e.getBoundingClientRect().right)) - (1440 - 12)) < 3, 'Dock puts it back on the right');
  }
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
  await page.click('.record-head .rp-close');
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
  await page.click('.record-head .rp-close');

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
  await page.click('.record-head .rp-close');

  // Activity library (Admin)
  await page.goto('http://localhost:8765/index.html#/admin/activities/activity:3');
  await page.waitForSelector('.record-title');
  ok((await page.textContent('.record-body')).includes('Money'), 'activity record previews its field layout');
  await page.click('.record-head .rp-close');
  await page.goto('http://localhost:8765/index.html#/things/all');
  await page.waitForSelector('table.data tbody tr');
  if (!WIDE) {
    ok(await page.getAttribute('#pagePanel', 'data-size') === 'full', 'phone: table pages open the sheet full');
    await page.click('#sheetHandle');
    ok(await page.getAttribute('#pagePanel', 'data-size') === 'peek', 'phone: handle collapses the sheet to show the map');
    await shot('08-phone-sheet-peek');
  }

  // Plan › Today
  await page.goto('http://localhost:8765/index.html#/plan/today');
  await page.waitForSelector('.page-dash .kpi');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Today,Tasks,Projects,Sub-projects', 'Plan tabs: Today, Tasks, Projects, Sub-projects');
  await page.waitForSelector('.dash-sec tr:has-text("ZZ Restring guitar")');
  ok(true, 'Today lists the task due');
  await scan('today');
  await shot('12-today');
  await page.click('#pagetabs .pagetab:has-text("Sub-projects")');
  await page.waitForSelector('.page-table table.data tbody tr');
  ok((await page.textContent('.page-table table.data')).includes('ZZ Finish degree'), 'Sub-projects show what they are part of');
  ok(calls.some(c => c.path.endsWith('/projects') && c.query.parent_id === 'not.is.null'), 'Sub-projects asks for projects with a parent');

  // Health
  await page.goto('http://localhost:8765/index.html#/health');
  await page.waitForSelector('.page-dash .kpi');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Overview,Food,Sleep,History,Daily', 'Health tabs');
  await page.waitForSelector('.page-dash figure.chart');
  const healthCharts = await page.$$eval('.page-dash .chart-title', a => a.map(x => x.textContent).join(' | '));
  ok(/Steps/.test(healthCharts) && /Resting heart rate/.test(healthCharts) && /HRV/.test(healthCharts), `Health trends on the Overview: ${healthCharts}`);
  await scan('health');
  await shot('13-health');
  await page.click('#pagetabs .pagetab:has-text("Sleep")');
  await page.waitForSelector('.above figure.chart');
  ok((await page.textContent('.above')).includes('last 14 nights'), 'Sleep: last 14 nights above the table');
  await page.waitForSelector('table.data tbody tr');
  ok((await page.textContent('table.data tbody')).includes('7h 00m'), 'Sleep table shows hours and minutes');
  await scan('sleep');
  await shot('14-sleep');

  // People = contacts list
  await page.goto('http://localhost:8765/index.html#/people');
  await page.waitForSelector('table.data tbody tr .avatar');
  ok((await page.textContent('table.data')).includes('zz.alex@example.com'), 'People opens on the contacts list');
  await scan('contacts');
  await shot('15-contacts');

  // Empty state + settings
  await page.goto('http://localhost:8765/index.html#/health/history');
  await page.waitForSelector('.empty:not([hidden])');
  ok((await page.textContent('.empty')).includes('No history yet'), 'empty tables explain themselves');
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
