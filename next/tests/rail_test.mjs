// Map layout (Dec 21): one button panel on the map (Layers, Ask Otto, 3D, Table, AR, then small Basemaps + Locate);
// Layers holds map and work layers in one panel; a search box floats on the map (the header search is for other modules);
// other modules are full pages; Add layer opens a page of feature classes; the account button opens a settings card.
//   node next/tests/rail_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-rail-${name}.png`) });
const state = () => page.evaluate(() => ({ side: document.body.dataset.side,
  layers: !document.getElementById('layersPanel').hidden, page: !document.getElementById('pagePanel').hidden,
  exp: [...document.querySelectorAll('#sideRail [data-side]')].map(b => b.dataset.side + ':' + b.getAttribute('aria-expanded')).join(' ') }));
try {
  console.log(`Otto rail test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await page.waitForSelector('#sideRail .rail-btn');
  await page.waitForTimeout(1200);
  ok((await page.$$eval('#sideRail .rail-label', l => l.map(x => x.textContent))).join(',') === 'Layers,Ask Otto,3D,Table,AR', 'button panel: Layers, Ask Otto, then 3D, Table, AR');
  ok(!(await page.$('#sideRail .rail-mini')), 'no small buttons left on the button panel');
  ok((await page.$$eval('#mapTools .map-tool:not(.map-compass)', l => l.map(x => x.getAttribute('aria-label')))).join(',') === 'Basemaps,Show my location,Legend', 'Basemaps, Locate and Legend are small buttons on the map');
  ok(await page.$eval('#mapTools .map-compass', b => b.hidden), 'the compass is hidden until the map is turned');
  let s = await state();
  ok(s.layers && !s.page && s.exp === 'layers:true', `Map opens with the Layers panel: ${JSON.stringify(s)}`);
  ok(await page.isVisible('#mapSearchInput') && !(await page.isVisible('#globalSearch')), 'the map has its own search; the header search is hidden on the map');
  const txt = await page.textContent('#layersPanel');
  ok((await page.$$('#layersPanel .layer-row:not(.base-row)')).length === 0 && (await page.$$('#layersPanel .base-row')).length > 2 && (await page.$$('#layersPanel section.layer-group .base-row')).length === (await page.$$('#layersPanel .base-row')).length, 'before any layer is made: only the Work layers suggestions are listed');
  ok(!/Places/.test(txt) && (await page.$$('#layersPanel .group-icon svg')).length >= 2, 'no map layer suggestions; each group has an icon');
  ok(calls.some(c => c.path.endsWith('/map_sets')), 'layers come from map_sets');
  const v1 = await axe(page); ok(!v1 || v1.length === 0, `axe layers panel: ${JSON.stringify(v1)}`);
  await shot('1-layers');

  // Add layer: a page of feature classes, assets one class at a time (never all assets as one layer)
  await page.click('#layersPanel .add-btn');
  await page.waitForSelector('dialog.add-page .ap-tile');
  const secs = await page.$$eval('.add-page .ap-sec h3', l => l.map(x => x.textContent));
  ok(secs[0] === 'Assets' && secs.includes('Money') && secs.includes('Plan'), `Add layers is organised by feature class: ${secs}`);
  const tiles = await page.$$eval('.add-page .ap-name', l => l.map(x => x.textContent));
  ok(tiles.includes('ZZ Vehicle') || tiles.some(t => /Vehicle/.test(t)), `asset classes are tiles: ${tiles.slice(0, 6)}`);
  ok(!tiles.some(t => /^All assets$|^Assets$/.test(t)), 'no "all assets" tile');
  const va = await axe(page); ok(!va || va.length === 0, `axe add layers: ${JSON.stringify(va)}`);
  await shot('1b-add');
  await page.click('.add-page button[aria-label="New Tasks layer"]');
  await page.waitForSelector('.add-page .ap-form');
  await page.fill('#apName', 'ZZ Open tasks');
  await page.click('.add-page button[type=submit]');
  await page.waitForSelector('#layersPanel .layer-row:not(.base-row):has-text("ZZ Open tasks")');
  ok(/Work layers/.test(await page.textContent('#layersPanel')) && /ZZ Open tasks/.test(await page.textContent('#layersPanel')), 'a work layer lands in the same Layers panel, under Work layers');
  const posted = calls.filter(c => c.method === 'POST' && c.path.endsWith('/map_sets')).pop();
  ok(posted?.body?.kind === 'work_layer' && posted.body.definition.source === 'tasks', 'tasks become a work layer');
  await page.click('#layersPanel .collapse-all');
  ok(await page.$$eval('#layersPanel .group-list', l => l.every(x => x.hidden)), 'Collapse all closes every group');
  await page.click('#layersPanel .collapse-all');
  ok(await page.$$eval('#layersPanel .group-list', l => l.every(x => !x.hidden)), 'Expand all opens them again');

  await page.click('#sideRail [data-side=layers]');
  s = await state(); ok(!s.layers && s.side === 'none', 'pressing Layers again closes it: map only');
  await shot('3-none');

  // Ask Otto from the button panel
  await page.click('#sideRail [data-chat]');
  await page.waitForSelector('#chatPanel:not([hidden]) textarea');
  ok(await page.getAttribute('#sideRail [data-chat]', 'aria-expanded') === 'true', 'Ask Otto opens on the right');
  await page.fill('#chatPanel textarea', 'What is overdue?');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#chatPanel .msg.otto .msg-text');
  ok(/ZZ answer/.test(await page.textContent('#chatPanel')), 'Otto answers');
  const chatCall = calls.find(c => c.path === '/functions/v1/otto-chat');
  ok(chatCall?.body?.stream === true && chatCall.body.messages.at(-1).content === 'What is overdue?', 'the question goes to otto-chat');
  const vc = await axe(page); ok(!vc || vc.length === 0, `axe Ask Otto: ${JSON.stringify(vc)}`);
  await shot('3b-chat');
  await page.keyboard.press('Escape');
  ok(await page.isHidden('#chatPanel'), 'Escape closes Ask Otto');

  // AR: a full-screen camera view that lists what is near (no camera or location in the test browser)
  await page.click('#sideRail button[aria-label^="Augmented"]');
  await page.waitForSelector('.ar-view');
  ok(await page.isVisible('.ar-view .ar-status'), 'AR opens full screen with a status line');
  await page.keyboard.press('Escape');
  ok(!(await page.$('.ar-view')), 'Escape closes AR');

  // the account button: a small settings card, not straight to Admin
  await page.click('.gh-right .account');
  await page.waitForSelector('.account-card');
  ok((await page.evaluate(() => location.hash)).startsWith('#/map'), 'the account button stays on the map');
  ok((await page.$$('.account-card .ac-dot')).length >= 12, 'more accent colours');
  await page.click('.account-card .ac-dot[aria-label=Indigo]');
  ok(await page.evaluate(() => document.documentElement.dataset.accent) === 'indigo', 'picking an accent applies it');
  const vk = await axe(page); ok(!vk || vk.length === 0, `axe account card: ${JSON.stringify(vk)}`);
  await shot('3c-account');
  await page.click('.account-card a:has-text("All settings")');
  await page.waitForFunction(() => location.hash.startsWith('#/admin/settings'));
  ok(true, 'All settings goes to the full settings page');
  await page.evaluate(() => { localStorage.setItem('otto.next.accent', 'blue'); document.documentElement.dataset.accent = 'blue'; });

  // Other modules get the whole page: no button panel, no map, the header search is back
  await page.click('#ottoMenuBtn');
  await page.click('#modMenu .modtab[data-mod=money]');
  await page.waitForSelector('.page-dash .kpi');
  ok(await page.isHidden('#modMenu'), 'picking a module closes the menu');
  s = await state();
  ok(await page.evaluate(() => document.body.dataset.view) === 'page' && s.page && !s.layers, 'Money opens as its own page');
  ok(await page.isHidden('#sideRail') && await page.isHidden('#layersPanel') && await page.isHidden('#mapSearch'), 'module pages hide the button panel, the layers and the map search');
  ok(await page.isVisible('#globalSearch'), 'the header search shows in other modules');
  const box = await page.evaluate(() => { const r = document.getElementById('pagePanel').getBoundingClientRect(); return [r.left, r.right, r.bottom, innerWidth, innerHeight]; });
  ok(box[0] === 0 && Math.abs(box[1] - box[3]) < 1 && Math.abs(box[2] - box[4]) < 1, `the page fills the screen below the header: ${box}`);
  await shot('4-money-page');
  await page.click('#ottoMenuBtn');
  await page.click('#modMenu .modtab[data-mod=map]');
  await page.waitForTimeout(500);
  s = await state(); ok(await page.evaluate(() => document.body.dataset.view) === 'map' && s.side === 'none' && !s.page, 'back on the map: as he left it');
  await page.click('#sideRail [data-side=layers]');
  await page.reload(); await page.waitForTimeout(1200);
  s = await state(); ok(s.layers, 'the open panel is remembered');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
