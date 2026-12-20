// End-to-end check of the new Otto shell on Personal Database shapes. Usage: node next/tests/shell_test.mjs   (WIDE=1 for desktop)
// Covers: sign-in, header (OTTO module menu) + page tabs, full-page modules, dashboards (Money's upcoming bills card), data tables
// (search, sort, filter), record panel tabs, global search, iPhone sheet, axe WCAG scan.
// Layers, work layers, the popup and the attribute table are in gis_test.mjs.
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
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const text = sel => page.textContent(sel);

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
  ok((await text('.form-msg')).includes('Invalid'), 'wrong password shows the server message');
  await page.fill('#si-pass', 'correct-password');
  await page.click('.signin-card button[type=submit]');
  await page.waitForSelector('.signin', { state: 'hidden' });
  ok(true, 'signs in');
  ok(calls.some(c => c.path.startsWith('/auth/v1/token')), 'sign-in goes to Supabase auth');

  // Header + tabs
  ok((await text('#ottoMenuBtn')).replace(/\s/g, '') === 'TTOMap', 'header: OTTO wordmark + current module');
  ok(await page.getAttribute('#ottoMenuBtn', 'aria-label') === 'Otto: Map. Show all modules', 'the menu button names the module');
  await page.click('#ottoMenuBtn');
  const mods = await page.$$eval('#modMenu .modtab', a => a.map(x => x.textContent));
  ok(mods.join(',') === 'Map,Money,Plan,Body,Kitchen,Assets,People,Places,Admin', `module menu: ${mods.join(' · ')}`);
  ok(await page.getAttribute('#modMenu .modtab[data-mod=map]', 'aria-current') === 'page', 'Map is current');
  ok(await page.evaluate(() => document.activeElement?.dataset.mod) === 'map', 'opening the menu focuses the current module');
  await page.keyboard.press('ArrowDown');
  ok(await page.evaluate(() => document.activeElement?.dataset.mod) === 'money', 'arrow keys move through the modules');
  await page.keyboard.press('End');
  ok(await page.evaluate(() => document.activeElement?.dataset.mod) === 'admin', 'End jumps to the last module');
  if (WIDE) await scan('module-menu');   // on iPhone the open menu covers the button panel, which axe reads as too-small targets
  await shot('02a-module-menu');
  await page.keyboard.press('Escape');
  ok(await page.isHidden('#modMenu') && await page.evaluate(() => document.activeElement?.id) === 'ottoMenuBtn', 'Escape closes the menu and returns focus');
  // iPad Safari: a tap does not focus the link, so focus leaves the menu (to nothing) before the click. It must still work.
  await page.click('#ottoMenuBtn');
  await page.evaluate(() => document.activeElement.blur());
  ok(await page.isVisible('#modMenu'), 'the menu stays open when focus leaves it without a target (Safari tap)');
  await page.click('#modMenu .modtab[data-mod=plan]');
  ok(await page.waitForFunction(() => document.body.dataset.mod === 'plan' && document.body.dataset.view === 'page', null, { timeout: 3000 }).then(() => true, () => false), 'tapping a module opens it');
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('#sideRail .rail-btn');
  ok((await page.$$eval('#sideRail .rail-label', l => l.map(x => x.textContent))).join(',') === 'Layers,Work,Basemaps,Locate,Fit all,3D,Table', 'one button panel on the left');
  ok(await page.$('#toolRail') === null, 'no right-hand tool rail');
  await page.waitForFunction(() => window.maplibregl && document.querySelector('.maplibregl-canvas'));
  await page.waitForTimeout(500);
  ok(calls.some(c => c.path.endsWith('/map_sets')), 'layers come from map_sets');
  ok(!calls.some(c => /layer_geojson|search_all|map_layers|custom_layers/.test(c.path)), 'no calls to the old new-database tables or RPCs');
  await scan('map');
  await shot('02-map');

  // Basemaps chooser
  await page.click('.rail-btn[aria-controls=basemapPanel]');
  await page.waitForSelector('#basemapPanel:not([hidden]) .bm-opt');
  ok((await page.$$eval('.bm-opt .bm-name', n => n.map(x => x.textContent))).join(',') === 'Dark gray,Light gray,Streets,Imagery', 'four basemaps');
  await scan('basemaps');
  await page.click('.bm-opt:has-text("Light gray")');
  ok((await page.getAttribute('.bm-opt:has-text("Light gray")', 'aria-checked')) === 'true', 'picking a basemap marks it');
  await page.keyboard.press('Escape');
  ok(await page.isHidden('#basemapPanel'), 'Escape closes Basemaps');
  await page.click('.rail-btn[aria-controls=basemapPanel]');
  await page.click('.bm-opt:has-text("Dark gray")');
  await page.keyboard.press('Escape');

  // Money overview (Recurring retired; upcoming bills & subscriptions card)
  await page.click('#ottoMenuBtn');
  await page.click('#modMenu .modtab[data-mod=money]');
  await page.waitForSelector('.page-dash .kpi');
  const kp = await page.$$eval('.kpi', t => t.map(x => x.textContent));
  ok(kp.some(t => t.startsWith('Cash') && t.includes('$1,235')), `Money key numbers: ${kp.join(' | ')}`);
  ok(kp.some(t => t.startsWith('Net worth') && t.includes('$589')), 'Net worth = accounts minus the credit card');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Overview,Transactions,Accounts', 'Money tabs: Overview, Transactions, Accounts (no Recurring)');
  await page.waitForSelector('.dash-card:has-text("Upcoming bills & subscriptions")');
  const up = await text('.dash-card:has-text("Upcoming bills & subscriptions")');
  ok(up.includes('ZZ Rent') && up.includes('ZZ Music') && up.indexOf('ZZ Music') < up.indexOf('ZZ Rent'), 'upcoming bills & subscriptions, soonest first');
  ok(up.includes('$1,596'), `the card totals the next 30 days: ${up.slice(0, 60)}`);
  await scan('money-overview');
  await shot('03-money-overview');

  // Transactions table
  await page.click('#pagetabs .pagetab:has-text("Transactions")');
  await page.waitForSelector('table.data tbody tr');
  ok(await page.$$eval('table.data tbody tr', r => r.length) === 3, 'transactions table shows 3 rows');
  ok((await text('table.data tbody')).includes('−$42.50'), 'money formatted with sign');
  ok((await text('table.data tbody')).includes('ZZ Paycheck'), 'merchant falls back to description');
  await page.fill('.search-field', 'coffee');
  await page.waitForFunction(() => document.querySelectorAll('table.data tbody tr').length === 1);
  ok(calls.filter(c => c.path.endsWith('/transactions') && c.query.or).pop()?.query.or.includes('merchant.ilike.*coffee*'), 'table search sends an ilike filter');
  await page.fill('.search-field', '');
  await page.waitForFunction(() => document.querySelectorAll('table.data tbody tr').length === 3);
  await page.click('th:has-text("Amount") .sort');
  await page.waitForTimeout(200);
  ok(calls.some(c => c.path.endsWith('/transactions') && c.query.order?.startsWith('amount_cents')), 'sorting asks the server');
  ok(calls.filter(c => c.path.endsWith('/transactions')).pop()?.query.select.startsWith('*,'), 'tables load every field (select=* plus embeds)');
  // Columns menu: every field, remembered
  await page.click('.page-table .colpick > summary');
  await page.waitForSelector('.colpick-menu input[aria-label="Show column Code"]');
  ok(await page.$$eval('.colpick-menu input', i => i.length) > 6, 'the Columns menu lists more fields than the default columns');
  await scan('columns-menu');
  await shot('04b-columns-menu');
  await page.check('.colpick-menu input[aria-label="Show column Code"]');
  await page.waitForSelector('.page-table th:has-text("Code")');
  ok((await text('.page-table table.data tbody')).includes('TX-00011'), 'turning a field on adds its column');
  ok(await page.isVisible('.colpick-menu'), 'the menu stays open while picking');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForSelector('.page-table table.data tbody tr');
  ok(await page.isVisible('.page-table th:has-text("Code")'), 'the column choice is remembered');
  await page.click('.page-table .colpick > summary');
  await page.click('.colpick-menu button:has-text("Defaults")');
  await page.waitForFunction(() => ![...document.querySelectorAll('.page-table th')].some(t => t.textContent === 'Code'));
  ok(true, 'Defaults puts the columns back');
  await page.keyboard.press('Escape');
  await scan('transactions');
  await shot('04-transactions');

  // Accounts
  await page.click('#pagetabs .pagetab:has-text("Accounts")');
  await page.waitForSelector('.acct-card');
  ok((await page.$$('.acct-card')).length === 2, 'Accounts shows one card per account');
  await page.waitForFunction(() => document.querySelectorAll('.page-accounts table.data tbody tr').length === 3);
  await page.click('.acct-card:has-text("ZZ Card")');
  await page.waitForFunction(() => document.querySelectorAll('.page-accounts table.data tbody tr').length === 1);
  ok(calls.some(c => c.path.endsWith('/transactions') && c.query.account_id === 'eq.2'), 'picking a card filters its transactions');
  await scan('accounts');
  await page.click('#pagetabs .pagetab:has-text("Transactions")');
  await page.waitForSelector('table.data tbody tr');

  // Record panel: four tabs
  await page.click('table.data tbody tr:has-text("ZZ Market Basket")');
  await page.waitForSelector('.record-title');
  ok((await text('.record-title')) === 'ZZ Market Basket', 'record panel opens with the title');
  ok((await page.evaluate(() => location.hash)) === '#/money/transactions/transaction:11', 'route carries the record');
  ok((await page.$$eval('.record-tab', t => t.map(x => x.textContent))).join(',') === 'Details,Work,Attachments,History', 'record tabs: Details, Work, Attachments, History');
  ok((await page.getAttribute('.record-tab:has-text("Details")', 'aria-selected')) === 'true', 'record opens on Details');
  ok((await text('.record-body')).includes('Groceries'), 'Details shows the category');
  await page.focus('.record-tab:has-text("Details")');
  await page.keyboard.press('ArrowRight');
  ok((await page.evaluate(() => document.activeElement.textContent)) === 'Work', 'arrow keys move between record tabs');
  ok(await page.isVisible('button:has-text("Show on map")'), 'record with a location offers Show on map');
  await page.click('.record-tab:has-text("Details")');
  await scan('record');
  await shot('05-record');
  if (WIDE) {   // move, resize and dock the panel
    await page.waitForTimeout(400);   // slide-in finished
    const flush = await page.$eval('#recordPanel', e => { const r = e.getBoundingClientRect(), s = e.parentElement.getBoundingClientRect(); return [r.right - s.right, r.top - s.top, r.bottom - s.bottom]; });
    ok(flush.every(d => Math.abs(d) < 2), `the record panel opens attached to the right edge, full height: ${flush}`);
    const before = await page.$eval('#recordPanel', e => e.getBoundingClientRect().left);
    const hb = await page.$eval('.record-kind', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width + 30, y: r.y + r.height / 2 }; });
    await page.mouse.move(hb.x, hb.y); await page.mouse.down(); await page.mouse.move(hb.x - 300, hb.y + 80, { steps: 6 }); await page.mouse.up();
    const after = await page.$eval('#recordPanel', e => e.getBoundingClientRect().left);
    ok(Math.abs(before - after - 300) < 4, `dragging the header moves the panel (${Math.round(before)} → ${Math.round(after)})`);
    await page.focus('.rp-grip'); await page.keyboard.press('Shift+ArrowRight');
    ok((await page.$eval('#recordPanel', e => e.getBoundingClientRect().width)) > 380, 'Shift + arrow on the grip resizes');
    await page.click('.rp-dock');
    await page.waitForTimeout(400);
    const docked = await page.$eval('#recordPanel', e => { const r = e.getBoundingClientRect(), s = e.parentElement.getBoundingClientRect(); return [r.right - s.right, r.top - s.top, r.bottom - s.bottom]; });
    ok(docked.every(d => Math.abs(d) < 2), `Dock puts it back flush on the right, full height: ${docked}`);
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('#recordPanel', { state: 'hidden' });
  ok(true, 'Escape closes the record (back one level)');

  // Global search (records + addresses)
  await page.fill('#globalSearch', 'market');
  await page.waitForSelector('#searchResults:not([hidden]) li[role=option]');
  const results = await page.$$eval('#searchResults li[role=option]', l => l.map(x => x.textContent));
  ok(results.some(r => r.includes('ZZ Market Basket')), `search finds records: ${results.join(' | ').slice(0, 120)}`);
  await scan('search');
  await shot('07-search');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.record-title');
  ok((await page.evaluate(() => location.hash)).includes('transaction:11'), 'Enter opens the first result');
  await page.click('.record-head .rp-close');
  await page.fill('#globalSearch', '191 Cabot');
  await page.waitForSelector('#searchResults li:has-text("191 Cabot Street")');
  ok(true, 'address results from the geocoder');
  await page.keyboard.press('Escape');

  // Assets (one asset inventory) + asset records
  await page.goto('http://localhost:8765/index.html#/assets/all');
  await page.waitForSelector('table.data tbody tr');
  ok((await text('table.data')).includes('ZZ Guitar') && (await text('table.data')).includes('Electric guitar'), 'Assets table reads v_asset_inventory');
  await page.waitForFunction(() => document.querySelectorAll('select.filter option').length >= 5);
  await page.selectOption('select.filter', 'Vehicle');
  await page.waitForFunction(() => document.querySelectorAll('table.data tbody tr').length === 1);
  ok(calls.some(c => c.path.endsWith('/v_asset_inventory') && c.query.asset_class === 'eq.Vehicle'), 'asset class filter (by name)');
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:3');
  await page.waitForSelector('.record-class');
  ok((await text('.record-class')) === 'Musical Instrument › Strings › Electric guitar', 'asset shows class › group › type');
  ok((await text('.record-body')).includes('Body wood') && (await text('.record-body')).includes('Alder'), 'Details shows the type\'s own fields');
  await page.click('.record-tab:has-text("Work")');
  await page.waitForSelector('.linked a:has-text("TD-00006")');
  ok(true, 'asset Work tab lists its tasks');
  await page.click('.record-tab:has-text("Attachments")');
  await page.waitForSelector('[role=tabpanel]:not([hidden]) h3:has-text("Documents")');
  ok(true, 'asset Attachments tab shows documents (and the 3D model block)');
  await scan('asset-record');
  await shot('11-asset-record');
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:1');
  await page.waitForSelector('.record-title:has-text("ZZ Jetta")');
  await page.click('.record-tab:has-text("History")');
  await page.waitForSelector('.history .hist');
  ok((await text('.history')).includes('Condition') && (await text('.history')).includes('fair'), 'History shows field changes from change_log');
  await page.click('.record-tab:has-text("Attachments")');
  await page.waitForSelector('[role=tabpanel]:not([hidden]) a:has-text("ZZ Jetta title")');
  ok(await page.getAttribute('[role=tabpanel]:not([hidden]) a:has-text("ZZ Jetta title")', 'href') === '#/assets/all/document:1',
    'the Jetta\'s title document is an attachment, opened over the page he is on (no Docs module)');
  await page.click('.record-tab:has-text("Work")');
  await page.waitForSelector('[role=tabpanel]:not([hidden]) table[aria-label="Service log"] tbody tr');
  const svc = await text('[role=tabpanel]:not([hidden]) table[aria-label="Service log"]');
  ok(svc.includes('ZZ oil') && svc.includes('135,000') && svc.includes('$65.00'), 'vehicle service log on the Work tab (date, service, odometer, cost)');
  await scan('vehicle-work');
  await shot('11b-vehicle-work');
  await page.click('.record-tab:has-text("Details")');
  await page.click('.record-head .rp-close');
  await page.goto('http://localhost:8765/index.html#/assets/all');
  await page.waitForSelector('table.data tbody tr');
  ok(await page.evaluate(() => document.body.dataset.view) === 'page' && await page.isHidden('#sheetHandle') && await page.isHidden('#sideRail'), 'Assets is a full page (no sheet handle, no button panel)');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Assets', 'Assets has one tab');
  await page.waitForSelector('.page-table .above .kpi');
  ok((await text('.page-table .above')).includes('Estimated value'), 'the inventory\'s key numbers sit above the table');
  // Closet is a saved filter
  await page.click('.seg-btn:has-text("Closet")');
  await page.waitForFunction(() => document.querySelectorAll('table.data tbody tr').length === 1 && document.querySelector('table.data tbody').textContent.includes('ZZ Tee'));
  ok(calls.some(c => c.path.endsWith('/v_asset_inventory') && c.query.asset_class === 'eq.Clothing'), 'Closet filters to clothing');
  ok((await text('table.data')).includes('ZZ Tee') && await page.isVisible('table.data th:has-text("Condition")'), 'Closet shows its own columns (condition, color)');
  ok((await page.evaluate(() => location.hash)) === '#/assets/closet', 'the address follows the saved filter');
  await scan('closet');
  await shot('11c-closet');
  await page.goto('http://localhost:8765/index.html#/assets/closet');
  await page.waitForFunction(() => document.querySelector('.seg-btn[aria-pressed=true]')?.textContent === 'Closet');
  ok(true, 'an old Closet link opens Assets with the Closet filter');
  await page.goto('http://localhost:8765/index.html#/assets/vehicle');
  await page.waitForSelector('table.data tbody tr');
  ok((await page.$eval('.pagetab[aria-current=page]', a => a.textContent)) === 'Assets', 'an old Vehicle log link lands on Assets');

  // Plan
  await page.goto('http://localhost:8765/index.html#/plan/today');
  await page.waitForSelector('.page-dash .kpi');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Today,Tasks,Projects,Calendar', 'Plan tabs');
  await page.waitForSelector('.dash-sec tr:has-text("ZZ Restring guitar")');
  ok(true, 'Today lists the overdue task');
  await scan('today');
  await shot('12-today');
  await page.click('#pagetabs .pagetab:has-text("Tasks")');
  await page.waitForSelector('.page-table table.data tbody tr');
  ok((await text('.page-table table.data')).includes('Repair'), 'Tasks show their activity');

  // Body
  await page.goto('http://localhost:8765/index.html#/body');
  await page.waitForSelector('.page-dash .kpi');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Overview,Workouts,Health', 'Body tabs: Overview, Workouts, Health');
  await page.waitForSelector('.page-dash figure.chart');
  ok(/Steps/.test(await page.$$eval('.page-dash .chart-title', a => a.map(x => x.textContent).join(' | '))), 'Body trends on the Overview');
  await scan('body');
  await shot('13-body');
  await page.click('#pagetabs .pagetab:has-text("Health")');
  await page.waitForSelector('.page-tables .seg-btn');
  ok((await page.$$eval('.page-tables .seg-btn', b => b.map(x => x.textContent))).join(',') === 'Daily,Sleep', 'Health holds Daily and Sleep');
  await page.waitForSelector('table.data tbody tr');
  ok((await text('table.data tbody')).includes('8,000'), 'Health opens on the daily table');
  await page.click('.seg-btn:has-text("Sleep")');
  await page.waitForFunction(() => document.querySelector('table.data tbody')?.textContent.includes('7h 00m'));
  ok(true, 'Sleep table shows hours and minutes');
  ok((await page.evaluate(() => location.hash)) === '#/body/sleep' && await page.isVisible('.page-tables .above figure.chart'), 'the address follows; the sleep chart sits above it');
  await scan('health');
  await shot('13b-health');
  await page.goto('http://localhost:8765/index.html#/body/health/sleep:30');
  await page.waitForSelector('.record-title');
  ok((await page.$eval('.seg-btn[aria-pressed=true]', b => b.textContent)) === 'Sleep', 'a sleep record link opens Health on the Sleep table');
  await page.click('.record-head .rp-close');

  // Kitchen: Shopping (list, pantry, foods) and Recipes (with the meal log)
  await page.goto('http://localhost:8765/index.html#/kitchen');
  await page.waitForSelector('.page-tables .seg-btn');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Shopping,Recipes', 'Kitchen tabs: Shopping, Recipes');
  ok((await page.$$eval('.page-tables .seg-btn', b => b.map(x => x.textContent))).join(',') === 'Shopping list,Pantry,Foods', 'Shopping holds the list, Pantry and Foods');
  await page.waitForSelector('.page-tables .above .kpi');
  ok((await text('.page-tables .above')).includes('To buy'), 'Kitchen\'s key numbers sit above Shopping');
  await scan('shopping');
  await shot('14-shopping');
  await page.goto('http://localhost:8765/index.html#/kitchen/pantry');
  await page.waitForFunction(() => document.querySelector('.seg-btn[aria-pressed=true]')?.textContent === 'Pantry');
  ok((await page.$eval('.pagetab[aria-current=page]', a => a.textContent)) === 'Shopping', 'an old Pantry link opens Shopping › Pantry');
  await page.click('#pagetabs .pagetab:has-text("Recipes")');
  await page.waitForSelector('.page-tables .seg-btn:has-text("Meal log")');
  ok((await page.$$eval('.page-tables .seg-btn', b => b.map(x => x.textContent))).join(',') === 'Recipes,Meal log', 'Recipes holds the meal log');
  await page.goto('http://localhost:8765/index.html#/kitchen/shopping');
  await page.waitForFunction(() => document.querySelector('.seg-btn[aria-pressed=true]')?.textContent);
  await page.click('#pagetabs .pagetab:has-text("Recipes")');
  await page.click('.seg-btn:has-text("Meal log")');
  await page.click('#pagetabs .pagetab:has-text("Shopping")');
  await page.click('#pagetabs .pagetab:has-text("Recipes")');
  await page.waitForFunction(() => document.querySelector('.seg-btn[aria-pressed=true]')?.textContent === 'Meal log');
  ok(true, 'a tab reopens on the table he picked last');

  // Places (was More): Places (with Zones) and Visits
  await page.goto('http://localhost:8765/index.html#/more');
  await page.waitForSelector('.page-tables .seg-btn');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Places,Visits', 'an old More link opens Places: Places, Visits');
  ok((await page.$$eval('.page-tables .seg-btn', b => b.map(x => x.textContent))).join(',') === 'Places,Zones', 'Places holds Zones');
  await page.waitForSelector('table.data tbody tr');
  ok((await text('table.data')).includes('ZZ Home'), 'Places lists places');
  await scan('places');
  await shot('15-places');

  // People, empty state, settings
  await page.goto('http://localhost:8765/index.html#/people');
  await page.waitForSelector('table.data tbody tr .avatar');
  ok((await text('table.data')).includes('zz.alex@example.com'), 'People opens on the contacts list');
  ok((await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent))).join(',') === 'Contacts,Gifts', 'People tabs: Contacts, Gifts (no Interactions)');
  await scan('contacts');
  await page.goto('http://localhost:8765/index.html#/body/workouts');
  await page.waitForSelector('.empty:not([hidden])');
  ok((await text('.empty')).includes('No workouts yet'), 'empty tables explain themselves');
  await page.goto('http://localhost:8765/index.html#/admin/settings');
  await page.waitForSelector('dl.fields');
  ok((await text('dl.fields')).includes('test@example.com'), 'settings shows the signed-in account');
  ok((await text('dl.fields')).includes('Personal Database (qqsexwiqhaaimxuswsei)'), 'settings: the app runs on Personal Database');
  await scan('settings');
  await shot('09-settings');

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  failures++;
  console.error('  ✗ crashed:', e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
