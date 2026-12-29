// Body › Overview: the 3D body (the real models/body-male.glb), muscle colours, picking a muscle on the model and in the list,
// period, full screen, dark theme, latest numbers with their dates, empty sleep. Usage: node next/tests/body_test.mjs (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) failures++; };

// shaped like the real data on Dec 22: one hand-logged workout weeks ago, watch workouts without sets, watch readings that stop, no recent sleep
const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); };   // the app's days are New York days (config.js TIME_ZONE)
const ex = (name, primary_muscle, secondary_muscles) => ({ name, primary_muscle, secondary_muscles });
const S = (n, e, id) => [...Array(n)].map((_, i) => ({ id: id + i, workout_id: 60, performed_on: day(43), is_warmup: false, exercise: e }));
fixtures.workout_sets = [...S(8, ex('ZZ Leg raise', 'core', []), 1), ...S(4, ex('ZZ Pulldown', 'back', ['biceps']), 20), ...S(4, ex('ZZ Shoulder press', 'shoulders', ['triceps']), 30)];
fixtures.workouts = [{ id: 60, activity_type: 'strength_training', start_time: `${day(43)}T16:00:00Z`, duration_seconds: 2700 }, { id: 57, activity_type: 'strength_training', start_time: `${day(76)}T16:00:00Z`, duration_seconds: 3568 }];
fixtures.daily_activity = [...Array(80)].flatMap((_, n) => (n % 3 === 1 ? [] : [{ id: 900 + n, activity_date: day(n), steps: 1200 + n * 37, active_energy_kcal: n < 15 ? null : 300, resting_hr_bpm: n === 15 || n > 34 ? 60 + (n % 7) : null, hrv_ms: n === 15 || n > 34 ? 40 + (n % 9) : null }]));
fixtures.sleep_nights = [{ id: 1, sleep_date: day(41), asleep_min: 393 }];
fixtures.body_measurements = [{ id: 1, measured_at: `${day(42)}T13:00:00Z`, weight_lb: 154 }];

const port = Number(process.env.PORT || 8765);
const server = await serve(port);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-body-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const has = (sel, text) => page.waitForFunction(([s, t]) => [...document.querySelectorAll(s)].some(e => e.textContent.includes(t)), [sel, text], { timeout: 8000 }).then(() => true, () => false);
const colour = (name, sel = '.body-hero model-viewer') => page.evaluate(([n, s]) => document.querySelector(s).model.materials.find(m => m.name === n).pbrMetallicRoughness.baseColorFactor.slice(0, 3).map(x => +x.toFixed(3)).join(), [name, sel]);
const settle = () => page.waitForTimeout(900);

try {
  console.log(`Otto body test (${tag})`);
  await page.goto(`http://localhost:${port}/index.html#/body`);
  await page.waitForSelector('.body-hero[data-loaded=true]', { timeout: 30000 });
  ok(true, 'the 3D body loads');
  ok(await has('.vital.heart', 'bpm') && await has('.vital.waist', '154 lb') && await has('.vital.feet', '1,200') && await has('.vital.feet', 'Today'), 'latest numbers sit beside the body');
  ok(await has('.vital.head', 'No data'), 'old sleep is not passed off as current');
  ok(await page.getAttribute('.size-opt[aria-pressed=true]', 'aria-pressed') && (await page.textContent('.muscle-card .size-opt[aria-pressed=true]')) === '90 days', 'opens on the shortest period with a workout in it');
  ok(await has('.muscle-card', '1 strength workout from the watch has no sets logged'), 'says when a watch workout has no sets');
  const [core, back, chest, other] = [await colour('core'), await colour('back'), await colour('chest'), await colour('other')];
  ok(core !== back && back !== chest && chest === other, 'worked muscles are coloured, the rest stay neutral');
  ok((await page.locator('.muscle-row').count()) === 13 && /Never logged/.test(await page.textContent('.muscle-row')), '13 muscles, never logged first');
  ok(await page.evaluate(() => { const b = document.getElementById('pageBody'); return b.scrollWidth <= b.clientWidth + 1; }), 'nothing runs off the side');
  await settle(); await scan('overview'); await shot('1-front');

  // tap the belly on the model
  const box = await page.locator('.body-hero').boundingBox();
  const tap = [box.x + box.width / 2 + box.height * 0.03, box.y + box.height * 0.42];
  await (WIDE ? page.mouse.click(...tap) : page.touchscreen.tap(...tap));
  ok(await has('.muscle-detail', 'Core') && await has('.muscle-detail', '43 days ago') && await has('.muscle-ex', 'ZZ Leg raise'), 'tapping the model shows the muscle, when and which exercises');
  ok(await colour('core') !== core && await page.getAttribute('[data-muscle=core]', 'aria-pressed') === 'true', 'the picked muscle is highlighted on the model and in the list');
  ok(await page.evaluate(() => { const r = document.querySelector('.muscle-detail p').getBoundingClientRect(); return r.bottom <= innerHeight; }), 'and its details are on screen without scrolling');
  await scan('picked'); await shot('2-core');

  // the list turns the body to the muscle
  await page.click('[data-muscle=hamstrings]');
  ok(await has('.muscle-detail', 'Never logged'), 'a muscle never logged says so');
  await page.waitForFunction(() => Math.abs(Math.abs(document.querySelector('.body-hero model-viewer').getCameraOrbit().theta) - Math.PI) < 0.05, null, { timeout: 15000 });
  ok(true, 'and the body turns to show its back');
  await page.locator('.body-hero').scrollIntoViewIfNeeded(); await settle(); await shot('3-back');
  await page.click('[data-muscle=hamstrings]');

  await page.click('.muscle-card .size-opt:has-text("7 days")');
  ok(await has('.muscle-card', 'No sets logged in the last 7 days') && await colour('core') === other, '7 days: nothing logged, nothing coloured');
  await page.click('.muscle-card .size-opt:has-text("90 days")');

  // full screen keeps the colours
  await page.click('.body-hero .hero-open');
  await page.waitForSelector('dialog.viewer3d[data-loaded=true]', { timeout: 30000 });
  ok(await colour('core', 'dialog model-viewer') === core, 'full screen has the same colours');
  await settle(); await scan('full screen'); await shot('4-full');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog.viewer3d', { state: 'detached' });

  // dark theme recolours the model without a reload
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForFunction(c => document.querySelector('.body-hero model-viewer').model.materials.find(m => m.name === 'core').pbrMetallicRoughness.baseColorFactor.slice(0, 3).map(x => +x.toFixed(3)).join() !== c, core);
  ok(true, 'the colours follow the theme');
  await page.evaluate(() => document.getElementById('pageBody').scrollTo(0, 0)); await page.click('.body-turn button:has-text("Front")'); await settle(); await settle();
  await scan('dark'); await shot('5-dark');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });

  // trends
  ok(await has('.kpi', '5 of 7 days have data') || await has('.kpi', '4 of 7 days have data'), 'the steps average says how many days it has');
  ok(await has('.kpi', new Date(`${day(15)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })), 'HRV shows the date of its latest reading');
  ok(await has('.dash-card', 'No sleep recorded') && await has('.dash-card', 'Last night recorded'), 'empty sleep explains itself');
  await page.locator('.dash-grid').scrollIntoViewIfNeeded(); await page.evaluate(() => document.querySelector('.page-dash .kpis').scrollIntoView()); await shot('6-trends');
  await page.goto(`http://localhost:${port}/index.html#/body/sleep`);
  ok(await has('.above', 'No sleep recorded'), 'the Sleep page says the same');
  ok(calls.every(c => c.method === 'GET' || !/workout|daily|sleep|body_/.test(c.path)), 'Body only reads');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, `stopped: ${e.message.split('\n')[0]}`); await shot('error').catch(() => {}); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed'); process.exit(failures ? 1 : 0);
