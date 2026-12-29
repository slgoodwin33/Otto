// Samuel, Dec 28: "I want all my assets in there but as layers with the layer type as asset" and "I should be able to manage
// the layers on the panel through administration". An asset layer is marked Asset under its feature class; things with no
// location are still listed (panel count, table) and say so; Admin › Layers › On the Layers panel shows every map layer, hidden
// ones too, and hides, renames, recolours, retypes and reorders them in the rows the panel reads.
//   node next/tests/asset_layers_test.mjs     (WIDE=1 for desktop)
import { serve, launch, axe, calls, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const KEY = 'gis_zzponds';
fixtures.layer_sources.push({ id: 940, key: KEY, label: 'ZZ Ponds', folder: 'ZZ', kind: 'gis', spatial: true, sort: 1000, hidden: false, min_zoom: null, max_zoom: null,
  feature_class: 'land', definition: { geometry: 'polygon', title: 'name', properties: [{ key: 'name', label: 'Name' }], features: 1, layer_type: 'reference' }, notes: null, created_at: '2026-12-28T12:00:00Z' });
fixtures.gis_features.push({ id: 9401, layer_key: KEY, import_batch_id: null, global_id: '00000000-0000-4000-8000-000000009401',
  geojson: { type: 'Polygon', coordinates: [[[-70.88, 42.55], [-70.879, 42.55], [-70.879, 42.551], [-70.88, 42.551], [-70.88, 42.55]]] }, properties: { name: 'ZZ Pond' } });
const style = { color: '#2F80ED', symbol: 'circle', size: 1 };
fixtures.map_sets.push(
  { id: 811, code: 'MS-00811', kind: 'layer', name: 'ZZ Clothing', feature_class: 'clothing', definition: { source: 'assets', where: [{ field: 'asset_class', op: 'eq', value: 'Clothing' }], style, layer_type: 'asset' }, sort: 0 },
  { id: 812, code: 'MS-00812', kind: 'layer', name: 'ZZ Vehicles', feature_class: 'vehicle', definition: { source: 'assets', where: [{ field: 'asset_class', op: 'eq', value: 'Vehicle' }], style }, sort: 1 },
  { id: 813, code: 'MS-00813', kind: 'layer', name: 'ZZ Ponds', feature_class: 'land', definition: { source: KEY, where: [], style }, sort: 2 },
  { id: 814, code: 'MS-00814', kind: 'layer', name: 'ZZ Old ponds', feature_class: 'land', definition: { source: KEY, where: [], style, archived: '2026-12-27' }, sort: 3 });

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const patches = (table, id) => calls.filter(c => c.method === 'PATCH' && c.path.endsWith(`/${table}`) && String(c.query?.id ?? (c.query instanceof URLSearchParams ? c.query.get('id') : '')) === `eq.${id}`).map(c => c.body);
try {
  console.log(`Otto asset layers test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForTimeout(4000);
  if (!(await page.$('#layersPanel .layer-row:has-text("ZZ Clothing")'))) console.log('DEBUG', await page.$eval('#layersPanel', e => e.innerText.slice(0, 900)).catch(e => e.message), errors);
  await page.waitForSelector('#layersPanel .layer-row:has-text("ZZ Clothing")');

  // ── the panel: asset layers marked Asset, under their own feature class; a reference layer isn't
  const tag_ = name => page.$eval(`#layersPanel .layer-row:has-text("${name}") .layer-name`, e => e.querySelector('.layer-type')?.textContent || '');
  ok(await tag_('ZZ Clothing') === 'Asset' && await tag_('ZZ Vehicles') === 'Asset', 'asset layers are marked Asset');
  ok(await tag_('ZZ Ponds') === '', 'a reference layer has no Asset mark');
  ok(!(await page.$('#layersPanel .layer-row:has-text("ZZ Old ponds")')), 'a hidden layer stays off the panel');
  const heads = await page.$$eval('#layersPanel .layer-group .group-name', l => l.map(x => x.textContent));
  ok(heads.includes('Clothing') && heads.includes('Vehicle'), `each asset layer sits under its feature class (${heads.join(' | ')})`);
  // things with no location still count, and say so
  const cl = await page.$eval('#layersPanel .layer-row:has-text("ZZ Clothing")', e => ({ n: e.querySelector('.layer-n').textContent, sub: e.querySelector('.layer-sub')?.textContent || '' }));
  ok(cl.n === '1' && /1 with no location/.test(cl.sub), `a layer of things with no location counts them and says so (${cl.n} · ${cl.sub})`);
  await scan('panel');

  // ── the table lists them too
  await page.click('#layersPanel .layer-row:has-text("ZZ Clothing") button[aria-label^="More for"]');
  await page.click('.pop-menu >> text=Attribute table');
  await page.waitForSelector('.attr-body table tbody tr');
  const t = await page.evaluate(() => ({ rows: document.querySelectorAll('.attr-body tbody tr').length, tagged: !!document.querySelector('.attr-body tbody tr .no-loc'), count: document.querySelector('.attr-head .count').textContent }));
  ok(t.rows === 1 && t.tagged && /1 with no location/.test(t.count), `the table lists a thing with no location and marks it (${t.count})`);
  await scan('table');

  // ── Admin › Layers › On the Layers panel
  await page.goto('http://localhost:8765/index.html#/admin/layers');
  await page.waitForSelector('.pl-row[data-pl="811"]');
  const list = await page.$$eval('.pl-row', l => l.map(r => r.dataset.pl));
  ok(['811', '812', '813', '814'].every(id => list.includes(id)), `every map layer is listed, the hidden one too (${list.join(',')})`);
  const plHeads = await page.$$eval('.pl-head', l => l.map(x => x.firstChild.textContent));
  ok(plHeads.includes('Land') && plHeads.includes('Clothing'), `grouped under the panel's feature class headings (${plHeads.join(' | ')})`);
  ok(await page.$eval('.pl-row[data-pl="811"] .pl-type-fixed', e => e.textContent) === 'Asset', 'an assets layer is always Asset');
  ok(await page.$eval('.pl-row[data-pl="811"] .pl-meta', e => e.textContent).then(s => /1 thing/.test(s)), 'it says how many things');
  ok(await page.$eval('.pl-row[data-pl="814"]', e => e.classList.contains('is-hidden') && !e.querySelector('input[type=checkbox]').checked), 'a hidden layer shows unticked');
  await scan('admin');

  // show the hidden layer again → the archived mark goes, nothing else
  await page.check('.pl-row[data-pl="814"] input[type=checkbox]');
  await page.waitForFunction(() => !document.querySelector('.pl-row[data-pl="814"]').classList.contains('is-hidden'));
  const p814 = patches('map_sets', 814).at(-1);
  ok(p814 && !('archived' in p814.definition) && p814.definition.source === KEY, 'showing it again only takes the hidden mark off');
  // hide one → kept, marked archived
  await page.uncheck('.pl-row[data-pl="812"] input[type=checkbox]');
  await page.waitForFunction(() => document.querySelector('.pl-row[data-pl="812"]').classList.contains('is-hidden'));
  ok(/^\d{4}-\d\d-\d\d$/.test(patches('map_sets', 812).at(-1)?.definition?.archived || ''), 'hiding a layer keeps it, marked hidden');
  ok(!calls.some(c => c.method === 'DELETE'), 'nothing is deleted');
  // rename
  await page.fill('.pl-row[data-pl="811"] .pl-name', 'ZZ Closet');
  await page.press('.pl-row[data-pl="811"] .pl-name', 'Tab');
  await page.waitForFunction(() => document.querySelector('.pl-row[data-pl="811"] .pl-name').value === 'ZZ Closet');
  await page.waitForTimeout(300);
  ok(patches('map_sets', 811).some(b => b.name === 'ZZ Closet'), 'renaming writes the layer name');
  // layer type of an uploaded layer: on its layer source (one place)
  await page.selectOption('.pl-row[data-pl="813"] .pl-type', 'asset');
  await page.waitForTimeout(400);
  ok(patches('layer_sources', 940).some(b => b.definition?.layer_type === 'asset') && !patches('map_sets', 813).some(b => b.definition?.layer_type), 'an uploaded layer\'s type is saved on its layer source only');
  // order: move Old ponds above Ponds
  await page.click('.pl-row[data-pl="814"] [data-move="up"]');
  await page.waitForFunction(() => [...document.querySelectorAll('.pl-row')].map(r => r.dataset.pl).indexOf('814') < [...document.querySelectorAll('.pl-row')].map(r => r.dataset.pl).indexOf('813'));
  ok(patches('map_sets', 814).some(b => b.sort === 2) && patches('map_sets', 813).some(b => b.sort === 3), 'moving a layer up swaps its order with the one above');
  // the panel follows
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('#layersPanel .layer-row:has-text("ZZ Closet")');
  const water = await page.$$eval('#layersPanel .layer-row .layer-name', l => l.map(x => x.firstChild.textContent));
  ok(water.indexOf('ZZ Old ponds') >= 0 && water.indexOf('ZZ Old ponds') < water.indexOf('ZZ Ponds') && !water.includes('ZZ Vehicles'), `the panel shows the changes (${water.join(', ')})`);
  ok(await tag_('ZZ Ponds') === 'Asset', 'and the retyped layer is marked Asset');
  await page.screenshot({ path: new URL(`./shots/${tag}-asset-layers-panel.png`, import.meta.url).pathname });
  await page.goto('http://localhost:8765/index.html#/admin/layers');
  await page.waitForSelector('.pl-row');
  await page.$eval('.pl', e => e.scrollIntoView());
  await (await page.$('.pl')).screenshot({ path: new URL(`./shots/${tag}-asset-layers-admin.png`, import.meta.url).pathname });

  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) { ok(false, `test crashed: ${e.stack || e}`); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
