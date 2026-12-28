// A GIS file as a map layer (Samuel, Dec 26): GeoJSON → layer_sources (kind gis) + gis_features + a layer that's on;
// coordinates that aren't longitude / latitude are refused; export a layer as GeoJSON / CSV; Undo removes only its features.
//   node next/tests/gis_import_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const fc = coords => JSON.stringify({ type: 'FeatureCollection', features: coords.map(([x, y], i) => ({ type: 'Feature',
  geometry: { type: 'Point', coordinates: [x, y] }, properties: { NAME: `ZZ Hydrant ${i + 1}`, FLOW_GPM: 900 + i, ACTIVE: true } })) });

try {
  console.log(`Otto GIS import test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin/import');
  await page.waitForSelector('#gis-file');
  await page.setInputFiles('#gis-file', { name: 'zz_state_plane.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(fc([[762000, 3010000]])) });
  await page.waitForFunction(() => document.querySelector('.gis-import .form-msg')?.textContent);
  ok((await page.textContent('.gis-import .form-msg')).includes('WGS 84'), 'State Plane coordinates are refused, saying what to do');

  // a zipped shapefile in Mass State Plane feet: converted to longitude / latitude with its .prj
  const zip = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'zz_hydrants_stateplane.zip'));
  await page.setInputFiles('#gis-file', { name: 'zz_hydrants_sp.zip', mimeType: 'application/zip', buffer: zip });
  await page.waitForFunction(() => /2 features/.test(document.querySelector('.gis-import p[role=status]')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  ok((await page.textContent('.gis-import p[role=status]')).includes('2 features · point'), `a zipped shapefile is read: ${await page.textContent('.gis-import p[role=status]')}`);
  const shpXY = await page.evaluate(async () => { const m = await import('/js/ui/admin-gis.js');
    const b = await (await fetch('/tests/fixtures/zz_hydrants_stateplane.zip')).arrayBuffer().catch(() => null); return b ? (await m.readShapefileZip(b)).features.map(f => f.geometry.coordinates) : null; }).catch(e => String(e));
  ok(Array.isArray(shpXY) && Math.abs(shpXY[0][0] + 70.8802) < 1e-5 && Math.abs(shpXY[0][1] - 42.5578) < 1e-5, `State Plane feet become longitude / latitude: ${JSON.stringify(shpXY)}`);
  ok(await page.inputValue('#gis-title') === 'NAME', 'its dbf fields are read');
  const kml = '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>ZZ Spot</name><description>ZZ <b>note</b></description>' +
    '<ExtendedData><Data name="zz_kind"><value>bench</value></Data></ExtendedData><Point><coordinates>-70.88,42.55,0</coordinates></Point></Placemark>' +
    '<Placemark><name>ZZ Path</name><LineString><coordinates>-70.88,42.55 -70.87,42.56</coordinates></LineString></Placemark></Document></kml>';
  await page.setInputFiles('#gis-file', { name: 'zz_spots.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(kml) });
  await page.waitForFunction(() => /2 features/.test(document.querySelector('.gis-import p[role=status]')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  ok((await page.textContent('.gis-import p[role=status]')).includes('mixed') && (await page.textContent('.gis-import p[role=status]')).includes('3 fields'), `KML is read (name, description, extended data): ${await page.textContent('.gis-import p[role=status]')}`);
  await page.fill('#gis-name', '');

  await page.setInputFiles('#gis-file', { name: 'zz_hydrants.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(fc([[-70.88, 42.55], [-70.87, 42.56], [-70.86, 42.57]])) });
  await page.waitForFunction(() => /3 features/.test(document.querySelector('.gis-import p[role=status]')?.textContent || ''));
  ok(await page.inputValue('#gis-name') === 'zz hydrants' && await page.inputValue('#gis-title') === 'NAME', 'the name and the field to name features by are filled in');
  await scan('gis-import');
  await page.click('.gis-import button[type=submit]');
  await page.waitForFunction(() => /Done/.test(document.querySelector('.gis-import p[role=status]')?.textContent || ''), null, { timeout: 15000 });
  const ls = fixtures.layer_sources.find(r => r.kind === 'gis');
  ok(ls?.label === 'zz hydrants' && ls.definition.properties.length === 4 && ls.definition.properties[0].key === 'gis_id' && ls.definition.title === 'NAME', 'a gis layer source with its fields, a GIS ID first');
  ok(fixtures.gis_features.filter(f => f.layer_key === ls?.key).length === 3 && fixtures.gis_features[0].properties.FLOW_GPM === 900, 'its features are saved with all their fields');
  const ms = fixtures.map_sets.find(m => m.definition?.source === ls?.key);
  ok(ms && ms.source_key === ls.key, 'a map layer is made from it, pointing at its source');
  await page.screenshot({ path: path.join(shots, `${tag}-gis-import.png`), fullPage: true });

  // on the map
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded());
  await page.waitForFunction(k => window.__ottoMap.getSource(`l-ms_${k}`) || Object.keys(window.__ottoMap.style.sourceCaches || {}).some(s => s.includes(`ms_${k}`)), ms?.id, { timeout: 10000 }).catch(() => {});
  const n = await page.evaluate(id => { const m = window.__ottoMap; const s = Object.keys(m.getStyle().sources).find(k => k.includes(`ms_${id}`)); return s ? m.getSource(s)._data?.features?.length ?? (m.getSource(s).serialize().data.features || []).length : -1; }, ms?.id);
  ok(n === 3, `its 3 features are drawn on the map (${n})`);

  // export, then Undo
  await page.goto('http://localhost:8765/index.html#/admin/layers');
  await page.click('.ls-row:has(.st-label:text-is("zz hydrants"))');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button[aria-label="Export zz hydrants as CSV"]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  ok(dl.suggestedFilename().endsWith('.csv') && csv.split('\n').length === 4, `exports as CSV (${dl.suggestedFilename()}, ${csv.split('\n').length - 1} rows)`);
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('button[aria-label="Export zz hydrants as GeoJSON"]')]);
  ok(JSON.parse(fs.readFileSync(await dl2.path(), 'utf8')).features.length === 3, 'exports as GeoJSON with geometry');

  await page.goto('http://localhost:8765/index.html#/admin/history');
  await page.waitForSelector('table[aria-label="GIS layer imports"]');
  page.once('dialog', d => d.accept());
  await page.click('table[aria-label="GIS layer imports"] button:has-text("Undo")');
  await page.waitForSelector('table[aria-label="GIS layer imports"] .muted');
  ok(fixtures.gis_features.filter(f => f.layer_key === ls.key).length === 0 && ls.hidden === true && /^Undone/.test(ls.notes), 'Undo removes only its features and hides the source');

  // Export everything: one zip any unzip tool opens
  await page.goto('http://localhost:8765/index.html#/admin/import');
  await page.waitForSelector('.export-all button');
  await scan('export-all');
  const [zdl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.export-all button')]);
  const zpath = path.join(shots, `${tag}-export.zip`); await zdl.saveAs(zpath);
  const { execFileSync } = await import('node:child_process');
  const listing = execFileSync('python3', ['-c', 'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps({n:z.read(n).decode()[:4000] if n.endswith((".txt",".json")) else len(z.read(n)) for n in z.namelist()}))', zpath]).toString();
  const z = JSON.parse(listing);
  ok(zdl.suggestedFilename().startsWith('otto-export-') && z['README.txt']?.includes('Otto export'), `a zip with a README: ${Object.keys(z).length} files`);
  ok(Object.keys(z).some(n => /^map layers\/places\.geojson$/.test(n)) && Object.keys(z).some(n => /^map layers\/places\.csv$/.test(n)), 'map layers come as GeoJSON and CSV');
  ok(Object.keys(z).some(n => n.startsWith('tables/')), 'tables without locations come as CSV');
  ok(JSON.parse(z['setup/fields.json'] || '[]').some(f => f.key === 'asset.brand'), 'the setup (fields, layer sources, layouts) is included');
  ok(/Done: \d+ files/.test(await page.textContent('.export-all p[role=status]')), 'it says what it made');
  fs.rmSync(zpath, { force: true });
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
