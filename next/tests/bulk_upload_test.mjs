// B3 / B4 (Dec 28): Admin › Layers uploads several GIS files at once (each checked first, one bad file doesn't stop the rest),
// each layer has a feature class (Land › Parcels groups under Land in the Layers panel), and a file can be added to a layer
// that's already there, matching on parcel_id so a town is replaced without doubles.
//   node next/tests/bulk_upload_test.mjs     (WIDE=1 for desktop)
import { serve, launch, fixtures, axe } from './harness.mjs';
import path from 'node:path';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(new URL(import.meta.url).pathname), 'shots');
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const sq = (x, y, d = 0.0002) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const town = (name, x, n, extra = {}) => JSON.stringify({ type: 'FeatureCollection', features: Array.from({ length: n }, (_, i) => ({ type: 'Feature',
  geometry: sq(x + i * 0.0003, 42.55), properties: { parcel_id: `${name.slice(0, 3).toUpperCase()}-${i + 1}`, address: `ZZ ${i + 1} Main St`, town: name, state: 'MA', ...(extra[i] || {}) } })) });
const file = (name, text) => ({ name, mimeType: 'application/geo+json', buffer: Buffer.from(text) });

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
try {
  console.log(`Otto bulk upload test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin/gis');
  await page.waitForSelector('#lu-files');
  await page.setInputFiles('#lu-files', [file('zz_beverly_parcels.geojson', town('Beverly', -70.88, 5)), file('zz_broken.geojson', '{ not json'), file('zz_salem_parcels.geojson', town('Salem', -70.9, 3)),
    file('zz_acworth_streams.geojson', JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[-72.2, 43.2], [-72.19, 43.21]] }, properties: { gis_id: 'ZZ-STR-1', name: 'ZZ Brook' } }] }))]);
  await page.waitForSelector('.lu-item.is-bad');
  ok((await page.$$('.lu-item')).length === 4 && /Can't be read/.test(await page.textContent('.lu-item.is-bad')), 'each file is listed before saving; the unreadable one says why');
  ok(await page.inputValue('.lu-item[data-file="zz_beverly_parcels.geojson"] select[id$="-fc"]') === 'parcels'
    && await page.inputValue('.lu-item[data-file="zz_beverly_parcels.geojson"] select[id$="-title"]') === 'address', 'a parcels file starts as Land › Parcels, named by address');
  ok(await page.inputValue('.lu-item[data-file="zz_acworth_streams.geojson"] select[id$="-fc"]') !== 'parcels', 'a file with only a gis_id (streams) is not called Parcels');
  // layer type and field types are set per file
  await page.selectOption('.lu-item[data-file="zz_salem_parcels.geojson"] select[id$="-type"]', 'asset');
  await page.click('.lu-item[data-file="zz_salem_parcels.geojson"] .lu-fields summary');
  await page.fill('.lu-item[data-file="zz_salem_parcels.geojson"] input[aria-label="Alias of town"]', 'Town / city');
  await page.selectOption('.lu-item[data-file="zz_salem_parcels.geojson"] select[aria-label="Type of address"]', 'note');
  let v = await axe(page); if (v) ok(v.length === 0, `axe upload review: ${v.length ? JSON.stringify(v) : 'no violations'}`);
  await page.screenshot({ path: path.join(shots, `${tag}-bulk-review.png`), fullPage: true });
  await page.click('.lu button:has-text("Upload all")');
  await page.waitForFunction(() => /3 uploaded/.test(document.querySelector('.lu > [role=status]')?.textContent || ''), null, { timeout: 15000 });
  const made = fixtures.layer_sources.filter(r => r.kind === 'gis' && /zz (beverly|salem)/.test(r.label));
  ok(made.length === 2 && made.every(r => r.feature_class === 'parcels'), `two layers made, both Land › Parcels; the bad file didn't stop them (${made.map(r => r.label).join(', ')})`);
  const bev = made.find(r => /beverly/.test(r.label)), sal = made.find(r => /salem/.test(r.label));
  const townF = sal.definition.properties.find(p => p.key === 'town'), addr = sal.definition.properties.find(p => p.key === 'address');
  ok(sal.definition.layer_type === 'asset' && bev.definition.layer_type === 'reference' && townF.label === 'Town / city' && addr.type === 'note',
    `the layer type, a field alias and a field type are saved with the layer (${sal.definition.layer_type}, ${townF.label}, ${addr.type})`);
  ok(fixtures.gis_features.filter(f => f.layer_key === bev.key).length === 5, 'Beverly has its 5 lots');
  const bevIds = new Map(fixtures.gis_features.filter(f => f.layer_key === bev.key).map(f => [f.properties.parcel_id, f.global_id]));
  ok([...bevIds.values()].every(v => /^[0-9a-f-]{36}$/.test(v)) && new Set(bevIds.values()).size === 5 && fixtures.gis_features.filter(f => f.layer_key === bev.key).every(f => !('gis_id' in f.properties)),
    'a file without an ID field: every feature has its own permanent global_id from the database (no made-up gis_id)');
  ok(fixtures.gis_features.some(f => f.properties.gis_id === 'ZZ-STR-1'), 'a file with its own gis_id keeps it');

  // the Layers panel groups them under Land
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('#layersPanel .layer-row:not(.base-row):has-text("zz beverly parcels")');
  const grp = await page.$eval('#layersPanel .layer-row:not(.base-row):has-text("zz beverly parcels")', el => {
    let n = el; while (n && !n.querySelector?.('.group-icon')) n = n.parentElement;
    return n?.querySelector('.group-icon')?.parentElement?.textContent || '';
  });
  ok(/Land/.test(grp), `in the Layers panel it's under Land (${grp.trim().slice(0, 40)})`);

  // Beverly again, into the same layer, matched on parcel_id: one lot changed, one new → 1 replaced, 1 added, none doubled
  await page.goto('http://localhost:8765/index.html#/admin/gis');
  await page.waitForSelector('#lu-files');
  const again = town('Beverly', -70.88, 6, { 1: { address: 'ZZ 2 Main St (corrected)' } });
  await page.setInputFiles('#lu-files', [file('zz_beverly_update.geojson', again)]);
  await page.waitForSelector('.lu-item select[id$="-into"]');
  await page.selectOption('.lu-item select[id$="-into"]', bev.key);
  ok(await page.inputValue('.lu-item select[id$="-match"]') === 'parcel_id', 'adding to a layer matches on parcel_id');
  await page.click('.lu button:has-text("Upload all")');
  await page.waitForFunction(() => /1 uploaded/.test(document.querySelector('.lu > [role=status]')?.textContent || ''), null, { timeout: 15000 });
  const lots = fixtures.gis_features.filter(f => f.layer_key === bev.key);
  ok(lots.length === 6 && lots.some(f => f.properties.address === 'ZZ 2 Main St (corrected)') && new Set(lots.map(f => f.properties.parcel_id)).size === 6,
    `the same town again: 1 added, 1 corrected, none doubled (${lots.length} lots)`);
  ok(lots.filter(f => bevIds.has(f.properties.parcel_id)).every(f => f.global_id === bevIds.get(f.properties.parcel_id)) && lots.every(f => f.global_id),
    'a replaced lot keeps its global_id (the same row, updated); the new one gets its own');
  ok(/1 added, 1 replaced/.test(await page.textContent('.lu-item')), 'it says how many were added and replaced');

  // the feature class on the layers table
  await page.goto('http://localhost:8765/index.html#/admin/layers');
  await page.waitForSelector(`[data-ls="${bev.id}"] .ls-fc`);
  await page.selectOption(`[data-ls="${bev.id}"] .ls-fc`, 'boundaries');
  for (let i = 0; i < 30 && bev.feature_class !== 'boundaries'; i++) await page.waitForTimeout(100);
  ok(bev.feature_class === 'boundaries', 'the feature class can be changed right on the layer row');
  v = await axe(page); if (v) ok(v.length === 0, `axe layers table: ${v.length ? JSON.stringify(v) : 'no violations'}`);
  await page.screenshot({ path: path.join(shots, `${tag}-layers-table.png`), fullPage: true });
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
