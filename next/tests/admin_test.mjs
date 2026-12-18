// Admin module: overview, asset-type and activity layout editor, import assets from CSV,
// import a GeoJSON map layer, import history + undo. Usage: node next/tests/admin_test.mjs (WIDE=1 for desktop)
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
page.on('dialog', d => d.accept());

try {
  console.log(`Otto admin test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin');
  await page.waitForSelector('.tiles a.tile');
  const pages = await page.$$eval('#pagetabs .pagetab', a => a.map(x => x.textContent));
  ok(pages.join(',') === 'Overview,Import,Asset groups,Activities,Map layers,3D models,Import history,Settings', `Admin pages: ${pages.join(' · ')}`);
  await page.waitForFunction(() => document.querySelectorAll('.tiles .tile-num').length === 5);
  ok(true, 'overview shows data-health tiles');
  await scan('overview');
  await shot('01-overview');

  // Asset types: edit a layout
  await page.click('#pagetabs .pagetab:has-text("Asset groups")');
  await page.waitForSelector('.lib-list button:has-text("ZZ Electric guitar")');
  ok((await page.textContent('.page')).includes('ZZ Instruments'), 'library lists groups with their types');
  await scan('asset-types');
  await page.click('.lib-list button:has-text("ZZ Electric guitar")');
  await page.waitForSelector('#libName');
  ok((await page.inputValue('#libName')) === 'ZZ Electric guitar', 'editor opens the type');
  await page.click('button:has-text("Add field")');
  const labels = page.locator('.lib-field input[aria-label$="label"]');
  await labels.last().fill('Frets');
  await page.locator('.lib-field select[aria-label$="type"]').last().selectOption('number');
  await page.locator('.lib-field input[aria-label$="unit"]').last().fill('frets');
  await scan('layout-editor');
  await shot('02-layout-editor');
  await page.click('button:has-text("Save")');
  await page.waitForSelector('.lib-list');
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/rest/v1/asset_types').pop();
  const f = patch?.body.layout.sections[0].fields;
  ok(f?.[0].key === 'body_wood' && f?.[1].key === 'frets' && f?.[1].type === 'number' && f?.[1].unit === 'frets', `saved layout keeps old keys and adds the new field: ${JSON.stringify(f)}`);

  // New activity with a choice field
  await page.click('#pagetabs .pagetab:has-text("Activities")');
  await page.waitForSelector('button:has-text("New activity")');
  await page.click('button:has-text("New activity")');
  await page.fill('#libName', 'ZZ Oil change');
  await page.click('button:has-text("Add section")');
  await page.locator('.lib-field input[aria-label$="label"]').last().fill('Oil type');
  await page.locator('.lib-field select[aria-label$="type"]').last().selectOption('choice');
  await page.locator('.lib-field input[aria-label$="options"]').last().fill('0W-20, 5W-30');
  await page.locator('.lib-field input[type=checkbox]').last().check();
  await page.click('button:has-text("Save")');
  await page.waitForSelector('.lib-list button:has-text("ZZ Oil change")');
  const act = posts('activities').pop()?.body;
  ok(act?.area_id === 4 && act.layout.sections[0].fields[0].key === 'oil_type' && act.layout.sections[0].fields[0].required === true
    && act.layout.sections[0].fields[0].options.join() === '0W-20,5W-30', `new activity saved with its field: ${JSON.stringify(act?.layout)}`);

  // Import assets from CSV
  await page.click('#pagetabs .pagetab:has-text("Import")');
  await page.waitForSelector('#impFile');
  await scan('import');
  const csv = 'Item,Make,Body wood,Latitude,Longitude,Value,Condition\n' +
    '"ZZ Strat, sunburst",Fender,Alder,42.55,-70.88,"$1,200.50",Good\n' +
    'ZZ Tele,Fender,Ash,,,900,excellent\n' +
    'ZZ Broken row,Gibson,Mahogany,142.5,-70.8,100,good\n';
  await page.setInputFiles('#impFile', { name: 'zz-guitars.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.waitForSelector('#impType');
  ok((await page.textContent('.page')).includes('3 rows, 7 columns'), 'CSV read: 3 rows, 7 columns (quoted comma kept)');
  await page.selectOption('#impType', '2');
  await page.waitForSelector('#impPreview button');
  ok(await page.inputValue('#map-name') === 'Item' && await page.inputValue('#map-brand') === 'Make'
    && await page.inputValue('#map-attributes-body_wood') === 'Body wood' && await page.inputValue('#map-lng') === 'Longitude', 'columns matched to fields automatically');
  ok(await page.inputValue('#map-estimated_value_cents') === 'Value', 'synonyms match too (Value → Estimated value)');
  const prev = await page.textContent('#impPreview');
  ok(prev.includes('2 ready') && prev.includes('Row 3: Latitude 142.5 is out of range'), 'preview flags the bad row and keeps the good ones');
  await scan('import-mapping');
  await shot('03-import-mapping');
  await page.click('#impPreview button:has-text("Import 2 assets")');
  await page.waitForSelector('.success');
  const things = posts('things').pop()?.body;
  ok(Array.isArray(things) && things.length === 2 && things[0].name === 'ZZ Strat, sunburst' && things[0].estimated_value_cents === 120050
    && things[0].attributes.body_wood === 'Alder' && things[0].condition === 'good' && things[0].lat === 42.55 && things[0].import_id
    && things[0].brand === 'Fender' && things[1].lat === undefined, `assets posted in one batch with import id: ${JSON.stringify(things?.[0])}`);
  ok(posts('imports').pop()?.body.asset_type_id === 2, 'import logged with its asset type');

  // Import a GeoJSON map layer
  const gj = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { trail: 'ZZ Rail trail', miles: 3 }, geometry: { type: 'LineString', coordinates: [[-70.9, 42.55], [-70.86, 42.57]] } },
    { type: 'Feature', properties: { trail: 'ZZ Shore path' }, geometry: { type: 'MultiLineString', coordinates: [[[-70.88, 42.54], [-70.87, 42.545]]] } }] };
  await page.setInputFiles('#impFile', { name: 'zz_trails.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify(gj)) });
  await page.waitForSelector('.seg button:has-text("Map layer")');
  await page.click('.seg button:has-text("Map layer")');
  await page.waitForSelector('#lyrName');
  ok(await page.inputValue('#lyrName') === 'zz trails', 'layer name from the file name');
  await page.selectOption('#lyrTitle', 'trail');
  await scan('import-layer');
  await shot('04-import-layer');
  await page.click('button:has-text("Add layer with 2 line features")');
  await page.waitForSelector('.success');
  const layer = posts('custom_layers').pop()?.body;
  ok(layer?.geometry_type === 'line' && layer.title_property === 'trail', 'custom layer created as a line layer');
  ok(posts('custom_features').pop()?.body.length === 2, 'both features posted');
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('.layer-group h4:has-text("My layers")');
  ok((await page.textContent('.layer-group:has(h4:has-text("My layers"))')).includes('zz trails'), 'new layer appears in the Layers panel under My layers');
  ok(calls.some(c => c.path === '/rest/v1/rpc/custom_layer_geojson'), 'layer features load from custom_layer_geojson');
  await shot('05-layer-on-map');

  // Import history + undo
  await page.goto('http://localhost:8765/index.html#/admin/history');
  await page.waitForSelector('.history-row');
  ok(await page.$$eval('.history-row', r => r.length) === 2, 'history lists both imports');
  await scan('history');
  await shot('06-history');
  await page.locator('.history-row button').first().click();
  await page.waitForSelector('.history-row .badge');
  ok(calls.some(c => c.path === '/rest/v1/rpc/undo_import'), 'Undo calls undo_import and the row shows Undone');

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
