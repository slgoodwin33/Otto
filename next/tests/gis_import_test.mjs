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

  await page.setInputFiles('#gis-file', { name: 'zz_hydrants.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(fc([[-70.88, 42.55], [-70.87, 42.56], [-70.86, 42.57]])) });
  await page.waitForFunction(() => /3 features/.test(document.querySelector('.gis-import p[role=status]')?.textContent || ''));
  ok(await page.inputValue('#gis-name') === 'zz hydrants' && await page.inputValue('#gis-title') === 'NAME', 'the name and the field to name features by are filled in');
  await scan('gis-import');
  await page.click('.gis-import button[type=submit]');
  await page.waitForFunction(() => /Done/.test(document.querySelector('.gis-import p[role=status]')?.textContent || ''), null, { timeout: 15000 });
  const ls = fixtures.layer_sources.find(r => r.kind === 'gis');
  ok(ls?.label === 'zz hydrants' && ls.definition.properties.length === 3 && ls.definition.title === 'NAME', 'a gis layer source with its fields');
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
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
