// Body calculations (js/body-data.js), no browser. Usage: node next/tests/body_data_test.mjs
import fs from 'node:fs';
import { MUSCLES, muscleWork, needsWork, bestWindow, unlogged, ramp } from '../js/body-data.js';
let failures = 0;
const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) failures++; };
const near = (a, b) => Math.abs(a - b) < 1e-9;
const today = '2026-12-22';
const pull = { name: 'ZZ Pulldown', primary_muscle: 'back', secondary_muscles: ['biceps'] }, plank = { name: 'ZZ Plank', primary_muscle: 'core', secondary_muscles: ['shoulders'] };
const set = (performed_on, exercise, extra = {}) => ({ performed_on, exercise, is_warmup: false, workout_id: 1, ...extra });
const get = (list, k) => list.find(m => m.key === k);

let w = muscleWork([...Array(4)].map(() => set('2026-12-20', pull)), today, 7);
ok(w.length === 13, '13 muscles');
ok(near(get(w, 'back').heat, 4 / 8 * (1 - 2 / 7)), 'main work: sets / 8, faded by days since');
ok(near(get(w, 'biceps').heat, 4 * 0.25 / 8 * (1 - 2 / 7)), 'a helper counts a quarter');
ok(get(w, 'chest').heat === 0 && get(w, 'chest').since === null, 'never logged: no colour, no date');
ok(muscleWork([set('2026-12-20', pull, { is_warmup: true })], today, 7).every(m => m.since === null), 'warm-ups do not count');
ok(muscleWork([...Array(20)].map(() => set(today, pull)), today, 7).find(m => m.key === 'back').heat === 1, 'never more than full');
w = muscleWork([set('2026-11-09', plank)], today, 7);
ok(get(w, 'core').heat === 0 && get(w, 'core').since === 43 && get(w, 'core').main === 0, 'outside the window: grey, but the last date stays');
ok(get(muscleWork([set('2026-12-15', plank)], today, 7), 'core').main === 0 && get(muscleWork([set('2026-12-16', plank)], today, 7), 'core').main === 1, '7 days means today and the 6 before');
ok(bestWindow([set('2026-11-09', plank)], today) === 90 && bestWindow([set('2026-12-20', plank)], today) === 7 && bestWindow([], today) === 7, 'opens on the shortest period with something in it');
const order = needsWork(muscleWork([set('2026-12-20', plank), set('2026-12-10', pull)], today, 30)).map(m => m.key);
ok(order.at(-1) === 'core' && order.indexOf('back') > order.indexOf('chest') && order.indexOf('back') < order.indexOf('core'), 'needs work: never, then the longest ago');
const wk = [{ id: 1, activity_type: 'strength_training', started_at: '2026-12-20T15:00:00Z' }, { id: 2, activity_type: 'strength_training', started_at: '2026-12-19T15:00:00Z' }, { id: 3, activity_type: 'walking', started_at: '2026-12-19T15:00:00Z' }];
ok(unlogged(wk, [set('2026-12-20', plank)], today, 7, x => x.slice(0, 10)) === 1, 'only strength workouts without sets are counted');
ok(ramp(['#000000', '#808080', '#ffffff'], 0) === '#000000' && ramp(['#000000', '#808080', '#ffffff'], 0.5) === '#808080' && ramp(['#000000', '#808080', '#ffffff'], 1) === '#ffffff', 'colour ramp ends and middle');

// the shipped model has a mesh and a material for every muscle, and stays phone-sized
const f = fs.readFileSync(new URL('../models/body-male.glb', import.meta.url)), g = JSON.parse(f.subarray(20, 20 + f.readUInt32LE(12)));
const names = g.materials.map(m => m.name);
ok(MUSCLES.every(m => names.includes(m.key)) && names.length === 16, `the model has all 13 muscles plus other, tendon, bone`);
ok(/CC BY-SA 4.0/.test(g.asset.copyright) && f.length < 3e6, `credited, ${(f.length / 1e6).toFixed(2)} MB`);
console.log(failures ? `${failures} failed` : 'all passed'); process.exit(failures ? 1 : 0);
