// Vehicle module: overview with the 3D car, trips from phone location, fuel, tires, service, a second car, the proposed tables
// missing and present. The map part is in vehicle_map_test.mjs. Usage: node next/tests/vehicle_test.mjs (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures } from './harness.mjs';
import { carGLB, car } from './vehicle_fixtures.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) failures++; };

const server = await serve(8765);
const { browser, context, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
await context.route(/\/storage\/v1\/object\/models\//, r => r.fulfill({ status: 200, contentType: 'model/gltf-binary', headers: { 'access-control-allow-origin': '*' }, body: carGLB() }));
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-vehicle-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const go = async hash => { await page.evaluate(x => { location.hash = x; }, hash); };
const has = (sel, text) => page.waitForFunction(([s, t]) => [...document.querySelectorAll(s)].some(e => e.textContent.includes(t)), [sel, text], { timeout: 8000 }).then(() => true, () => false);
const noSideScroll = async name => ok(await page.evaluate(() => { const b = document.getElementById('pageBody'); return b.scrollWidth <= b.clientWidth + 1; }), `${name}: nothing runs off the side`);
const posts = t => calls.filter(c => c.method === 'POST' && c.path === `/rest/v1/${t}`).map(c => c.body);

try {
  console.log(`Otto vehicle test (${tag})`);
  // ── before the proposed tables exist
  await page.goto('http://localhost:8765/index.html#/vehicle/overview');
  ok(await has('.page-title', 'ZZ Jetta'), 'overview opens on the car');
  await page.waitForSelector('.car-hero[data-loaded=true]', { timeout: 20000 });
  ok(true, 'the 3D model loads in the page');
  ok(await has('.kpi', '135,560 mi'), 'odometer is the latest reading, not the old one on the car');
  ok(await has('.kpi', '31.4 mpg'), 'fuel economy between full tanks');
  ok(await has('.dash-card', 'has not been added yet'), 'tire card says its table is not there yet');
  ok(await has('.dash-card', 'Miles driven, last 7 days'), 'miles chart');
  await noSideScroll('overview');
  await scan('overview'); await shot('1-overview');
  await go('#/vehicle/trips');
  ok(await has('.trip-route', 'ZZ Home to ZZ Work'), 'drives are found and named');
  ok(await page.locator('.trip').count() === 2, 'two drives');
  ok(await has('.page-vehicle', 'Saving a drive') && await page.locator('.trip button').count() === 0, 'no Save button without the table');
  await go('#/vehicle/tires');
  ok(await has('.empty-note', 'has not been added yet'), 'tires page says so too');

  // ── with the tables
  fixtures.vehicle_trips = []; fixtures.vehicle_tire_readings = [];
  Object.assign(fixtures.asset_vehicles[0], { tire_psi_front: null, tire_psi_rear: null });
  await go('#/vehicle/trips');
  await page.waitForSelector('.trip button');
  await scan('trips'); await shot('2-trips');
  await page.locator('.trip button').first().click();
  ok(await has('.trip .badge', 'Saved to ZZ Jetta'), 'a drive saves to the car');
  const t = posts('vehicle_trips')[0];
  ok(t.asset_id === 1 && t.distance_m > 6000 && t.distance_m < 7500 && t.start_location_id === 1 && t.end_location_id === 2, `the saved drive is right (${t.distance_m} m)`);

  await go('#/vehicle/tires');
  await page.click('button:has-text("Set recommended pressure")');
  await page.fill('[name=tire_psi_front]', '35'); await page.fill('[name=tire_psi_rear]', '33');
  await page.click('.vehicle-form button[type=submit]');
  ok(await has('button', 'Change recommended pressure'), 'sticker pressure saved');
  await page.click('button:has-text("Log pressure")');
  await page.click('.vehicle-form button[type=submit]');
  ok(await has('.form-msg', 'at least one tire'), 'an empty reading is refused');
  for (const [k, x] of [['fl', '35'], ['fr', '30.5'], ['rl', '24'], ['rr', '33']]) await page.fill(`[name=${k}_psi]`, x);
  await scan('tire-form');
  await page.click('.vehicle-form button[type=submit]');
  ok(await has('.tire.fr', 'Low') && await has('.tire.rl', 'Very low') && await has('.tire.fl', 'Good'), 'each wheel is judged against its own pressure');
  await noSideScroll('tires');
  await scan('tires'); await shot('3-tires');

  await go('#/vehicle/fuel');
  ok(await has('.dash-card', 'Gas charges not logged · 1'), 'only the gas charge with no fill-up is offered');
  await scan('fuel'); await shot('4-fuel');
  await page.click('button[aria-label^="Log ZZ Shell"]');
  ok(await page.inputValue('[name=total_cents]') === '30.25' && await page.inputValue('[name=station]') === 'ZZ Shell', 'the charge fills in the form');
  await page.fill('[name=gallons]', '9.5'); await page.fill('[name=odometer_miles]', '135860');
  await shot('4b-fuel-form');
  await page.click('.vehicle-form button[type=submit]');
  await page.waitForSelector('.vehicle-form', { state: 'detached' });
  const f = posts('fuel_logs')[0];
  ok(f.asset_id === 1 && f.total_cents === 3025 && f.transaction_id === 14 && f.full_tank === true && f.gallons === 9.5, 'fill-up saved in cents and linked to the charge');
  await page.waitForFunction(() => !document.querySelector('.page-vehicle').textContent.includes('Gas charges not logged'));
  ok(await page.locator('.page-table tbody tr').count() === 4, 'the list and the charges refresh');
  await page.locator('.page-table tbody tr').first().click();
  ok(await has('.record-title', 'ZZ'), 'a fill-up opens its record');
  await go('#/vehicle/fuel');

  await go('#/vehicle/service');
  ok(await has('.trip', 'Overdue') || await has('.trip', 'Good'), 'service status');
  await page.click('button:has-text("Log service")');
  await page.selectOption('[name=kind]', 'brakes'); await page.fill('[name=cost_cents]', '219.99');
  await page.click('.vehicle-form button[type=submit]');
  ok(await has('.page-table td', 'brakes') && posts('vehicle_services')[0].cost_cents === 21999, 'a service saves');
  await scan('service'); await shot('5-service');
  await go('#/vehicle/service/vehicle_service:1');
  ok(await has('.record-kind', 'Vehicle service'), 'service records open here now');

  // ── a second car (the Jeep): the vehicles trigger is what makes the asset, so the test adds that row itself
  await go('#/vehicle/overview');
  await page.click('button:has-text("Add vehicle")');
  await page.fill('[name=year]', '2016'); await page.fill('[name=make]', 'ZZ Jeep'); await page.fill('[name=model]', 'Cherokee');
  await scan('add-vehicle');
  const wait = page.waitForRequest(r => r.method() === 'POST' && r.url().includes('/rest/v1/vehicles'));
  const jeep = car({ id: 5, code: 'AS-00005', item: '2016 ZZ Jeep Cherokee', lat: null, lng: null, place: null });
  Object.defineProperty(jeep, 'legacy_vehicle_id', { enumerable: true, get: () => fixtures.vehicles[0]?.id ?? null });
  fixtures.v_assets_vehicles.push(jeep);
  await page.click('.vehicle-form button[type=submit]'); await wait;
  ok(await has('.page-title', '2016 ZZ Jeep Cherokee'), 'the new car opens');
  ok(posts('vehicles')[0].year === 2016 && posts('vehicles')[0].name === 'ZZ Jeep Cherokee', 'the new car is saved');
  ok(await has('.car-hero', 'Add 3D model'), 'a car with no model offers to add one');
  ok(await page.locator('.vehicle-pick [aria-pressed=true]').textContent() === '2016 ZZ Jeep Cherokee', 'the picker shows the current car');
  await scan('second-car'); await shot('6-second-car');
  await go('#/vehicle/fuel');
  ok(await has('.page-table .empty', 'No fill-ups yet') || await has('.empty', 'yet'), 'its fuel log is its own');
  ok(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) { ok(false, `stopped: ${e.message}`); await shot('stopped'); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
