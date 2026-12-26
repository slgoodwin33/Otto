// Vehicle › Live: before its tables exist, setup and key, live readings, missing readings, signal lost, offline, repeated
// values, fake-data preview, and the full-screen driving screen on phone, iPad (both ways round) and desktop.
//   node next/tests/vehicle_live_test.mjs   (WIDE=1 for desktop and iPad)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures } from './harness.mjs';
import './vehicle_fixtures.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) failures++; };
const server = await serve(8765);
const { browser, context, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const KEY = 'zz'.repeat(32), cors = { 'access-control-allow-origin': '*' };
await context.route('**/rest/v1/rpc/vehicle_feed_new_key', r => { calls.push({ method: 'POST', path: 'new_key', body: r.request().postDataJSON() }); return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(KEY) }); });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-live-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const has = (sel, text) => page.waitForFunction(([s, t]) => [...document.querySelectorAll(s)].some(e => e.textContent.includes(t)), [sel, text], { timeout: 14000 }).then(() => true, () => false);
const big = () => page.$$eval('.live-num dd', els => els.map(e => e.textContent));
const fits = async name => ok(await page.evaluate(() => { const box = document.querySelector('dialog.live-full') || document.getElementById('pageBody'), s = document.querySelector('.live-screen').getBoundingClientRect();
  return box.scrollWidth <= box.clientWidth + 1 && (box.tagName !== 'DIALOG' || box.scrollHeight <= box.clientHeight + 1) && [...document.querySelectorAll('.live-screen dd, .live-warn, .live-state')].every(e => { const r = e.getBoundingClientRect(); return e.scrollWidth <= e.clientWidth + 1 && r.right <= s.right && r.left >= s.left; }); }), `${name}: everything fits`);
const open = async () => { await page.evaluate(() => { location.hash = '#/vehicle/trips'; }); await page.waitForSelector('.trip, .empty-note'); await page.evaluate(() => { location.hash = '#/vehicle/live'; }); await page.waitForSelector('.live-screen'); };

try {
  console.log(`Otto live car test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/vehicle/live');
  ok(await has('.vehicle-body', 'tables have not been added yet'), 'before its tables exist the page says so');
  ok(JSON.stringify(await big()) === '["–no reading","–no reading"]', 'and shows dashes');

  fixtures.vehicle_feeds = []; fixtures.v_vehicle_live = []; fixtures.vehicle_live_minutes = [];
  await open();
  ok(await has('.live-state', 'Waiting for the car') && await has('.live-warn', 'No readings yet'), 'no reader yet: waiting');
  ok(await page.inputValue('#live-url') === 'https://qqsexwiqhaaimxuswsei.supabase.co/functions/v1/vehicle-ingest', 'setup shows the address');
  await page.click('.live-setup button:has-text("Make a key")');
  await page.waitForSelector('#live-key');
  ok(await page.inputValue('#live-key') === KEY && calls.some(c => c.path === 'new_key' && c.body.p_asset_id === 1), 'a key is made for this car and shown once');
  await fits('setup'); await scan('setup'); await page.locator('.live-setup').scrollIntoViewIfNeeded(); await shot('1-setup');

  // live: what a 2016 car is likely to send, the rest missing
  const row = { feed_id: 1, asset_id: 1, received_at: new Date().toISOString(), age_s: 1, held_s: 0, readings: { speed_kmh: 100, rpm: 2150, fuel_pct: 48.2, coolant_c: 90, battery_v: 14.21, ambient_c: 3, mil_on: false, dtc_count: 0, throttle_pct: 18 }, extra: { '06-ShortFuelTrimBank1': 1.56 } };
  fixtures.v_vehicle_live = [row];
  fixtures.vehicle_feeds = [{ id: 1, asset_id: 1, enabled: true, key_made_at: '2026-12-25T15:00:00Z', reader_version: 'ZZ' }];
  fixtures.vehicle_live_minutes = Array.from({ length: 12 }, (_, i) => ({ feed_id: 1, minute: new Date(Date.parse('2026-12-24T13:00:00Z') + i * 60000).toISOString(), distance_m: 1341.12, speed_max_kmh: 100 }));
  await open();
  ok(await has('.live-state', 'Live') && await has('.live-num', '62 mph') && await has('.live-num', '2,150 rpm'), 'speed and engine speed are live');
  ok(await has('.live-tile', '48 %') && await has('.live-tile', '194 °F') && await has('.live-tile', '14.2 V') && await has('.live-tile', '37 °F'), 'fuel, coolant, battery, outside');
  ok(await has('.live-warn.ok', 'No warnings'), 'the warning line is quiet');
  const missing = await page.$$eval('.dash-card dl.fields dt', els => els.filter(e => e.nextElementSibling.textContent.includes('no reading')).map(e => e.textContent));
  ok(['Oil temperature', 'Transmission temperature', 'Odometer', 'Tire, front left'].every(t => missing.includes(t)), 'readings the car does not send are dashes');
  ok(await has('.trip-meta', '10.0 mi · 12 min · top 62 mph'), 'the drive from the minute history is listed');
  ok(!(await page.locator('#live-key').count()) && await has('.live-setup', 'can’t be shown again'), 'the key is not shown again');
  await fits('live'); await scan('live'); await page.evaluate(() => document.getElementById('pageBody').scrollTo(0, 0)); await shot('2-live');
  await page.click('details:has-text("Other readings") summary'); await page.waitForTimeout(1500);
  ok(await page.locator('details[open]:has-text("06-ShortFuelTrimBank1")').count() === 1, 'readings OTTO has no name for can be opened, and stay open while it updates');

  const asked = () => calls.filter(c => c.path === '/rest/v1/v_vehicle_live').length;
  row.readings = { ...row.readings, speed_kmh: 50 };
  ok(await has('.live-num', '31 mph'), 'a new reading appears by itself');

  // the widest numbers it will ever show, on the page and full screen
  row.readings = { ...row.readings, speed_kmh: 206, rpm: 6500, coolant_c: 104 };
  ok(await has('.live-num', '128 mph') && await has('.live-num', '6,500 rpm'), 'three-digit speed'); await fits('widest numbers');

  // the driving screen
  await page.click('button:has-text("Driving screen")');
  await page.waitForSelector('dialog.live-full[open] .live-screen');
  for (const [name, size] of WIDE ? [['desktop', [1440, 900]], ['ipad-landscape', [1194, 834]], ['ipad-portrait', [834, 1194]], ['ipad-mini', [1133, 744]]] : [['phone', [390, 844]], ['phone-landscape', [844, 390]]]) {
    await page.setViewportSize({ width: size[0], height: size[1] }); await page.waitForTimeout(150);
    await fits(`driving screen, ${name}`); await shot(`3-full-${name}`);
  }
  await scan('driving screen');
  row.readings = { ...row.readings, speed_kmh: 104, mil_on: true, dtc_count: 2 };
  ok(await has('.live-full .live-num', '65 mph') && await has('.live-full .live-warn.bad', 'Check engine light is on, 2 codes stored'), 'it keeps updating full screen, and the check engine light shows');
  await shot('4-full-warning');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog.live-full', { state: 'detached' });
  ok(await page.locator('.vehicle-body > .live-screen').count() === 1, 'Escape puts it back on the page');
  await page.setViewportSize(WIDE ? { width: 1440, height: 900 } : { width: 390, height: 844 });

  // old readings must never look live
  row.held_s = 45;
  ok(await has('.live-state', 'Readings stopped changing') && (await big()).every(t => t.includes('no reading')), 'the reader repeating old values: speed and engine speed are dashes');
  row.held_s = 0; ok(await has('.live-num', '65 mph'), 'and come back when values change');
  await context.route('**/rest/v1/v_vehicle_live*', r => r.abort());
  ok(await has('.live-state', 'Signal lost') && (await big()).every(t => t.includes('no reading')), 'no internet on the iPad: it turns to signal lost by itself');
  ok(await has('.vehicle-body', 'Could not reach the database'), 'and says why');
  ok(await page.locator('.live-tile dd.old').count() === 4 && await has('.live-warn', 'When last heard: check engine'), 'fuel and the rest stay, marked as old');
  await scan('signal lost'); await page.evaluate(() => document.getElementById('pageBody').scrollTo(0, 0)); await shot('5-lost');
  await context.unroute('**/rest/v1/v_vehicle_live*');
  row.age_s = 7200; row.readings.mil_on = false;
  await open();
  ok(await has('.live-state', 'Offline') && await has('.live-when', 'last heard 2 h ago'), 'parked for 2 hours: offline, with when it was last heard');
  row.age_s = 1; row.readings = { ...row.readings, speed_kmh: 0, rpm: 0 };
  await open(); ok(await has('.live-state', 'Engine off') && await has('.live-num', '0 mph'), 'engine off');

  // fake data stays in the browser
  const writes = calls.filter(c => c.method !== 'GET' && c.method !== 'OPTIONS').length;
  await page.click('button:has-text("Try it with fake data")');
  ok(await has('.live-fake', 'Fake data') && await page.locator('.live-fake').isVisible() && await has('.live-state', 'Live'), 'the preview runs and is labelled fake');
  await page.waitForTimeout(1500); await scan('fake data'); await shot('6-fake');
  await page.click('button:has-text("Stop fake data")');
  ok(await has('.live-state', 'Engine off') && !(await page.locator('.live-fake').isVisible()) && calls.filter(c => c.method !== 'GET' && c.method !== 'OPTIONS').length === writes, 'stopping it brings the car back; nothing was saved');

  await page.evaluate(() => { location.hash = '#/vehicle/tires'; }); await page.waitForTimeout(1200);
  const n = asked(); await page.waitForTimeout(3500);
  ok(asked() === n, 'leaving the page stops asking the database');
  const real = errors.filter(e => !/ERR_FAILED|404|Failed to load resource/.test(e));
  ok(real.length === 0, `no console errors${real.length ? ': ' + real.join(' | ') : ''}`);
} catch (e) { ok(false, `stopped: ${e.message}`); await shot('stopped'); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
