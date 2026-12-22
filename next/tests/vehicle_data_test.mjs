// Vehicle calculations on made-up data (no browser): drives from location points, mpg, service and tire status.
import { detectDrives, fuelEconomy, latestOdometer, serviceStatus, tireState, metersBetween } from '../js/vehicle-data.js';
let failures = 0;
const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) failures++; };
const T0 = Date.parse('2026-12-20T13:00:00Z');
const pt = (min, lat, lon, extra = {}) => ({ recorded_at: new Date(T0 + min * 60000).toISOString(), lat, lon, accuracy_m: 10, ...extra });
const HOME = { id: 1, name: 'ZZ Home', lat: 42.55, lng: -70.88, radius_m: 100 }, WORK = { id: 2, name: 'ZZ Work', lat: 42.55, lng: -70.80, radius_m: 100 };
const stay = (from, to, lat, lon) => Array.from({ length: to - from + 1 }, (_, i) => pt(from + i, lat + (i % 2) * 0.0002, lon));
const move = (from, mins, a, b, extra) => Array.from({ length: mins * 2 - 1 }, (_, i) => { const k = (i + 1) / (mins * 2); return pt(from + (i + 1) / 2, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, extra); });
const H = [42.55, -70.88], W = [42.55, -70.80];

const day = [...stay(0, 30, ...H), ...move(30, 10, H, W), ...stay(40, 100, ...W), ...move(100, 12, W, H), ...stay(112, 150, ...H)];
const d = detectDrives(day, [HOME, WORK]);
const straight = metersBetween({ lat: H[0], lon: H[1] }, { lat: W[0], lon: W[1] });
ok(d.length === 2, `home → work → home is 2 drives (${d.length})`);
ok(d[0]?.start.place?.name === 'ZZ Home' && d[0]?.end.place?.name === 'ZZ Work', 'the ends are named from Places');
ok(Math.abs(d[0]?.meters - straight) < straight * 0.05, `distance is right (${d[0]?.meters} m of ${Math.round(straight)})`);
ok(d[0]?.minutes >= 10 && d[0]?.minutes <= 12, `time is right (${d[0]?.minutes} min)`);
ok(detectDrives([...day].reverse(), [HOME, WORK]).length === 2, 'point order does not matter');
const redLight = [...stay(0, 10, ...H), ...move(10, 5, H, [42.55, -70.84]), ...stay(15, 18, 42.55, -70.84), ...move(18, 5, [42.55, -70.84], W), ...stay(23, 40, ...W)];
ok(detectDrives(redLight).length === 1, 'a 3-minute wait does not split a drive');
ok(detectDrives([...stay(0, 10, ...H), ...move(10, 20, H, [42.55, -70.862]), ...stay(30, 45, 42.55, -70.862)]).length === 0, 'a 1.5 km walk is not a drive');
ok(detectDrives([...stay(0, 10, ...H), pt(200, 43.2, -71.5), ...stay(201, 220, 43.2, -71.5)]).length === 0, 'a long silent gap is not counted as a drive');
ok(detectDrives([...stay(0, 10, ...H), pt(10.5, 42.9, -70.88, { accuracy_m: 5000 }), ...stay(11, 30, ...H)]).length === 0, 'a wild low-accuracy fix is ignored');
ok(detectDrives([]).length === 0 && detectDrives(null).length === 0 && detectDrives([pt(0, 1, 1)]).length === 0, 'no points, no drives');

const fuel = [{ id: 1, filled_on: '2026-11-01', odometer_miles: 1000, gallons: 10, full_tank: true }, { id: 2, filled_on: '2026-11-08', odometer_miles: 1150, gallons: 5, full_tank: false },
  { id: 3, filled_on: '2026-11-15', odometer_miles: 1300, gallons: 5, full_tank: true }, { id: 4, filled_on: '2026-11-20', odometer_miles: 1500, gallons: null, full_tank: false }, { id: 5, filled_on: '2026-11-25', odometer_miles: 1600, gallons: 8, full_tank: true }];
const e = fuelEconomy(fuel);
ok(e.byId.get(3) === 30 && !e.byId.has(2) && e.average === 30, 'a part fill-up counts towards the next full tank (30 mpg)');
ok(!e.byId.has(5), 'no mpg across a fill-up with unknown gallons');
ok(fuelEconomy([fuel[0]]).average === null && fuelEconomy([]).average === null, 'one fill-up gives no mpg');
ok(latestOdometer({ odometer_miles: 900, odometer_on: '2026-10-01' }, fuel, []).miles === 1600, 'odometer is the highest reading');
ok(latestOdometer({}, [], []) === null, 'no reading, no odometer');

const today = '2026-12-22', st = (svc, odo) => Object.fromEntries(serviceStatus(svc, odo, today).map(x => [x.kind, x]));
ok(st([], null).oil.state === 'none', 'no record');
ok(st([{ kind: 'oil_change', service_on: '2026-11-01', odometer_miles: 1000 }], 1600).oil.state === 'ok', 'recent oil change is good (old oil_change kind counts)');
ok(st([{ kind: 'oil', service_on: '2026-11-01', odometer_miles: 1000 }], 11200).oil.state === 'over', 'past the miles is overdue');
ok(st([{ kind: 'oil', service_on: '2025-01-01', odometer_miles: 1000 }], 1100).oil.state === 'over', 'past the months is overdue');
ok(st([{ kind: 'oil', service_on: '2026-11-01', next_due_on: '2027-01-05' }], null).oil.state === 'soon', 'a due date on the service wins');
ok(st([{ kind: 'rotation', service_on: '2026-08-31' }], null).rotation.dueOn === '2027-02-28', 'months end on a real day');
ok(serviceStatus([{ kind: 'oil', service_on: '2025-01-01' }], null, today)[0].kind === 'oil', 'most urgent first');
ok(['none', 'unknown', 'bad', 'low', 'ok', 'high'].join() === [tireState(null, 35), tireState(33, null), tireState(26, 35), tireState(31, 35), tireState(34, 35), tireState(42, 35)].join(), 'tire states');
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
