// A new class while importing (Samuel, Dec 28): Upload layers' feature class and the asset import's class each have a
// "New … class…" choice that asks for a name (and, for a feature class, a parent), warns when it's close to one already
// there, saves it, selects it and keeps the picked files; in a bulk upload it's offered to the other files.
// Also "Feature class" instead of "Asset class" on screen.
//   node next/tests/new_class_test.mjs     (WIDE=1 for desktop)
import { serve, launch, fixtures, axe } from './harness.mjs';
import path from 'node:path';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(new URL(import.meta.url).pathname), 'shots');
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const line = (name, x) => ({ name, mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'LineString', coordinates: [[x, 43.2], [x + 0.01, 43.21]] }, properties: { gis_id: `ZZ-${name}`, name: 'ZZ line' } }] })) });

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
try {
  console.log(`Otto new class test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin/gis');
  await page.waitForSelector('#lu-files');
  await page.setInputFiles('#lu-files', [line('zz_acworth_soils.geojson', -72.2), line('zz_acworth_walls.geojson', -72.1)]);
  await page.waitForSelector('#lu-0-fc');
  await page.selectOption('#lu-0-fc', '__new__');
  await page.waitForSelector('#lu-0-fc-newname');
  ok(await page.evaluate(() => document.activeElement?.id) === 'lu-0-fc-newname', 'New feature class… opens a name box, ready to type');
  await page.fill('#lu-0-fc-newname', 'Parcel');
  ok(/Close to “Parcels”/.test(await page.textContent('#lu-0-fc-newwarn')), 'a name close to a class already there gets a warning');
  await page.fill('#lu-0-fc-newname', 'Parcels');
  await page.selectOption('#lu-0-fc-newparent', 'land');
  await page.click('.new-class button:has-text("Add class")');
  await page.waitForFunction(() => /already a feature class/.test(document.querySelector('#lu-0-fc-newwarn')?.textContent || ''));
  ok(fixtures.library_values.filter(x => x.label === 'Parcels').length === 1, 'the same name under the same parent is refused (no second Parcels)');
  await page.fill('#lu-0-fc-newname', 'Soils');
  await page.selectOption('#lu-0-fc-newparent', 'land');
  let v = await axe(page); if (v) ok(v.length === 0, `axe new class form: ${v.length ? JSON.stringify(v) : 'no violations'}`);
  await page.screenshot({ path: path.join(shots, `${tag}-new-feature-class.png`), fullPage: true });
  await page.click('.new-class button:has-text("Add class")');
  await page.waitForSelector('#lu-0-fc:not(input)');
  const made = fixtures.library_values.find(x => x.label === 'Soils');
  ok(made && made.code === 'soils' && made.parent_id === 30 && made.active === true, `saved in Feature classes under Land (${made?.code})`);
  ok(await page.inputValue('#lu-0-fc') === 'soils' && (await page.$$('.lu-item')).length === 2, 'it is picked for that file, and both files are still there');
  ok(/Use Land › Soils for the other file too/.test(await page.textContent('.lu-offer')), 'it is offered to the other file');
  await page.click('.lu-offer button:has-text("Use for all")');
  ok(await page.inputValue('#lu-1-fc') === 'soils', 'Use for all sets it on the other file');

  // the asset import: a new class, and "Feature class" on screen
  await page.goto('http://localhost:8765/index.html#/admin/import');
  await page.waitForSelector('.drop-zone');
  await page.setInputFiles('.page input[type=file]:not(#gis-file)', { name: 'zz_tools.csv', mimeType: 'text/csv', buffer: Buffer.from('Tool,Value\nZZ Saw,10\n') });
  await page.waitForSelector('.import-file');
  await page.getByLabel('Feature class', { exact: true }).selectOption('__new__');
  await page.waitForSelector('#imp-class-newname');
  await page.fill('#imp-class-newname', 'Vehicles');
  ok(/Close to “Vehicle”/.test(await page.textContent('#imp-class-newwarn')), 'the asset import warns too (Vehicles ~ Vehicle)');
  // Land is a feature class nothing is owned in yet: making it a class links that one instead of making Land twice
  await page.fill('#imp-class-newname', 'Land');
  await page.click('.new-class button:has-text("Add class")');
  await page.waitForFunction(() => [...document.querySelectorAll('select')].some(s => s.selectedOptions[0]?.textContent === 'Land'));
  const land = fixtures.asset_classes.find(c => c.name === 'Land');
  ok(land && fixtures.library_values.filter(x => x.label === 'Land').length === 1 && fixtures.library_values.find(x => x.code === 'land').asset_class_id === land.id,
    'a class named like a feature class links to it: one Land, not land_2');
  await page.getByLabel('Feature class', { exact: true }).selectOption('__new__');
  await page.waitForSelector('#imp-class-newname');
  await page.fill('#imp-class-newname', 'Vehicle');
  await page.click('.new-class button:has-text("Add class")');
  await page.waitForFunction(() => /already a class/.test(document.querySelector('#imp-class-newwarn')?.textContent || ''));
  ok(fixtures.asset_classes.filter(c => c.name === 'Vehicle').length === 1, 'a class that is already there is refused');
  await page.fill('#imp-class-newname', 'ZZ Tools');
  await page.click('.new-class button:has-text("Add class")');
  await page.waitForSelector('.import-file');
  await page.waitForFunction(() => [...document.querySelectorAll('select')].some(s => s.selectedOptions[0]?.textContent === 'ZZ Tools'));
  const cls = fixtures.asset_classes.find(c => c.name === 'ZZ Tools');
  ok(cls && cls.portfolio_id === 1 && fixtures.library_values.some(x => x.label === 'ZZ Tools' && x.asset_class_id === cls.id),
    'a new class to own things in: an asset class and its Feature classes value, linked');
  ok((await page.textContent('.import-file')).includes('zz_tools.csv'), 'the file is still picked');
  ok(!/Asset class/.test(await page.textContent('#pageBody')), 'the import says Feature class, not Asset class');
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
