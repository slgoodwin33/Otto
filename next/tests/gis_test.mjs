// The map spec of Dec 19 (Samuel): Layers panel (add by asset class, auto-grouped, toggle, style editor, saved views),
// popup with stacked points, record panel that swaps on click, Work panel (work layers as conditions, workspaces),
// attribute table for any layer (table-only ones too) with "Map extent".
//   node next/tests/gis_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-gis-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const text = sel => page.textContent(sel);
const openLayers = async () => { if (await page.isHidden('#layersPanel')) await page.click('#sideRail [data-side=layers]'); };
const openWork = async () => { if (await page.isHidden('#pagePanel')) await page.click('#sideRail [data-side=work]'); };

// Add a layer from the panel's Add form: what = option value ("assets|Vehicle", "transactions", ...)
// Save what's on as a new view / workspace through the picker's ⋯ menu
async function saveSet(panel, name) {
  await page.click(`${panel} .lp-pick .more-btn`);
  await page.click(`${panel} .lp-pick [role=menuitem]:has-text("Save what's on")`);
  await page.fill(`${panel} .pick-save input`, name);
  await page.click(`${panel} .pick-save button[type=submit]`);
  await page.waitForFunction(([p, n]) => [...document.querySelectorAll(`${p} .pick-sel option`)].some(o => o.textContent === n), [panel, name]);
}
async function addLayer(panel, what, name, conds = []) {
  await page.click(`${panel} .add-btn`);
  await page.waitForSelector(`${panel} .add-form select`);
  await page.waitForFunction(p => document.querySelectorAll(`${p} .add-form select option`).length > 5, panel);
  await page.selectOption(`${panel} .add-form > .form-row select`, what);
  for (const [field, op, value] of conds) {
    await page.click(`${panel} .add-form button:has-text("Add condition")`);
    const row = page.locator(`${panel} .add-form .cond`).last();
    await row.locator('select').nth(0).selectOption(field);
    await row.locator('select').nth(1).selectOption(op);
    if (value != null) { await row.locator('input').fill(value); await row.locator('input').press('Tab'); }
  }
  if (name) await page.fill(`${panel} .add-form input[aria-label="Layer name"]`, name);
  await page.click(`${panel} .add-form button[type=submit]`);
  await page.waitForSelector(`${panel} .add-form`, { state: 'detached' });
}

try {
  console.log(`Otto GIS test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded?.() !== undefined && document.querySelector('.maplibregl-canvas'));
  await page.waitForTimeout(800);
  ok(/No layers yet/.test(await text('#layersPanel')), 'Layers starts empty (fresh start)');
  await scan('layers-empty');
  await shot('1-empty');

  // ── Layers: add by asset class → auto-grouped by class
  await addLayer('#layersPanel', 'assets|Vehicle');
  await addLayer('#layersPanel', 'assets|Furniture');
  await addLayer('#layersPanel', 'transactions', 'Purchases');
  await openLayers();
  await page.waitForSelector('#layersPanel .layer-row:has-text("Purchases")');
  const groups = await page.$$eval('#layersPanel .group-name', l => l.map(x => x.textContent));
  ok(groups.join(',') === 'Vehicle,Furniture,Money', `groups: asset classes first, then the rest: ${groups.join(', ')}`);
  ok((await text('#layersPanel h3.layer-head')).includes('Assets by class'), 'asset layers sit under "Assets by class"');
  const saved = fixtures.map_sets.filter(r => r.kind === 'layer');
  ok(saved.length === 3 && saved[0].definition.source === 'assets' && saved[0].definition.where[0].value === 'Vehicle', 'layers are saved in map_sets with source + condition');
  await page.waitForFunction(() => [...document.querySelectorAll('#layersPanel .layer-row')].every(r => r.querySelector('.layer-n')?.textContent !== ''));
  const counts = await page.$$eval('#layersPanel .layer-row', r => r.map(x => `${x.querySelector('.layer-name').textContent}=${x.querySelector('.layer-n').textContent}`));
  ok(counts.join(',') === 'Vehicle=1,Furniture=1,Purchases=1', `features per layer: ${counts.join(', ')}`);
  const tx = calls.filter(c => c.path.endsWith('/transactions') && c.query.location_lat === 'not.is.null');
  ok(tx.length > 0 && tx[0].query.removed_at === 'is.null', 'a map layer asks only for rows with a location');
  await scan('layers');
  await shot('2-layers');

  // toggle one layer and a whole group
  const pk = await page.$eval('#layersPanel .layer-row:has-text("Purchases")', r => r.dataset.layer);
  await page.uncheck('#layersPanel .layer-row:has-text("Purchases") input[type=checkbox]');
  ok(await page.evaluate(k => window.__ottoMap.getLayoutProperty(`L-${k}-pt`, 'visibility'), pk) === 'none', 'unticking hides the layer on the map');
  await page.check('#layersPanel .layer-row:has-text("Purchases") input[type=checkbox]');

  // ── style editor: colour + symbol
  await page.click('#layersPanel .layer-row:has-text("Vehicle") button.disclose');
  await page.waitForSelector('#layersPanel .layer-editor');
  await page.click('#layersPanel .layer-editor .color-opt[aria-label="Magenta"]');
  await page.click('#layersPanel .layer-editor .sym-opt[aria-label=star]');
  await page.waitForFunction(() => document.querySelector('#layersPanel .layer-editor .sym-opt[aria-label=star]')?.getAttribute('aria-checked') === 'true');
  const vk = await page.$eval('#layersPanel .layer-row:has-text("Vehicle")', r => r.dataset.layer);
  const paint = await page.evaluate(k => ({ c: window.__ottoMap.getPaintProperty(`L-${k}-pt`, 'icon-color'), s: window.__ottoMap.getLayoutProperty(`L-${k}-pt`, 'icon-image') }), vk);
  ok(paint.c === '#D6409F' && paint.s === 'sym-star', `style editor changes the map: ${JSON.stringify(paint)}`);
  ok(fixtures.map_sets.find(r => `ms_${r.id}` === vk).definition.style.symbol === 'star', 'the style is saved');
  await scan('style-editor');
  await shot('3-style');
  await page.click('#layersPanel .layer-editor button:has-text("Done")');

  // ── saved views
  await page.uncheck('#layersPanel .layer-row:has-text("Furniture") input[type=checkbox]');
  await saveSet('#layersPanel', 'ZZ Car only');
  ok(await page.$eval('#layersPanel .pick-sel', s => s.selectedOptions[0].textContent) === 'ZZ Car only', 'the new view is the one shown in the picker');
  await page.check('#layersPanel .layer-row:has-text("Furniture") input[type=checkbox]');
  await page.waitForSelector('#layersPanel .pick-dot');
  ok(true, 'a dot marks the view as changed since it was saved');
  await page.selectOption('#layersPanel .pick-sel', '');
  await page.selectOption('#layersPanel .pick-sel', { label: 'ZZ Car only' });
  ok(!(await page.isChecked('#layersPanel .layer-row:has-text("Furniture") input[type=checkbox]')) && await page.isChecked('#layersPanel .layer-row:has-text("Vehicle") input[type=checkbox]'),
    'a saved view turns exactly its layers on');
  await page.check('#layersPanel .layer-row:has-text("Furniture") input[type=checkbox]');

  // ── popup: the Jetta and the couch are at the same spot → arrows page through them
  await page.waitForTimeout(500);
  const pt = await page.evaluate(() => { const m = window.__ottoMap; m.jumpTo({ center: [-70.88, 42.5584], zoom: 15 }); return m.project([-70.88, 42.5584]); });
  await page.waitForTimeout(600);
  const box = await page.$eval('#map canvas', c => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y }; });
  if (!WIDE) await page.click('#sideRail [data-side=layers]');   // phone: close the sheet so the point is on screen
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await page.waitForSelector('.feat-pop .pop-title');
  ok(await page.isVisible('.feat-pop .pop-pager'), 'stacked points: the popup has arrows');
  ok((await text('.feat-pop .pop-count')) === '1 of 2', 'pager shows 1 of 2');
  const first = await text('.feat-pop .pop-title');
  await page.click('.feat-pop button[aria-label="Next feature here"]');
  await page.waitForFunction(f => document.querySelector('.feat-pop .pop-title')?.textContent !== f, first);
  const second = await text('.feat-pop .pop-title');
  ok(new Set([first, second, 'ZZ Jetta', 'ZZ Couch']).size === 2, `arrows switch between the two: ${first} / ${second}`);
  const pager = await page.$eval('.feat-pop .pop-pager', e => { const r = e.getBoundingClientRect(), p = e.closest('.maplibregl-popup-content').getBoundingClientRect(); return { right: p.right - r.right, bottom: p.bottom - r.bottom }; });
  ok(pager.right < 24 && pager.bottom < 24, `the arrows sit in the bottom corner: ${JSON.stringify(pager)}`);
  await scan('popup');
  await shot('4-popup');
  await page.click('.feat-pop button:has-text("Open record")');
  await page.waitForSelector('.record-title');
  ok((await text('.record-title')) === second, 'Open record opens the one shown');
  if (WIDE) {   // iPad/desktop: the record panel sits beside the map; on iPhone it covers the map
    // the record panel stays open and swaps to another dot
    // put the Market Basket point in the top quarter of the map (clear of the phone's record sheet)
    await page.evaluate(() => { const m = window.__ottoMap, c = m.getCanvas(); m.jumpTo({ zoom: 14, center: [-70.895, 42.57] });
      const off = m.unproject([c.clientWidth / 2, c.clientHeight * 0.22]), ctr = m.getCenter();
      m.jumpTo({ center: [-70.895 + (ctr.lng - off.lng), 42.57 + (ctr.lat - off.lat)] }); });
    await page.waitForTimeout(500);
    const g2 = await page.evaluate(() => window.__ottoMap.project([-70.895, 42.57]));
    await page.mouse.click(box.x + g2.x, box.y + g2.y);
    await page.waitForFunction(() => document.querySelector('.record-title')?.textContent === 'ZZ Market Basket');
    ok(true, 'clicking another dot swaps the record in the open panel');
    await page.waitForTimeout(300);
    ok(await page.evaluate(() => window.__ottoMap.querySourceFeatures('highlight').length) >= 1, 'the selected record is highlighted (yellow)');
    await shot('5-swap');
  }
  await page.click('.record-head .rp-close');
  await page.keyboard.press('Escape');

  // ── Work panel: work layer = tasks where Activity is Repair AND Asset is ZZ Jetta
  await openWork();
  await page.waitForSelector('#pagePanel .lp-bar:has-text("Work")');
  ok(/No work layers yet/.test(await text('#pagePanel')), 'Work starts with no work layers');
  await addLayer('#pagePanel', 'tasks', 'ZZ Jetta repairs', [['activity.name', 'eq', 'Repair'], ['asset.item', 'eq', 'ZZ Jetta']]);
  await page.waitForSelector('#pagePanel .layer-row:has-text("ZZ Jetta repairs")');
  const q = calls.filter(c => c.path.endsWith('/todos') && c.query['activity.name']).pop();
  ok(q && q.query['activity.name'] === 'ilike.Repair' && q.query['asset.item'] === 'ilike.ZZ Jetta' && /activity:activities!inner/.test(q.query.select),
    `conditions become filters (AND, embedded → inner): ${JSON.stringify(q?.query).slice(0, 160)}`);
  await page.waitForFunction(() => [...document.querySelectorAll('#pagePanel .layer-row')].find(r => r.textContent.includes('ZZ Jetta repairs'))?.querySelector('.layer-n')?.textContent === '1');
  ok(true, 'the work layer finds the one task');
  ok(fixtures.map_sets.some(r => r.kind === 'work_layer' && r.definition.where.length === 2), 'work layer saved (kind work_layer)');
  await addLayer('#pagePanel', 'bills', 'ZZ Bills due');
  await page.waitForSelector('#pagePanel .layer-row:has-text("ZZ Bills due") .swatch.table-only');
  ok(true, 'a record type with no location is a table-only work layer');
  ok((await text('#pagePanel .layer-row:has-text("ZZ Jetta repairs") .layer-sub')) === 'Tasks where Activity is Repair and Asset is ZZ Jetta', 'each work layer says what it shows');
  ok(await page.isChecked('#pagePanel .show-all input'), '"Show on the map" is ticked when every work layer is on');
  await saveSet('#pagePanel', 'ZZ Acworth projects');
  ok(fixtures.map_sets.some(r => r.kind === 'workspace' && r.definition.layers.length === 2), 'workspace saves the work layers that are on');
  ok((await page.$$('#pagePanel .tiles .tile')).length === 0, 'no module tiles in Work (the OTTO menu has them)');
  await page.click('#pagePanel .layer-row:has-text("ZZ Bills due") .more-btn');
  await page.keyboard.press('ArrowDown');
  ok(await page.evaluate(() => document.activeElement?.textContent) === 'Remove layer', 'arrow keys move through a layer\'s ⋯ menu');
  await scan('work-menu');
  await page.keyboard.press('Escape');
  ok(await page.$('#pagePanel .pop-menu') === null && await page.evaluate(() => document.activeElement?.classList.contains('more-btn')), 'Escape closes the menu and returns focus');
  await scan('work');
  await shot('6-work');

  // ── attribute table: table-only layer, then a map layer with "Map extent"
  await page.click('#pagePanel .layer-row:has-text("ZZ Bills due") .more-btn');
  await page.click('#pagePanel [role=menuitem]:has-text("Attribute table")');
  await page.waitForSelector('#attrTable:not([hidden]) tbody tr');
  ok((await text('#attrTable')).includes('ZZ Rent') && (await text('#attrTable')).includes('No location: table only'), 'attribute table for a layer with no location');
  await page.click('#attrTable tbody tr:has-text("ZZ Rent")');
  await page.waitForSelector('.record-title:has-text("ZZ Rent")');
  ok(true, 'a row opens its record');
  await page.click('.record-head .rp-close');
  await page.selectOption('#attrTable select', { label: 'Purchases' });
  await page.waitForSelector('#attrTable tbody tr:has-text("ZZ Market Basket")');
  await page.check('#attrExtent');
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-71.5, 43.5], zoom: 14 }));
  await page.waitForSelector('#attrTable p:has-text("Nothing in the map extent")');
  ok(/0 of 1 in the map extent/.test(await text('#attrTable .count')), 'Map extent filters rows to what is on screen');
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.895, 42.57], zoom: 14 }));
  await page.waitForSelector('#attrTable tbody tr:has-text("ZZ Market Basket")');
  ok(true, 'moving back brings the row back');
  await scan('attribute-table');
  await shot('7-attribute-table');
  await page.uncheck('#attrExtent');
  await page.click('#attrTable button[aria-label="Close attribute table"]');

  // ── remove a layer asks first, and only removes the layer
  await openLayers();
  page.once('dialog', d => d.accept());
  await page.click('#layersPanel .layer-row:has-text("Furniture") button.disclose');
  await page.click('#layersPanel .layer-editor button:has-text("Remove layer")');
  await page.waitForSelector('#layersPanel .layer-row:has-text("Furniture")', { state: 'detached' });
  ok(fixtures.v_asset_inventory.length === 4, 'removing a layer keeps the records');

  // reload: layers come back from the database, the on/off choice per device
  await page.reload();
  await page.waitForSelector('#layersPanel .layer-row, #pagePanel .layer-row');
  await openLayers();
  await page.waitForSelector('#layersPanel .layer-row:has-text("Vehicle")');
  ok((await page.$$('#layersPanel .layer-row')).length === 2, 'layers are kept across reloads');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
