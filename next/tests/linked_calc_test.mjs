// Linked-record and calculated field types, and the heading cone on the location dot (Samuel, Dec 26: field types; Apple Maps).
// A linked record holds another record's id and shows its name as a link; a calculated field is worked out from the record's
// other fields each time it is shown, never stored. The blue dot turns with the compass.
//   node next/tests/linked_calc_test.mjs     (WIDE=1 for desktop)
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
const { browser, page, errors, context } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
await context.grantPermissions(['geolocation', 'accelerometer', 'gyroscope', 'magnetometer']);
await context.setGeolocation({ latitude: 42.5584, longitude: -70.8801 });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };

const base = { unit: null, digits: null, hidden: false, scope: 'asset_class', entity: null, asset_class_id: 2, asset_type_id: null, activity_id: null, help: null };
fixtures.fields.push(
  { id: 95, key: 'asset.attributes.zz_gain', label: 'ZZ Gain', type: 'calc', sort: 95, ...base, unit: 'USD', options: { formula: '{asset.estimated_value} - {asset.purchase_price}' } },
  { id: 96, key: 'asset.attributes.zz_given_by', label: 'ZZ Given by', type: 'record', sort: 96, ...base, options: { target: 'person' } },
  { id: 97, key: 'asset.attributes.zz_per_year', label: 'ZZ Missing input', type: 'calc', sort: 97, ...base, options: { formula: '{asset.attributes.zz_nothing} * 2' } });
const furniture = fixtures.asset_classes.find(c => c.id === 2);
furniture.layout.sections.push({ title: 'ZZ Worked out', fields: [{ path: 'asset.attributes.zz_gain' }, { path: 'asset.attributes.zz_given_by' }, { path: 'asset.attributes.zz_per_year' }] });
const id = fixtures.v_asset_inventory.find(v => v.asset_class === 'Furniture').id;
const person = fixtures.people[0];

try {
  console.log(`Otto linked + calculated fields test (${tag})`);
  await page.goto(`http://localhost:8765/index.html#/assets/all/asset:${id}`);
  await page.waitForSelector('.lv-section:has(dt:text-is("ZZ Gain"))');
  await page.$eval('.lv-section:has(dt:text-is("ZZ Gain"))', el => el.classList.add('zz-calc'));
  const sec = '.lv-section.zz-calc';
  const txt = () => page.textContent(sec);
  ok(/Gain50 USD/.test(await txt()), `a calculated field is worked out from the record (500 − 450 = 50): ${(await txt()).replace(/\s+/g, ' ')}`);
  ok(!(await page.$(`${sec} button[aria-label="ZZ Gain: edit"]`)), 'a calculated field can\'t be typed into');
  ok(await page.$eval(`${sec} dl`, dl => [...dl.querySelectorAll('dt')].find(d => d.textContent === 'ZZ Missing input').nextElementSibling.textContent.trim()) === '—',
    'a formula missing a value shows —, not 0');

  // linked record: pick a person
  await page.click(`${sec} button[aria-label="ZZ Given by: edit"]`);
  await page.waitForFunction(s => document.querySelectorAll(`${s} .ip-edit select option`).length > 1, sec);
  const names = await page.$$eval(`${sec} .ip-edit select option`, o => o.map(x => x.textContent));
  ok(names.includes(person.name), `the picker lists people by name: ${names.join(', ')}`);
  await page.selectOption(`${sec} .ip-edit select`, String(person.id));
  await page.waitForFunction(s => !document.querySelector(`${s} .ip-edit`), sec);
  ok(fixtures.assets.find(a => a.id === id).attributes.zz_given_by === person.id, `the field holds the person's id (${fixtures.assets.find(a => a.id === id).attributes.zz_given_by})`);
  await page.waitForFunction(([s, n]) => [...document.querySelectorAll(`${s} a.lv-rec`)].some(a => a.textContent === n), [sec, person.name]);
  const href = await page.$eval(`${sec} a.lv-rec`, a => a.getAttribute('href'));
  ok(href === `#/people/people/person:${person.id}`, `it shows the person's name, linking to their record: ${href}`);
  ok(!!(await page.$(`${sec} button[aria-label="Change ZZ Given by"]`)), 'a Change button picks another');
  ok(fixtures.assets.find(a => a.id === id).attributes.zz_gain === undefined, 'the calculated value is never stored');

  // the section form shows the worked-out value and saves only what can be typed
  await page.click(`${sec} button[aria-label="Edit ZZ Worked out"]`);
  ok((await page.textContent('.lv-form')).includes('Worked out from other fields'), 'the section form shows the calculated value read-only');
  await page.click('.lv-form button[type=submit]');
  await page.waitForTimeout(300);
  ok(!calls.some(c => c.method === 'PATCH' && /zz_gain/.test(c.body || '')), 'saving the form writes nothing for the calculated field');
  await scan('linked-calc');
  await page.screenshot({ path: path.join(shots, `${tag}-linked-calc.png`) });

  // Structure: Links to, and a formula checked as it's typed
  await page.goto('http://localhost:8765/index.html#/admin/structure');
  await page.waitForSelector('#structure-pick');
  const furn = await page.$$eval('#structure-pick option', o => o.find(x => /^Furniture/.test(x.textContent))?.value);
  await page.selectOption('#structure-pick', furn);
  await page.click('.st-row:has-text("ZZ Gain")');
  await page.waitForSelector('.st-edit input[id$="-formula"]');
  ok(await page.isVisible('.st-edit input[id$="-formula"]') && !(await page.isVisible('.st-edit select[id$="-target"]')), 'a calculated field shows its formula (and no Links to)');
  ok(/Uses asset\.estimated_value, asset\.purchase_price/.test(await page.textContent('.st-edit [id$="-formula-hint"]')), 'it says which fields the formula uses');
  await page.fill('.st-edit input[id$="-formula"]', '{asset.estimated_value} - ');
  ok(/ends too soon/.test(await page.textContent('.st-edit [id$="-formula-hint"]')), 'a formula that can\'t be read says why as it is typed');
  await page.click('.st-edit button[type=submit]');
  ok(/ends too soon/.test(await page.textContent('.st-edit .form-msg')), 'and it isn\'t saved');
  await page.fill('.st-edit input[id$="-formula"]', 'round(({asset.estimated_value} - {asset.purchase_price}) / {asset.purchase_price} * 100, 1)');
  await page.click('.st-edit button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('.st-edit'));
  ok(fixtures.fields.find(f => f.id === 95).options.formula.startsWith('round('), 'a good formula is saved in the field\'s options');
  await scan('structure-calc');
  await page.click('.st-row:has-text("ZZ Given by")');
  await page.waitForSelector('.st-edit select[id$="-target"]');
  ok(await page.$eval('.st-edit select[id$="-target"]', s => s.value) === 'person' && await page.isVisible('.st-edit select[id$="-target"]'), 'a linked record shows what it links to');
  await page.screenshot({ path: path.join(shots, `${tag}-structure-linked.png`) });

  // the heading cone: locate, then the compass turns the dot
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.reload();
  await page.waitForSelector('button[aria-label="Show my location"]');
  await page.click('button[aria-label="Show my location"]');
  await page.waitForSelector('.me-marker .me-dot');
  ok(!(await page.$eval('.me-marker', e => e.classList.contains('has-heading'))), 'no cone before a heading is known');
  await page.evaluate(() => { const e = new Event('deviceorientation'); Object.defineProperty(e, 'webkitCompassHeading', { value: 90 }); dispatchEvent(e); });
  await page.waitForFunction(() => document.querySelector('.me-marker')?.classList.contains('has-heading'));
  const tf = await page.$eval('.me-marker', e => e.style.transform);
  const z = s => Number(s.match(/rotateZ\((-?[\d.]+)deg/)?.[1]);
  ok(z(tf) > 0 && z(tf) <= 90, `the cone turns toward the heading (rotateZ ${z(tf).toFixed(1)}°, smoothed)`);
  for (let i = 0; i < 25; i++) await page.evaluate(() => { const e = new Event('deviceorientation'); Object.defineProperty(e, 'webkitCompassHeading', { value: 90 }); dispatchEvent(e); });
  const tf2 = z(await page.$eval('.me-marker', e => e.style.transform));
  ok(Math.abs(Number(tf2) - 90) < 2, `settles on the compass heading, east (${Number(tf2).toFixed(1)}°)`);
  ok(await page.$eval('.me-marker', e => e.getAttribute('aria-label')) === 'You are here', 'the dot is still named for screen readers');
  await page.screenshot({ path: path.join(shots, `${tag}-heading-cone.png`) });
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
