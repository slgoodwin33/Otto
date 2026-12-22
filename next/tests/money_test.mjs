// Money: sync on login, the Overview, transaction amounts (red by size), Transactions filters and Map button, account details.
//   node next/tests/money_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const size = WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {};
const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
const month = ago(0).slice(0, 7), prevDay = (() => { const d = new Date(); d.setDate(0); return d.toLocaleDateString('en-CA'); })();
const syncs = () => calls.filter(c => c.path === '/functions/v1/plaid-sync').length;
const stale = () => fixtures.v_bank_connections.forEach(b => { b.last_synced_at = new Date(Date.now() - 5 * 3600e3).toISOString(); b.status = 'good'; });

// one charge per size step, today; one last month; the harness's three rows stay
const T = (id, cents, extra = {}) => ({ id, code: `TX-000${id}`, transaction_date: ago(0), merchant: `ZZ Shop ${id}`, description: 'zz', amount_cents: cents, pending: false, account_id: 1, category_id: 1,
  location_lat: null, location_lon: null, location_city: null, exclude_from_budget: false, removed_at: null, category: { name: 'Groceries', kind: 'expense' }, account: { name: 'ZZ Checking' }, ...extra });
fixtures.transactions.unshift(T(51, -500), T(52, -1500), T(53, -3000), T(54, -6000, { location_lat: 42.55, location_lon: -70.88 }), T(55, -12000), T(56, -9900, { transaction_date: prevDay, account_id: 2, category_id: null, category: null, account: { name: 'ZZ Card' } }),
  T(57, -64577, { exclude_from_budget: true, merchant: 'ZZ Card payment' }));
fixtures.transactions.sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
fixtures.v_bill_status.push({ id: 3, name: 'ZZ Loan', amount_cents: 14508, status: 'overdue', next_due_on: ago(5), autopay: false });
fixtures.subscriptions.push({ id: 2, name: 'ZZ Rent sub', amount_cents: 150000, next_charge_on: ago(-10), status: 'active', recurring_bill_id: 1 },
  { id: 3, name: 'ZZ Old guess', amount_cents: 900, next_charge_on: ago(20), status: 'active', recurring_bill_id: null });
fixtures.map_sets.push({ id: 5, code: 'MS-00005', kind: 'layer', name: 'ZZ Spending map', sort: 0, definition: { source: 'transactions', preset: true, where: [{ field: 'amount_cents', op: 'lt', value: '0' }], style: { color: '#E5484D' } } });
stale();

const server = await serve(Number(process.env.PORT) || 8765);
const { browser, page, errors } = await launch(size);
const shot = (name, fullPage) => page.screenshot({ path: path.join(shots, `${tag}-money-${name}.png`), fullPage });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const text = sel => page.$eval(sel, e => e.textContent);
const go = async hash => { await page.goto(`http://localhost:${process.env.PORT || 8765}/index.html${hash}`); };
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 5000 });
try {
  console.log(`Otto money test (${tag})`);
  // ── sync on login
  await go('#/money/overview');
  await page.waitForSelector('.signin-card');
  ok(syncs() === 0, 'signed out: no sync');
  await page.fill('#si-email', 'zz-test@example.com'); await page.fill('#si-pass', 'zz-pass-123');
  await page.click('.signin-card button[type=submit]');
  await until(() => document.getElementById('toast')?.textContent.includes('2 new transactions'));
  ok(syncs() === 1, 'signing in syncs the banks once and says what came in');
  await page.reload(); await page.waitForSelector('.page-dash .kpi'); await page.waitForTimeout(400);
  ok(syncs() === 1, 'reopening right after does not sync again');
  stale();
  await page.reload(); await page.waitForSelector('.page-dash .kpi');
  await until(() => document.getElementById('toast')?.textContent.includes('2 new transactions'));
  ok(syncs() === 2, 'opening Otto with a stale sync syncs again');
  await until(() => /synced just now/.test(document.querySelector('.dash-sub')?.textContent));
  ok(true, 'the Overview refreshes itself after the sync');

  // ── overview
  const kp = await page.$$eval('.kpi', k => k.map(x => x.textContent));
  const spent = fixtures.transactions.filter(t => t.amount_cents < 0 && !t.exclude_from_budget && t.transaction_date.startsWith(month)).reduce((s, t) => s - t.amount_cents, 0);
  ok(kp.some(t => t.startsWith('Spent this month') && t.includes(`$${Math.round(spent / 100)}`)), `spent this month leaves out the card payment: ${kp.join(' | ')}`);
  ok(kp.some(t => t.startsWith('Left this week$22') && t.includes('of $70 planned')), 'left this week = planned − spent');
  const up = await text('.dash-card:has-text("Upcoming bills")');
  ok(/ZZ LoanOverdue/.test(up) && !up.includes('ZZ Rent sub') && !up.includes('ZZ Old guess'), `upcoming: overdue marked, a bill's own subscription and old guesses left out: ${up}`);
  ok((await text('.dash-card:has-text("Budget,")')).includes('over by $0.75'), 'budget says when a category is over');
  await scan('overview'); 
  await page.evaluate(() => { document.querySelector('#pageBody').scrollTop = 0; });
  await shot('1-overview');
  await page.evaluate(() => { const b = document.querySelector('#pageBody'); b.scrollTop = document.querySelector('.month-step').offsetTop - 60; });
  await shot('2-overview-month');
  await page.evaluate(() => { const b = document.querySelector('#pageBody'); b.scrollTop = b.scrollHeight; });
  await shot('3-overview-trends');
  await page.click('button[aria-label="Previous month"]');
  ok((await text('.month-step h3')).includes('$'), 'the month steps back');
  await page.click('.hbar:has-text("Uncategorized")');
  await page.waitForSelector('.page-table tbody tr');
  const q = () => calls.filter(c => c.path.endsWith('/transactions') && c.query.offset === '0').at(-1).query;
  ok(q().category_id === 'is.null' && q().and?.includes(`gte.${prevDay.slice(0, 7)}-01`), `a category opens its transactions for that month: ${q().category_id} ${q().and}`);
  ok(await page.$eval('select[aria-label="Filter by Category"]', s => s.selectedOptions[0].textContent) === 'Uncategorized', 'and the pickers show it');

  // ── amounts
  await go('#/money/transactions'); await page.reload();
  await page.waitForSelector('tr:has-text("ZZ Shop 55")');
  const lum = [];
  for (const id of [51, 52, 53, 54, 55]) lum.push(await page.$eval(`tr:has-text("ZZ Shop ${id}") td.charge-${id - 50}`, e => { const [r, g, b] = getComputedStyle(e).color.match(/\d+/g).map(Number); return r > g + 30 && r > b + 30 ? r + g + b : NaN; }));
  ok(lum.every((v, i) => !i || v < lum[i - 1]), `charges are red, darker as they grow: ${lum}`);
  ok(await page.$('tr:has-text("ZZ Paycheck") td.amt.pos') !== null, 'money in is green');
  ok(await page.$eval('tr:has-text("ZZ Shop 55") td.amt', e => e.getBoundingClientRect().right <= innerWidth), 'the amount is in view without scrolling sideways');
  await scan('transactions'); await shot('4-transactions');

  // dark mode: still plainly red from the smallest charge up
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(300);
  const dark = [];
  for (const id of [51, 52, 53, 54, 55]) dark.push(await page.$eval(`tr:has-text("ZZ Shop ${id}") td.charge-${id - 50}`, e => getComputedStyle(e).color.match(/\d+/g).map(Number)));
  ok(dark.every(([r, g, b], i) => r - Math.max(g, b) >= 70 && (!i || g < dark[i - 1][1])), `dark mode charges are red, deeper as they grow: ${dark.join(' | ')}`);
  await scan('transactions dark'); await shot('4b-transactions-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // ── the Map button
  await page.click('.toolbar button:has-text("Map")');
  await until(() => document.body.dataset.view === 'map');
  await page.waitForTimeout(1200);
  const onMap = () => page.evaluate(() => { const m = window.__ottoMap, b = m.getBounds(); return { vis: m.getLayoutProperty('L-ms_5-pt', 'visibility'), all: [[-70.895, 42.57], [-70.88, 42.55]].every(c => b.contains(c)), zoom: m.getZoom(), seen: [[-70.895, 42.57], [-70.88, 42.55]].every(c => { const r = m.getCanvas().getBoundingClientRect(), p = m.project(c), panel = document.getElementById('layersPanel'); const e = document.elementFromPoint(r.left + p.x, r.top + p.y); return !!e && !panel.contains(e); }), sel: m.getSource('highlight').serialize().data.features.length }; });
  const a = await onMap();
  ok(a.vis === 'visible' && a.all && a.seen && a.zoom > 10, `Map goes to the map with the purchases on it: ${JSON.stringify(a)}`);
  await page.waitForTimeout(1500); await shot('5-map');
  await go('#/money/transactions');
  await page.waitForSelector('tr:has-text("ZZ Shop 54")');
  await page.fill('.search-field', 'Shop 54');
  await until(() => document.querySelectorAll('.page-table tbody tr').length === 1);
  await page.click('.toolbar button:has-text("Map")');
  await until(() => document.body.dataset.view === 'map');
  await page.waitForTimeout(1200);
  const b = await onMap();
  ok(b.sel === 1 && b.zoom > a.zoom, `a searched table shows only its rows, selected: ${JSON.stringify(b)}`);
  await go('#/money/transactions');
  await page.waitForSelector('tr:has-text("ZZ Shop 51")');
  await page.fill('.search-field', 'Shop 51');
  await until(() => document.querySelectorAll('.page-table tbody tr').length === 1);
  await page.click('.toolbar button:has-text("Map")');
  await until(() => document.getElementById('toast').textContent.includes('None of these have a location'));
  ok(await page.evaluate(() => document.body.dataset.view) === 'page', 'nothing to show: says so and stays put');

  // ── account details
  await go('#/money/accounts');
  await page.click('.acct-card:has-text("ZZ Card")');
  await page.waitForSelector('#recordPanel .acct-details .kpi');
  ok(await page.evaluate(() => location.hash) === '#/money/accounts/account:2', 'one click opens the account');
  const det = await text('.acct-details');
  ok(det.startsWith('Owed$645.77') && det.includes('ZZ Coffee') && !det.includes('ZZ Market Basket'), `its details and its own transactions: ${det.slice(0, 160)}`);
  ok(await page.getAttribute('.acct-card:has-text("ZZ Card")', 'aria-pressed') === 'true', 'the card is marked');
  await page.waitForTimeout(400);
  await scan('account details'); await shot('6-account');
  await page.click('.rp-close');
  await until(() => document.querySelectorAll('.page-accounts tbody tr').length === 2);
  ok(await page.isVisible('button:has-text("Show all accounts")'), 'closing it keeps the table on that account');
  await shot('7-accounts');
  await page.click('button:has-text("Show all accounts")');
  await until(() => document.querySelectorAll('.page-accounts tbody tr').length > 5);
  ok(true, 'Show all accounts clears it');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); await shot('crash').catch(() => {}); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
