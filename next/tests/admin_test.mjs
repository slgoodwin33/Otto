// Admin module (Samuel's spec, Dec 19): overview, import a CSV / GeoJSON as a new asset type (Otto guesses column types,
// he maps name / value / location and picks the class), the activity matrix, automations (schedule + field calculation,
// Run now, history), import history with Undo. Usage: node next/tests/admin_test.mjs (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
const tag = WIDE ? 'wide' : 'phone';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-admin-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const posts = table => calls.filter(c => c.method === 'POST' && c.path === `/rest/v1/${table}`);
const toastHas = t => page.waitForFunction(t => document.getElementById('toast')?.textContent.includes(t), t, { timeout: 5000 });
page.on('dialog', d => d.accept());

try {
  console.log(`Otto admin test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin');
  await page.waitForSelector('.tiles a.tile');
  const pages = await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent));
  ok(['Overview', 'Import', 'Activities', 'Automations', 'Import history'].every(p => pages.includes(p)), `Admin pages: ${pages.join(' · ')}`);
  ok(!pages.includes('Recurring'), 'no Recurring page');
  await page.waitForFunction(() => document.querySelectorAll('.tiles .tile').length === 6);
  ok(true, 'overview shows six data-health tiles');
  await scan('overview');
  await shot('01-overview');

  // ── Import a CSV as a new asset type
  await page.click('#pagetabs .pagetab:has-text("Import")');
  await page.waitForSelector('.drop-zone');
  await scan('import');
  const csv = 'Hydrant ID,Value,Latitude,Longitude,Coefficient,Outlet in,Installed,Working\n' +
    'ZZ H-101,"$1,200.50",42.55,-70.88,0.9,2.5,2001-05-04,yes\n' +
    'ZZ H-102,900,42.56,-70.87,0.8,2.5,1998-10-01,no\n' +
    'ZZ H-bad,100,142.5,-70.8,0.9,2.5,2000-01-01,yes\n';
  await page.setInputFiles('.page input[type=file]', { name: 'zz_hydrants.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.waitForSelector('.import-file');
  ok((await page.textContent('.import-file')).includes('3 rows · 8 columns'), 'CSV read: 3 rows, 8 columns (quoted comma kept)');
  ok(await page.inputValue('select >> nth=0') === 'Hydrant ID', 'name guessed from "Hydrant ID"');
  const typeOf = c => page.inputValue(`select[aria-label="Type of ${c}"]`);
  ok(await typeOf('Coefficient') === 'number' && await typeOf('Installed') === 'date' && await typeOf('Working') === 'bool',
    'column types guessed: number, date, yes/no');
  const sec4 = await page.textContent('section.block:has(h3:has-text("4."))');
  ok(sec4.includes('2 rows ready') && sec4.includes('Row 4: Latitude'), `preview flags the bad row: ${sec4.replace(/\s+/g, ' ')}`);
  await page.getByLabel('Asset class', { exact: true }).selectOption({ label: 'Vehicle' });
  await page.getByLabel('Asset group', { exact: true }).selectOption('');
  await page.getByLabel('New group name').fill('ZZ Water');
  await page.getByLabel('New asset type', { exact: true }).fill('ZZ Hydrant');
  await scan('import-mapping');
  await shot('02-import-mapping');
  await page.click('button:has-text("Import 2 assets")');
  await toastHas('2 assets imported');
  const type = posts('asset_types').pop()?.body;
  ok(type?.name === 'ZZ Hydrant' && type.field_defs.map(f => f.key).join() === 'coefficient,outlet_in,installed,working'
    && type.field_defs[0].type === 'number', `new asset type with its own fields: ${JSON.stringify(type?.field_defs)}`);
  ok(posts('asset_groups').pop()?.body.name === 'ZZ Water', 'new group made in the class');
  const assets = posts('assets').pop()?.body;
  ok(Array.isArray(assets) && assets.length === 2 && assets[0].item === 'ZZ H-101' && assets[0].estimated_value === 1200.5
    && assets[0].location_lat === 42.55 && assets[0].attributes.coefficient === 0.9 && assets[0].import_batch_id
    && assets[0].asset_type_id === fixtures.asset_types.at(-1).id, `assets posted in one batch: ${JSON.stringify(assets?.[0])}`);
  ok(posts('import_batches').pop()?.body.asset_type_id === fixtures.asset_types.at(-1).id, 'import batch logged with the type');

  // ── Activities matrix
  await page.goto('http://localhost:8765/index.html#/admin/activities');
  await page.waitForSelector('table[aria-label="Activities by asset class"]');
  await page.fill('input[aria-label="New activity name"]', 'ZZ Flushing');
  await page.fill('input[aria-label^="Default schedule"]', '12');
  await page.click('button:has-text("Add activity")');
  await page.waitForSelector('th:has-text("ZZ Flushing")');
  ok(posts('activities').pop()?.body.default_every_months === 12, 'new activity with a default schedule');
  await page.check('input[aria-label="ZZ Flushing for Furniture"]');
  await page.waitForSelector('input[aria-label="ZZ Flushing for Furniture: every N months"]');
  const link = posts('activity_asset_classes').pop()?.body;
  ok(link?.asset_class_id === 2 && link.every_months === 12, `ticking a class links it with the default months: ${JSON.stringify(link)}`);
  await scan('activities');
  await shot('03-activities');
  await page.uncheck('input[aria-label="ZZ Flushing for Furniture"]');
  await page.waitForSelector('input[aria-label="ZZ Flushing for Furniture: every N months"]', { state: 'detached' });
  ok(calls.some(c => c.method === 'DELETE' && c.path === '/rest/v1/activity_asset_classes'), 'unticking removes the link');

  // ── Automations: scheduled
  await page.goto('http://localhost:8765/index.html#/admin/automations');
  await page.waitForSelector('button:has-text("New automation")');
  await page.click('button:has-text("New automation")');
  await page.getByLabel('Name', { exact: true }).fill('ZZ Oil change');
  await page.getByLabel('Asset class', { exact: true }).selectOption({ label: 'Vehicle' });
  await page.getByLabel('Every (months)').fill('5');
  await page.getByLabel('Task title').fill('Oil change');
  await scan('automation-form');
  await shot('04-automation-form');
  await page.click('button:has-text("Add automation")');
  await page.waitForSelector('table[aria-label="Automations"] tr:has-text("ZZ Oil change")');
  const auto = posts('automations').pop()?.body;
  ok(auto?.kind === 'schedule' && auto.trigger.every_months === 5 && auto.asset_class_id === 1 && auto.action.title === 'Oil change',
    `scheduled automation saved: ${JSON.stringify(auto)}`);
  const row = await page.textContent('table[aria-label="Automations"] tr:has-text("ZZ Oil change")');
  ok(row.includes('Every 5 months') && row.includes('Vehicle assets') && row.includes('Task: Oil change'), 'list shows trigger, applies to, what it makes');
  await page.click('tr:has-text("ZZ Oil change") button:has-text("Run now")');
  await toastHas('Made 1 task');
  ok(calls.some(c => c.path === '/rest/v1/rpc/run_automation_now'), 'Run now calls run_automation_now');
  await page.click('tr:has-text("ZZ Oil change") button:has-text("History")');
  await page.waitForSelector('.auto-hist a:has-text("Task made for ZZ Jetta")');
  ok((await page.getAttribute('.auto-hist a', 'href')).startsWith('#/plan/tasks/task:'), 'history links to the task it made');
  await scan('automations');
  await shot('05-automations');
  await page.uncheck('input[aria-label="ZZ Oil change on"]');
  await page.waitForTimeout(300);
  ok(calls.some(c => c.method === 'PATCH' && c.path === '/rest/v1/automations' && c.body?.enabled === false), 'on/off switch saves');

  // ── Automations: field calculation + formula test
  await page.click('button:has-text("New automation")');
  await page.check('input[name=akind][value=field_calc]');
  await page.getByLabel('Name', { exact: true }).fill('ZZ Hydrant flow');
  await page.getByLabel('Field to set').fill('Flow GPM');
  await page.getByLabel('Formula', { exact: true }).fill('29.83 * coefficient * outlet_in^2 * sqrt(p)');
  await page.fill('#fxTest', '{"coefficient": 0.9, "outlet_in": 2.5, "p": 40}');
  await page.click('button:has-text("Test formula")');
  await toastHas('= 1,061.221');
  ok(true, 'Test formula shows the result (1,061.221 GPM)');
  await page.click('button:has-text("Add automation")');
  await page.waitForSelector('tr:has-text("ZZ Hydrant flow")');
  const calc = posts('automations').pop()?.body;
  ok(calc?.kind === 'field_calc' && calc.action.set === 'flow_gpm' && calc.trigger.on === 'save', `field calculation saved: ${JSON.stringify(calc?.action)}`);
  ok(!(await page.isVisible('tr:has-text("ZZ Hydrant flow") button:has-text("Run now")')), 'field calculations have no Run now');

  // ── Import history + Undo
  await page.goto('http://localhost:8765/index.html#/admin/history');
  await page.waitForSelector('table[aria-label="Imports"] tbody tr');
  ok((await page.textContent('table[aria-label="Imports"]')).includes('zz_hydrants.csv'), 'history lists the import');
  await scan('history');
  await shot('06-history');
  await page.click('table[aria-label="Imports"] button:has-text("Undo")');
  await page.waitForSelector('table[aria-label="Imports"] td:has-text("Undone")');
  const del = calls.find(c => c.method === 'DELETE' && c.path === '/rest/v1/assets');
  ok(del && /^eq\.\d+$/.test(del.query.import_batch_id), `Undo removes only that batch's assets: ${JSON.stringify(del?.query)}`);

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
