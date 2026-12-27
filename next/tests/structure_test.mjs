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
  await page.waitForFunction(() => /\d+ records? hold a value|No record holds/.test(document.querySelector('.st-used')?.textContent || ''));   // not the "Counting…" placeholder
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

  // classes, groups and types
  const tyClass = '.ty-class:has(summary strong:text-is("Furniture"))';
  await page.click(`${tyClass} summary`);
  ok((await page.textContent(`${tyClass} summary`)).includes('1 group'), 'each class says how many groups, types and assets it holds');
  await page.click(`${tyClass} .ty-add:not(.ty-group .ty-add) button`).catch(() => {});
  await page.fill(`${tyClass} > form.ty-add input`, 'ZZ Tables');
  await page.click(`${tyClass} > form.ty-add button`);
  await page.waitForFunction(() => /ZZ Tables/.test(document.querySelector('.types-admin')?.textContent || ''));
  const gNew = fixtures.asset_groups.find(g => g.name === 'ZZ Tables');
  ok(gNew?.class_id === 2, 'a group is added to its class');
  const grp = `${tyClass} .ty-group:has(strong:text-is("ZZ Tables"))`;
  await page.fill(`${grp} form.ty-add input`, 'ZZ Desk');
  await page.click(`${grp} form.ty-add button`);
  await page.waitForFunction(() => /ZZ Desk/.test(document.querySelector('.types-admin')?.textContent || ''));
  const tNew = fixtures.asset_types.find(t => t.name === 'ZZ Desk');
  ok(tNew?.group_id === gNew?.id, 'a type is added to its group');
  await page.click(`${tyClass} button[aria-label="Edit the type ZZ Desk"]`);
  await page.fill(`${tyClass} .ty-edit input`, 'ZZ Writing desk');
  await page.selectOption(`${tyClass} .ty-edit select`, { label: 'Seating' });
  ok(await page.$$eval(`${tyClass} .ty-edit select option`, o => o.length) === 2, 'a type can move only to groups of its own class');
  await page.click(`${tyClass} .ty-edit button[type=submit]`);
  await page.waitForFunction(() => !document.querySelector('.ty-edit'));
  ok(tNew.name === 'ZZ Writing desk' && tNew.group_id === 2, 'renamed and moved to another group');
  await page.click(`${tyClass} button[aria-label="Move group ZZ Tables up"]`);
  await page.waitForFunction(id => true, null);
  await page.waitForTimeout(300);
  ok(gNew.sort < fixtures.asset_groups.find(g => g.id === 2).sort, 'groups reorder');
  ok(!(await page.$('.types-admin button[aria-label^="Rename the class"]')), 'class names are not renamed here');
  await scan('structure-types');
  await page.screenshot({ path: path.join(shots, `${tag}-structure-types.png`), fullPage: true });
  ok(!calls.some(c => c.method === 'DELETE'), 'nothing deleted');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
