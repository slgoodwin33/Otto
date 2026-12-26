// Admin › Structure (Samuel, Dec 26): every field in one place. Pick a scope, edit a field (label, type, unit, choices,
// hidden), add a field (its key comes from where it is stored). No delete; a type change on a field with data asks first.
//   node next/tests/structure_test.mjs     (WIDE=1 for desktop)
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

try {
  console.log(`Otto structure test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin/structure');
  await page.waitForSelector('#structure-pick');
  ok(await page.$eval('#structure-pick', s => s.selectedOptions[0].textContent.startsWith('Every asset')), 'starts on the first scope with fields (Every asset)');
  const n = (await page.$$('.st-list .st-field')).length; ok(n === 3, `lists its fields (${n})`);
  ok(!(await page.$('button:has-text("Delete")')), 'no delete anywhere');
  await scan('structure');
  await page.screenshot({ path: path.join(shots, `${tag}-structure-1.png`), fullPage: true });

  // edit a field: label + choices; a type change on a field with data asks first
  await page.click('.st-row:has-text("Condition")');
  await page.waitForSelector('.st-edit');
  await page.waitForFunction(() => /hold a value|No record/.test(document.querySelector('.st-used')?.textContent || ''));
  const used = await page.textContent('.st-used');
  ok(/\d+ records? hold a value/.test(used), `shows how many records hold a value: ${used}`);
  await page.fill('.st-edit input[id$="-label"]', 'Shape');
  await page.fill('.st-edit textarea', 'mint\ngood\nworn');
  await page.click('.st-edit button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('.st-edit'));
  const cond = fixtures.fields.find(f => f.key === 'asset.condition');
  ok(cond.label === 'Shape' && cond.options.values.join() === 'mint,good,worn', 'label and choices saved to fields');
  let asked = null;
  page.once('dialog', d => { asked = d.message(); d.dismiss(); });
  await page.click('.st-row:has-text("Shape")');
  await page.selectOption('.st-edit select', 'text');
  await page.click('.st-edit button[type=submit]');
  await page.waitForTimeout(300);
  ok(asked?.includes('hold a value') && cond.type === 'choice', 'changing the type of a field with data asks first; No keeps it');
  await page.click('.st-edit button:has-text("Cancel")');

  // hide a field
  await page.click('.st-row:has-text("Brand")');
  await page.check('.st-edit input[type=checkbox]');
  await page.click('.st-edit button[type=submit]');
  await page.waitForSelector('.st-row:has-text("Brand") .badge');
  ok(fixtures.fields.find(f => f.key === 'asset.brand').hidden === true, 'hiding a field keeps it (and its values)');

  // add a field to an asset class: the key comes from its side table
  await page.selectOption('#structure-pick', { label: 'Vehicle (0)' });
  await page.fill('#st-new-label', 'Tire brand');
  ok((await page.textContent('.st-where')).includes('vehicle.specs.tire_brand'), 'a new field shows where it will be stored');
  await page.click('.st-add button[type=submit]');
  await page.waitForSelector('.st-row:has-text("Tire brand")');
  const tb = fixtures.fields.find(f => f.key === 'vehicle.specs.tire_brand');
  ok(tb?.scope === 'asset_class' && tb.asset_class_id === 1, 'added to fields for the Vehicle class');
  await page.fill('#st-new-label', 'Tire brand');
  await page.click('.st-add button[type=submit]');
  ok((await page.textContent('.st-add .form-msg')).includes('already'), 'the same field twice is refused');
  await scan('structure-vehicle');
  await page.screenshot({ path: path.join(shots, `${tag}-structure-2.png`), fullPage: true });
  ok(!calls.some(c => c.method === 'DELETE'), 'nothing deleted');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
