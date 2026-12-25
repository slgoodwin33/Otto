// Record layouts (Samuel, Dec 25): a vehicle's Details show every spec, grouped, with units, empty ones as "—", and each group editable.
// Make / model come from one place (asset_vehicles), not twice.
//   node next/tests/layout_test.mjs     (WIDE=1 for desktop)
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
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-layout-${name}.png`), fullPage: false });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const sec = t => `.lv-section:has(h3:text-is("${t}"))`;

try {
  console.log(`Otto record layout test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:1');
  await page.waitForSelector('.lv-section');
  const heads = await page.$$eval('.lv-section h3', a => a.map(x => x.textContent));
  ok(['Identity', 'Engine', 'Fluids', 'Tires and wheels', 'Dimensions', 'Equipment', 'Recalls to check'].every(t => heads.includes(t)), `the vehicle layout's sections: ${heads.join(', ')}`);
  const engine = await page.textContent(sec('Engine'));
  ok(engine.includes('115 hp') && engine.includes('2.0 L') && engine.includes('ZZ 2.0L inline-4'), `specs show with their units: ${engine.replace(/\s+/g, ' ').slice(0, 120)}`);
  ok(engine.includes('Torque—') || /Torque\s*—/.test(engine), 'an empty spec shows as "—", so the gap is visible');
  const ident = await page.textContent(sec('Identity'));
  ok(ident.includes('ZZ Volkswagen') && ident.includes('ZZ Jetta') && ident.includes('2014'), 'make, model and year come from the vehicle record');
  const general = await page.$eval('.record-panel section.block:not(.lv-section) dl.fields', d => [...d.querySelectorAll('dt')].map(x => x.textContent));
  ok(!general.includes('Model') && !general.includes('Brand'), `make / model aren't shown twice: ${general.join(', ')}`);
  ok((await page.textContent(sec('Equipment'))).includes('ZZ Cruise control'), 'lists show (equipment)');
  ok((await page.textContent(sec('Recalls to check'))).includes('ZZ-001'), 'recalls to check show');
  ok((await page.textContent(sec('Other specs'))).includes('Oddities › cup holders'), 'a stored spec no field names still shows, under Other specs');
  await page.waitForTimeout(300);
  await scan('layout');
  await page.$eval(sec('Engine'), e => e.scrollIntoView());
  await shot('1-specs');

  // edit Engine: horsepower 115 → 120; the rest of specs is kept
  await page.click(`${sec('Engine')} button:has-text("Edit")`);
  await page.waitForSelector('form.lv-form');
  await page.fill('form.lv-form input[id$="engine-horsepower"]', '120');
  await scan('layout-edit');
  await shot('2-edit');
  await page.click('form.lv-form button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('form.lv-form'));
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/rest/v1/asset_vehicles').at(-1);
  ok(patch?.body?.specs?.engine?.horsepower === 120 && patch.body.specs.engine.name === 'ZZ 2.0L inline-4' && patch.body.specs.equipment?.length === 2,
    `saving writes the one change into specs and keeps the rest: ${JSON.stringify(patch?.body?.specs?.engine)}`);
  ok((await page.textContent(sec('Engine'))).includes('120 hp'), 'the section shows the new value');

  // edit a list: one per line
  await page.click(`${sec('Equipment')} button:has-text("Edit")`);
  await page.fill('form.lv-form textarea', 'ZZ Sunroof\nZZ Cruise control\nZZ Heated seats');
  await page.click('form.lv-form button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('form.lv-form'));
  ok(fixtures.asset_vehicles[0].specs.equipment.length === 3, 'a list edits one item per line');

  // a column (not JSON): odometer
  await page.click(`${sec('Registration and odometer')} button:has-text("Edit")`);
  await page.fill('form.lv-form input[id$="vehicle-mileage"]', '121500');
  await page.click('form.lv-form button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('form.lv-form'));
  ok(fixtures.asset_vehicles[0].mileage === 121500, 'a column field saves to its column');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
