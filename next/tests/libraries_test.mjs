// B1 / B2 (Dec 28): Admin › Libraries (domains: values with a code stored and a label shown, retired not deleted),
// the new field types (Date and time, Lookup tied to a library) and "Make this a library" for a choice field.
//   node next/tests/libraries_test.mjs     (WIDE=1 for desktop)
import { serve, launch, fixtures, axe } from './harness.mjs';
import path from 'node:path';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(new URL(import.meta.url).pathname), 'shots');
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
try {
  console.log(`Otto libraries test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin/libraries');
  await page.waitForSelector('.lib-value');
  const labels = await page.$$eval('.lib-value .st-label', e => e.map(x => x.textContent));
  ok(labels.includes('Vehicle') && labels.some(t => /Land › Parcels/.test(t)), `Feature classes lists the asset classes and Land › Parcels (${labels.length} values)`);
  let v = await axe(page); if (v) ok(v.length === 0, `axe libraries: ${v.length ? JSON.stringify(v) : 'no violations'}`);
  await page.screenshot({ path: path.join(shots, `${tag}-libraries.png`), fullPage: true });

  // add a value under Land
  await page.fill('#lib-new-label', 'ZZ Zoning');
  await page.selectOption('#lib-new-parent', { label: 'Land' });
  await page.click('.st-add button[type=submit]');
  await page.waitForSelector('.lib-value[data-value="zz_zoning"]');
  const made = fixtures.library_values.find(x => x.code === 'zz_zoning');
  ok(made && made.parent_id === 30 && made.library_id === 1, 'a new value is stored with a code from its label, under Land');

  // rename the label: the code stays
  await page.click('.lib-value[data-value="zz_zoning"] .st-row');
  await page.fill('.lib-value[data-value="zz_zoning"] input[id$="-label"]', 'ZZ Zoning districts');
  await page.click('.lib-value[data-value="zz_zoning"] button[type=submit]');
  await page.waitForFunction(() => /ZZ Zoning districts/.test(document.querySelector('.lib-value[data-value="zz_zoning"]')?.textContent || ''));
  ok(fixtures.library_values.find(x => x.id === made.id).code === 'zz_zoning', 'renaming changes the label, not the stored code');

  // retire: kept, marked, not deleted
  await page.waitForTimeout(300);
  await page.click('.lib-value[data-value="zz_zoning"] .st-row');
  await page.click('.lib-value[data-value="zz_zoning"] button:has-text("Retire")');
  await page.waitForSelector('.lib-value[data-value="zz_zoning"] .badge');
  ok(fixtures.library_values.some(x => x.id === made.id && x.active === false), 'retiring keeps the value, marked retired');

  // Place types
  await page.selectOption('#library-pick', { label: 'Place types' });
  await page.waitForSelector('.lib-value[data-value="family"]');
  ok(true, 'Place types lists Family');

  // Structure: Condition (a choice) → Make this a library → a lookup on it
  await page.goto('http://localhost:8765/index.html#/admin/structure');
  await page.waitForSelector('.st-field');
  await page.click('.st-field .st-row:has-text("Condition")');
  page.once('dialog', d => d.accept());
  await page.click('button:has-text("Make this a library")');
  for (let i = 0; i < 50 && fixtures.fields.find(x => x.key === 'asset.condition').type !== 'lookup'; i++) await page.waitForTimeout(100);
  await page.waitForSelector('.st-row:has-text("Condition") .st-type:has-text("Lookup")');
  const f = fixtures.fields.find(x => x.key === 'asset.condition'), lib = fixtures.libraries.find(l => l.id === f.library_id);
  ok(f.type === 'lookup' && lib?.name === 'Condition' && fixtures.library_values.filter(x => x.library_id === lib.id).map(x => x.code).join() === 'excellent,good,fair,poor',
    `Make this a library: the field is a lookup on a new library with its 4 choices as codes (${f.type}, ${lib?.name})`);
  // the type list reads like ArcGIS Pro / OpenGov
  await page.click('.st-field .st-row:has-text("Brand")');
  const types = await page.$$eval('.st-edit select[id$="-type"] option', o => o.map(x => x.textContent));
  ok(['Decimal', 'Date and time', 'Lookup (library)', 'Linked record', 'Calculated'].every(t => types.includes(t)), `field types include Decimal, Date and time, Lookup (library) (${types.length})`);
  await page.selectOption('.st-edit select[id$="-type"]', 'lookup');
  ok(await page.isVisible('.st-edit select[id$="-library"]'), 'a lookup asks which library');
  await page.click('.st-edit button[type=submit]');
  ok(/library/i.test(await page.textContent('.st-edit .form-msg')), 'a lookup without a library is refused with a reason');
  v = await axe(page); if (v) ok(v.length === 0, `axe structure lookup: ${v.length ? JSON.stringify(v) : 'no violations'}`);
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
