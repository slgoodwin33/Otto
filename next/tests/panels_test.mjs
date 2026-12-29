// Samuel, Dec 28: "For my layers they should all be called layers but be separated clearly by feature class. The table and
// panels and everything should be dragable." Each feature class is its own heading (Land, Land › Parcels); a map layer's
// second line never says "Assets"; the Layers panel, the legend and Ask Otto move and resize (iPad / desktop) or change height
// (the iPhone sheet), remember where they were left, and a drag on them never moves the map.
//   node next/tests/panels_test.mjs     (WIDE=1 for desktop)
import { serve, launch, axe, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const KEY = 'gis_zzlots';
fixtures.layer_sources.push({ id: 930, key: KEY, label: 'ZZ Town parcels', folder: 'ZZ', kind: 'gis', spatial: true, sort: 1000, hidden: false, min_zoom: null, max_zoom: null,
  feature_class: 'parcels', definition: { geometry: 'polygon', title: 'addr', properties: [{ key: 'addr', label: 'Address' }], features: 2 }, notes: null, created_at: '2026-12-28T12:00:00Z' });
const sq = (x, y, d = 0.0003) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
fixtures.gis_features.push({ id: 9301, layer_key: KEY, import_batch_id: null, global_id: '00000000-0000-4000-8000-000000009301', geojson: sq(-70.881, 42.558), properties: { addr: 'ZZ 1 Lot St' } },
  { id: 9302, layer_key: KEY, import_batch_id: null, global_id: '00000000-0000-4000-8000-000000009302', geojson: sq(-70.879, 42.558), properties: { addr: 'ZZ 2 Lot St' } });
const style = { color: '#2F80ED', symbol: 'circle', size: 1 };
fixtures.map_sets.push(
  { id: 801, code: 'MS-00801', kind: 'layer', name: 'ZZ Land', feature_class: 'land', definition: { source: 'assets', where: [{ field: 'asset_class', op: 'eq', value: 'Furniture' }], style }, sort: 0 },
  { id: 802, code: 'MS-00802', kind: 'layer', name: 'ZZ Parcels', feature_class: 'parcels', definition: { source: KEY, where: [], style }, sort: 1 });

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const center = () => page.evaluate(() => { const c = window.__ottoMap.getCenter(); return [c.lng.toFixed(6), c.lat.toFixed(6), window.__ottoMap.getZoom().toFixed(3)].join(','); });
const drag = async (sel, dx, dy) => {
  const b = await (await page.$(sel)).boundingBox();
  const x = b.x + Math.min(40, b.width / 2), y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + dx * i / 8, y + dy * i / 8);
  await page.mouse.up();
};
const box = sel => page.$eval(sel, e => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
try {
  console.log(`Otto panels test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('#layersPanel .layer-row:has-text("ZZ Parcels")');

  // ── one heading per feature class
  const heads = await page.$$eval('#layersPanel .layer-group .group-name', l => l.map(x => x.textContent));
  ok(heads.includes('Land') && heads.includes('Land › Parcels'), `each feature class is its own heading: ${heads.join(' | ')}`);
  const subs = await page.$$eval('#layersPanel .layer-row .layer-sub', l => l.map(x => x.textContent));
  ok(!subs.some(s => /Assets/.test(s)), `no map layer's second line calls it an asset layer (${subs.join(' | ') || 'none'})`);
  ok((await page.$eval('#layersPanel .layer-group', e => getComputedStyle(e.querySelector('.layer-class')).backgroundColor)) !== 'rgba(0, 0, 0, 0)', 'a heading is a band of its own');

  const c0 = await center();
  if (WIDE) {
    // ── docked: make it wider by its edge
    const w0 = (await box('#layersPanel')).w;
    const e = await box('#layersPanel .mv-edge');
    await page.mouse.move(e.x + 4, e.y + 200); await page.mouse.down(); await page.mouse.move(e.x + 84, e.y + 200, { steps: 6 }); await page.mouse.up();
    const w1 = (await box('#layersPanel')).w;
    ok(w1 > w0 + 60, `docked, its edge makes it wider (${w0} → ${w1} px)`);
    // ── drag the header: it comes off the edge and floats; the map doesn't move
    await drag('#layersPanel .lp-title', 300, 120);
    await page.waitForTimeout(400);   // the map buttons slide over
    const b = await box('#layersPanel');
    ok(await page.$eval('#layersPanel', el => el.classList.contains('is-floating')) && b.x > 200 && b.y > 40, `dragging its header moves it over the map (${b.x}, ${b.y})`);
    ok(await page.evaluate(() => document.body.classList.contains('layers-floating')) && (await box('#sideRail')).x < 40, `the map buttons get the left side back (${JSON.stringify(await page.evaluate(() => ({ cls: document.body.className, side: document.body.dataset.side, sw: getComputedStyle(document.querySelector('.stage')).getPropertyValue('--side-w') })))}, rail x ${(await box('#sideRail')).x})`);
    ok(await center() === c0, 'the map did not pan while the panel was dragged');
    // ── the corner makes it bigger
    const g = await box('#layersPanel .mv-resize');
    await page.mouse.move(g.x + 9, g.y + 9); await page.mouse.down(); await page.mouse.move(g.x + 89, g.y + 9 - 100, { steps: 6 }); await page.mouse.up();
    const b2 = await box('#layersPanel');
    ok(b2.w > b.w + 60 && b2.h < b.h - 60, `the corner resizes it (${b.w}×${b.h} → ${b2.w}×${b2.h})`);
    await page.screenshot({ path: new URL(`./shots/${tag}-panels-1-floating.png`, import.meta.url).pathname });
    // ── remembered after a reload
    await page.reload(); await page.waitForSelector('#layersPanel .layer-row:has-text("ZZ Parcels")');
    const b3 = await box('#layersPanel');
    ok(Math.abs(b3.x - b2.x) < 3 && Math.abs(b3.w - b2.w) < 3, `where it was left is remembered (${b3.x}, ${b3.y}, ${b3.w}×${b3.h})`);
    // ── keyboard: arrows on the corner grip move it; Enter puts it back on the edge
    await page.focus('#layersPanel .mv-resize'); await page.keyboard.press('ArrowLeft');
    ok((await box('#layersPanel')).x === b3.x - 24, 'the arrow keys move it');
    await page.keyboard.press('Enter');
    const b4 = await box('#layersPanel');
    ok(b4.x === 0 && !(await page.$eval('#layersPanel', el => el.classList.contains('is-floating'))), `Enter puts it back on the left edge (${JSON.stringify(b4)})`);
    await scan('layers panel');
    // ── a double-click on the header also docks it
    await drag('#layersPanel .lp-title', 260, 60);
    await page.dblclick('#layersPanel .lp-title');
    ok((await box('#layersPanel')).x === 0, 'a double-click on its header docks it again');
    // ── Ask Otto moves too
    await page.click('[data-chat]');
    await page.waitForSelector('#chatPanel .chat-head');
    const a0 = await box('#chatPanel');
    await drag('#chatPanel .chat-head h2', -400, 80);
    const a1 = await box('#chatPanel');
    ok(a1.x < a0.x - 300 && a1.y > 40, `Ask Otto moves by its header (${a0.x} → ${a1.x})`);
    await page.keyboard.press('Escape');
  } else {
    // ── iPhone: drag the sheet's header up to make it taller; remembered
    const h0 = (await box('#layersPanel')).h;
    await drag('#layersPanel .lp-title', 0, -200);
    const h1 = (await box('#layersPanel')).h;
    ok(h1 > h0 + 150, `the Layers sheet grows when its header is dragged up (${h0} → ${h1} px)`);
    ok(await center() === c0, 'the map did not pan while the sheet was dragged');
    await page.screenshot({ path: new URL(`./shots/${tag}-panels-1-tall-sheet.png`, import.meta.url).pathname });
    await page.reload(); await page.waitForSelector('#layersPanel .layer-row:has-text("ZZ Parcels")');
    const h2 = (await box('#layersPanel')).h;
    ok(Math.abs(h2 - h1) < 4, `its height is remembered (${h2} px)`);
    await scan('layers sheet');
  }
  // ── the legend card moves by its header
  await page.click('#mapTools [aria-controls=legendPanel]');
  await page.waitForSelector('#legendPanel:not([hidden]) .bm-head');
  const l0 = await box('#legendPanel');
  const c1 = await center();
  await drag('#legendPanel .bm-head h2', WIDE ? -120 : -50, 90);
  const l1 = await box('#legendPanel');
  ok(l1.x < l0.x - (WIDE ? 80 : 40) && l1.y > l0.y + 60, `the legend moves by its header (${l0.x},${l0.y} → ${l1.x},${l1.y})`);
  ok(await center() === c1, 'the map did not pan while the legend was dragged');
  await page.screenshot({ path: new URL(`./shots/${tag}-panels-2-legend.png`, import.meta.url).pathname });
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  ok(false, `test crashed: ${e.stack || e.message}`);
} finally {
  await browser.close(); server.close();
  console.log(failures ? `${failures} failed` : 'all passed');
  process.exit(failures ? 1 : 0);
}
