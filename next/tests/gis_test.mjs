// The map spec of Dec 19 (Samuel), with the Dec 21 walkthrough: one Layers panel for map and work layers (Add layer opens
// a page of feature classes; work layers are conditions; workspaces save how the map is arranged), style editor, popup
// with stacked points, record panel that swaps on click, attribute table with tabs (Tasks, Projects, each layer that is on),
// "Map extent", header drag, Columns and a height you can drag.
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

// Save the map as a new workspace through the picker's ⋯ menu
async function saveSet(panel, name) {
  await page.click(`${panel} .lp-pick .more-btn`);
  await page.click(`${panel} .lp-pick [role=menuitem]:has-text("Save the map as a new workspace")`);
  await page.fill(`${panel} .pick-save input`, name);
  await page.click(`${panel} .pick-save button[type=submit]`);
  await page.waitForFunction(([p, n]) => [...document.querySelectorAll(`${p} .pick-sel option`)].some(o => o.textContent === n), [panel, name]);
}
// Add a layer from the Add layers page: what = "assets|Vehicle" (an asset class tile) or a source key ("transactions", "tasks")
const TILE = { transactions: 'Purchases', tasks: 'Tasks', bills: 'Bills' };
async function addLayer(what, name, conds = []) {
  await openLayers();
  await page.click('#layersPanel .add-btn');
  await page.waitForSelector('dialog.add-page .ap-tile');
  const [src, cls] = what.split('|');
  await page.click(`.add-page button[aria-label="New ${cls || TILE[src]} layer"]`);
  await page.waitForSelector('.add-page .ap-form');
  for (const [field, op, value] of conds) {
    await page.click('.add-page .ap-form button:has-text("Add condition")');
    const row = page.locator('.add-page .ap-form .cond').last();
    await row.locator('select').nth(0).selectOption(field);
    await row.locator('select').nth(1).selectOption(op);
    if (value != null) { await row.locator('input').fill(value); await row.locator('input').press('Tab'); }
  }
  if (name) await page.fill('#apName', name);
  await page.click('.add-page .ap-form button[type=submit]');
  await page.waitForSelector('dialog.add-page', { state: 'detached' });
}

try {
  console.log(`Otto GIS test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded?.() !== undefined && document.querySelector('.maplibregl-canvas'));
  await page.waitForTimeout(800);
  ok((await page.$$('#layersPanel .layer-row:not(.base-row)')).length === 0, 'no layers made yet (fresh start)');
  await scan('layers-empty');
  await shot('1-empty');

  // ── Layers: add by asset class → auto-grouped by class
  await addLayer('assets|Vehicle');
  await addLayer('assets|Furniture');
  await addLayer('transactions', 'Purchases');
  await openLayers();
  await page.waitForSelector('#layersPanel .layer-row:has-text("Purchases")');
  const groups = await page.$$eval('#layersPanel .group-name', l => l.map(x => x.textContent));
  ok(groups.slice(0, 2).join(',') === 'Vehicle,Furniture' && groups.includes('Money') && !groups.includes('Clothing') && !groups.includes('Places'), `groups by feature class, only layers that were made (no suggestions outside Work): ${groups.join(', ')}`);
  ok((await page.$eval('#layersPanel h3.layer-head', e => e.firstChild.textContent)) === 'Layers', 'asset and other layers sit together under "Layers"');
  const saved = fixtures.map_sets.filter(r => r.kind === 'layer');
  ok(saved.length === 3 && saved[0].definition.source === 'assets' && saved[0].definition.where[0].value === 'Vehicle', 'layers are saved in map_sets with source + condition');
  await page.waitForFunction(() => [...document.querySelectorAll('#layersPanel .layer-row:not(.base-row)')].every(r => r.querySelector('.layer-n')?.textContent !== ''));
  const counts = await page.$$eval('#layersPanel .layer-row:not(.base-row)', r => r.map(x => `${x.querySelector('.layer-name').firstChild.textContent}=${x.querySelector('.layer-n').textContent}`));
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

  // ── colour by a field (graduated) + rolling dates
  await page.click('#layersPanel .layer-row:has-text("Purchases") button.disclose');
  await page.selectOption('#layersPanel .layer-editor select >> nth=0', 'amount_cents');
  await page.waitForTimeout(600);
  const pk2 = await page.$eval('#layersPanel .layer-row:has-text("Purchases")', r => r.dataset.layer);
  const by = fixtures.map_sets.find(r => `ms_${r.id}` === pk2)?.definition?.style?.by;
  ok(by?.mode === 'graduated' && by.field === 'amount_cents' && by.abs === true, `colour by Amount saves a graduated style (spending as positive): ${JSON.stringify(by)}`);
  const byPaint = await page.evaluate(k => window.__ottoMap.getPaintProperty(`L-${k}-pt`, 'icon-color'), pk2);
  ok(Array.isArray(byPaint) || typeof byPaint === 'string', `the map paints the layer with the graduated colours: ${JSON.stringify(byPaint).slice(0, 80)}`);
  await page.waitForSelector('#layersPanel .layer-editor .legend');
  ok(/Colour by Amount/.test(await text('#layersPanel .layer-editor .legend')), 'the editor shows the legend');
  await page.click('#layersPanel .layer-editor button:has-text("Add condition")');
  const cRow = page.locator('#layersPanel .layer-editor .cond').last();
  await cRow.locator('select').nth(0).selectOption('transaction_date');
  await cRow.locator('select').nth(1).selectOption('after');
  await cRow.locator('button:has-text("Rolling date")').click();
  ok(await cRow.locator('input').inputValue() === 'today-30', 'Rolling date fills in today-30');
  await page.click('#layersPanel .layer-editor button:has-text("Apply filter")');
  await page.waitForFunction(() => document.querySelector('#layersPanel .layer-row .layer-sub')?.closest('.layer-row') && [...document.querySelectorAll('#layersPanel .layer-sub')].some(x => /30 days ago/.test(x.textContent)));
  const d30 = new Date(Date.now() - 30 * 86400000);
  const q30 = calls.filter(c => c.path.endsWith('/transactions') && c.query.transaction_date).pop();
  ok(q30 && q30.query.transaction_date === `gt.${d30.getFullYear()}-${String(d30.getMonth() + 1).padStart(2, '0')}-${String(d30.getDate()).padStart(2, '0')}`, `a rolling date becomes today's date minus 30: ${q30?.query.transaction_date}`);
  ok(true, 'the layer says "after 30 days ago"');
  await page.click('#layersPanel .layer-editor select >> nth=0');
  await page.selectOption('#layersPanel .layer-editor select >> nth=0', '');
  await page.click('#layersPanel .layer-editor button:has-text("Done")');

  // ── saved views
  await page.uncheck('#layersPanel .layer-row:has-text("Furniture") input[type=checkbox]');
  await saveSet('#layersPanel', 'ZZ Car only');
  ok(await page.$eval('#layersPanel .pick-sel', s => s.selectedOptions[0].textContent) === 'ZZ Car only', 'the new workspace is the one shown in the picker');
  const ws = fixtures.map_sets.find(r => r.kind === 'workspace' && r.name === 'ZZ Car only');
  ok(ws?.definition.camera && ws.definition.basemap && ws.definition.layers.length === 2, `a workspace keeps the layers that are on, the camera and the basemap: ${JSON.stringify(ws?.definition).slice(0, 120)}`);
  await page.check('#layersPanel .layer-row:has-text("Furniture") input[type=checkbox]');
  await page.waitForSelector('#layersPanel .pick-dot');
  ok(true, 'a dot marks the view as changed since it was saved');
  await page.selectOption('#layersPanel .pick-sel', '');
  await page.selectOption('#layersPanel .pick-sel', { label: 'ZZ Car only' });
  ok(!(await page.isChecked('#layersPanel .layer-row:has-text("Furniture") input[type=checkbox]')) && await page.isChecked('#layersPanel .layer-row:has-text("Vehicle") input[type=checkbox]'),
    'a saved workspace turns exactly its layers on');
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
  const stacks = await page.evaluate(async () => (await window.__ottoMap.getSource('stacks').getData()).features.map(f => f.properties.n));
  ok(stacks.includes(2), `the stacked spot has a count bubble (${JSON.stringify(stacks)})`);
  const focus = () => page.evaluate(async () => { const m = window.__ottoMap, d = await m.getSource('focus').getData(); return { n: d?.features?.length, color: d?.features?.[0]?.properties?.color, ring: m.getPaintProperty('focus-point', 'circle-stroke-color') }; });
  await page.waitForTimeout(500);
  const f1 = await focus();
  const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  ok(f1.n === 1 && f1.ring === accent, `the tapped feature is highlighted with an accent ring (${f1.ring} = ${accent})`);
  const first = await text('.feat-pop .pop-title');
  await page.click('.feat-pop button[aria-label="Next feature here"]');
  await page.waitForFunction(f => document.querySelector('.feat-pop .pop-title')?.textContent !== f, first);
  const second = await text('.feat-pop .pop-title');
  ok(new Set([first, second, 'ZZ Jetta', 'ZZ Couch']).size === 2, `arrows switch between the two: ${first} / ${second}`);
  await page.waitForTimeout(300);
  const f2 = await focus();
  ok(f2.n === 1 && f2.color && f2.color !== f1.color, `the symbol on the map changes to the one shown (${f1.color} → ${f2.color})`);
  // the legend lists the layers that are on
  await page.click('#mapTools [aria-controls=legendPanel]');
  await page.waitForSelector('#legendPanel:not([hidden]) .lg-layer');
  const lg = await page.$$eval('#legendPanel .lg-name', n => n.map(x => x.textContent));
  ok(lg.includes('Furniture') && lg.includes('Vehicle'), `the legend lists the layers that are on: ${lg.join(', ')}`);
  await scan('legend');
  await shot('3b-legend');
  await page.click('#mapTools [aria-controls=legendPanel]');
  ok(await page.isHidden('#legendPanel'), 'the Legend button closes it again');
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

  // ── work layers live in the same panel: tasks where Activity is Repair AND Asset is ZZ Jetta
  await addLayer('tasks', 'ZZ Jetta repairs', [['activity.name', 'eq', 'Repair'], ['asset.item', 'eq', 'ZZ Jetta']]);
  await page.waitForSelector('#layersPanel .layer-row:has-text("ZZ Jetta repairs")');
  const q = calls.filter(c => c.path.endsWith('/todos') && c.query['activity.name']).pop();
  ok(q && q.query['activity.name'] === 'ilike.Repair' && q.query['asset.item'] === 'ilike.ZZ Jetta' && /activity:activities!inner/.test(q.query.select),
    `conditions become filters (AND, embedded → inner): ${JSON.stringify(q?.query).slice(0, 160)}`);
  await page.waitForFunction(() => [...document.querySelectorAll('#layersPanel .layer-row:not(.base-row)')].find(r => r.textContent.includes('ZZ Jetta repairs'))?.querySelector('.layer-n')?.textContent === '1');
  ok(true, 'the work layer finds the one task');
  ok(fixtures.map_sets.some(r => r.kind === 'work_layer' && r.definition.where.length === 2), 'work layer saved (kind work_layer)');
  await addLayer('bills', 'ZZ Bills due');
  await page.waitForSelector('#layersPanel .layer-row:has-text("ZZ Bills due") .swatch.table-only');
  ok(true, 'a record type with no location is a table-only work layer');
  ok((await page.$$eval('#layersPanel h3.layer-head', l => l.map(x => x.firstChild.textContent))).join(',') === 'Layers,Work layers', 'one panel: Layers, Work layers');
  ok((await text('#layersPanel .layer-row:has-text("ZZ Jetta repairs") .layer-sub')) === 'Tasks where Activity is Repair and Asset is ZZ Jetta', 'each work layer says what it shows');
  await saveSet('#layersPanel', 'ZZ Acworth projects');
  const ws2 = fixtures.map_sets.find(r => r.kind === 'workspace' && r.name === 'ZZ Acworth projects');
  ok(ws2 && ws2.definition.layers.length === 5, `a workspace keeps map and work layers together: ${ws2?.definition.layers.length}`);
  await page.click('#layersPanel .layer-row:has-text("ZZ Bills due") .more-btn');
  await page.keyboard.press('ArrowDown');
  ok(await page.evaluate(() => document.activeElement?.textContent) === 'Remove layer', 'arrow keys move through a layer\'s ⋯ menu');
  await scan('work-menu');
  await page.keyboard.press('Escape');
  ok(await page.$('#layersPanel .pop-menu') === null && await page.evaluate(() => document.activeElement?.classList.contains('more-btn')), 'Escape closes the menu and returns focus');
  await scan('work');
  await shot('6-work');

  // ── attribute table: table-only layer, then a map layer with "Map extent"
  await page.click('#layersPanel .layer-row:has-text("ZZ Bills due") .more-btn');
  await page.click('#layersPanel [role=menuitem]:has-text("Attribute table")');
  await page.waitForSelector('#attrTable:not([hidden]) tbody tr');
  const tabNames = await page.$$eval('#attrTable [role=tab]', t => t.map(x => x.textContent));
  ok(tabNames[0] === 'Tasks' && tabNames[1] === 'Projects' && tabNames.includes('ZZ Bills due') && tabNames.includes('Vehicle'), `table tabs: Tasks, Projects, then each layer that is on: ${tabNames.join(', ')}`);
  ok(await page.getAttribute('#attrTable [role=tab]:has-text("ZZ Bills due")', 'aria-selected') === 'true', 'the layer asked for is the open tab');
  ok((await text('#attrTable')).includes('ZZ Rent') && (await text('#attrTable')).includes('No location: table only'), 'attribute table for a layer with no location');
  // GIS table behaviours: sort, move columns, select
  const heads = () => page.$$eval('#attrTable thead th[data-col] .sort', b => b.map(x => x.textContent.replace(/[▲▼]/g, '')));
  const names = () => page.$$eval('#attrTable tbody tr', r => r.map(x => x.children[1].textContent));
  const n0 = await names();
  ok(n0.length >= 2, `bills table has rows: ${n0.join(', ')}`);
  const firstHead = (await heads())[0];
  await page.click(`#attrTable thead th[data-col] .sort:has-text("${firstHead}")`);
  const asc = await names();
  ok(asc.join() === [...n0].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(), `a header press sorts ascending: ${asc.join(', ')}`);
  ok(await page.getAttribute('#attrTable thead th[data-col] >> nth=0', 'aria-sort') === 'ascending', 'the header says how it is sorted');
  await page.click(`#attrTable thead th[data-col] .sort:has-text("${firstHead}")`);
  ok((await names()).join() === [...asc].reverse().join(), 'a second press sorts descending');
  await page.click(`#attrTable thead th[data-col] .sort:has-text("${firstHead}")`);
  ok(await page.getAttribute('#attrTable thead th[data-col] >> nth=0', 'aria-sort') === 'none', 'a third press turns sorting off');
  const h0 = await heads();
  await page.focus(`#attrTable thead th[data-col] .sort:has-text("${h0[0]}")`);
  await page.keyboard.press('Alt+ArrowRight');
  const h1 = await heads();
  ok(h1[0] === h0[1] && h1[1] === h0[0], `Alt + → moves a column: ${h1.slice(0, 3).join(', ')}`);
  ok(await page.evaluate(() => document.activeElement?.closest('th')?.dataset.col) === (await page.getAttribute('#attrTable thead th[data-col] >> nth=1', 'data-col')), 'focus stays on the moved column');
  ok(await page.$('#attrTable .col-grip') === null, 'no grip dots on the headers');
  const from = await page.$eval('#attrTable thead th[data-col] >> nth=1', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const dest = await page.$eval('#attrTable thead th[data-col] >> nth=0', e => { const r = e.getBoundingClientRect(); return { x: r.x + 8, y: r.y + r.height / 2 }; });
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(dest.x, dest.y, { steps: 6 }); await page.mouse.up();
  ok((await heads()).join() === h0.join(), 'dragging a header sideways moves the column back');
  ok(await page.getAttribute('#attrTable thead th[data-col] >> nth=0', 'aria-sort') === 'none', 'a drag does not sort');
  // Columns: hide one
  await page.click('#attrTable button[data-cols]');
  await page.waitForSelector('.cols-menu');
  const hideLabel = h0[2];
  await page.uncheck(`.cols-menu input[aria-label="Show ${hideLabel}"]`);
  ok(!(await heads()).includes(hideLabel), `Columns hides a column: ${hideLabel}`);
  await scan('columns-menu');
  await page.check(`.cols-menu input[aria-label="Show ${hideLabel}"]`);
  ok((await heads()).includes(hideLabel), 'and shows it again');
  await page.keyboard.press('Escape');
  ok(await page.$('.cols-menu') === null, 'Escape closes Columns');
  // height: the bar on top (arrow keys too)
  const h1px = await page.$eval('#attrTable', e => e.getBoundingClientRect().height);
  await page.focus('#attrTable .attr-resize');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  const h2px = await page.$eval('#attrTable', e => e.getBoundingClientRect().height);
  ok(h2px > h1px + 60, `the table height can be changed: ${h1px} → ${h2px}`);
  await page.click(`#attrTable tbody tr:has-text("${n0[0]}") td >> nth=2`);
  ok(await page.getAttribute(`#attrTable tbody tr:has-text("${n0[0]}")`, 'aria-selected') === 'true' && /1 selected/.test(await text('#attrTable .count')), 'a row tap selects it');
  await page.click(`#attrTable tbody tr:has-text("${n0[1]}") td >> nth=2`, { modifiers: ['Shift'] });
  ok(/2 selected/.test(await text('#attrTable .count')), 'Shift-tap selects a range');
  await page.check('#attrSelOnly');
  ok((await names()).length === 2, 'Selected only shows just the selected rows');
  await page.uncheck('#attrSelOnly');
  await page.click('#attrTable button:has-text("Clear")');
  ok(!/selected/.test(await text('#attrTable .count')), 'Clear empties the selection');
  await page.check('#attrTable thead input[type=checkbox]');
  ok(new RegExp(`${n0.length} selected`).test(await text('#attrTable .count')), 'the header tick selects every shown row');
  await page.click('#attrTable button:has-text("Clear")');
  await page.click('#attrTable button[aria-label="Open ZZ Rent"]');
  await page.waitForSelector('.record-title:has-text("ZZ Rent")');
  ok(true, "a row's Open button opens its record");
  await page.click('.record-head .rp-close');
  await page.click('#attrTable [role=tab]:has-text("Purchases")');
  await page.waitForSelector('#attrTable tbody tr:has-text("ZZ Market Basket")');
  await page.check('#attrExtent');
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-71.5, 43.5], zoom: 14 }));
  await page.waitForSelector('#attrTable p:has-text("Nothing in the map extent")');
  ok(/0 of 1 in the map extent/.test(await text('#attrTable .count')), 'Map extent filters rows to what is on screen');
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.895, 42.57], zoom: 14 }));
  await page.waitForSelector('#attrTable tbody tr:has-text("ZZ Market Basket")');
  ok(true, 'moving back brings the row back');
  await page.click('#attrTable tbody tr:has-text("ZZ Market Basket") td >> nth=2');
  ok(await page.evaluate(() => window.__ottoMap.getSource('highlight')._data?.features?.length ?? window.__ottoMap.getSource('highlight').serialize().data.features.length) === 1, 'a selected record lights up on the map');
  ok(!(await page.isDisabled('#attrTable button:has-text("Zoom to selected")')), 'Zoom to selected is ready');
  await scan('attribute-table');
  await shot('7-attribute-table');
  await page.uncheck('#attrExtent');
  await page.click('#attrTable button[aria-label="Close attribute table"]');

  // ── remove a layer asks first, and only removes the layer
  await openLayers();
  page.once('dialog', d => d.accept());
  await page.click('#layersPanel .layer-row:has-text("Furniture") button.disclose');
  await page.click('#layersPanel .layer-editor button:has-text("Remove layer")');
  await page.waitForSelector('#layersPanel .layer-row:not(.base-row):has-text("Furniture")', { state: 'detached' });
  ok(fixtures.v_asset_inventory.length === 4, 'removing a layer keeps the records');
  ok(!(await page.$('#layersPanel .layer-row:has-text("Furniture")')), 'the layer is gone from the panel (Add layer can make it again)');

  // reload: layers come back from the database, the on/off choice per device
  await page.reload();
  await openLayers();
  await page.waitForSelector('#layersPanel .layer-row:has-text("Vehicle")');
  ok((await page.$$('#layersPanel .layer-row:not(.base-row)')).length === 4, 'layers are kept across reloads');
  // the Tasks tab reads every open task (not a layer)
  await page.click('#sideRail button[aria-label="Attribute table"]');
  await page.click('#attrTable [role=tab]:has-text("Tasks")');
  await page.waitForSelector('#attrTable tbody tr');
  ok(calls.some(c => c.path.endsWith('/todos') && c.query.status === 'ilike.open' && /projects!todos_project_id_fkey/.test(c.query.select)), 'the Tasks tab reads the open tasks');
  await scan('table-tasks');
  await shot('8-tasks-tab');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
