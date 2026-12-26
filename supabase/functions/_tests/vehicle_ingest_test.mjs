// The car-reader feed end to end, on made-up data: simulated posts → the real Edge Function code (over HTTP) → the real
// migration on a throwaway local Postgres. Nothing outside this machine is touched.
//   node supabase/functions/_tests/vehicle_ingest_test.mjs      (Node 22.18+, PostgreSQL 15+ installed; PG_BIN to point at it)
import { execFileSync, spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drive, asPost, DRIVE_S } from '../../../next/js/vehicle-sim.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BIN = process.env.PG_BIN || ['18', '17', '16', '15'].map(v => `/usr/lib/postgresql/${v}/bin`).find(fs.existsSync);
if (!BIN) { console.error('PostgreSQL is not installed here.'); process.exit(2); }
let failures = 0;
const ok = (c, m) => { console.log(`${c ? '  ✓' : '  ✗'} ${m}`); if (!c) failures++; };

// ── a throwaway database (Postgres won't run as root, so then it runs as the postgres user)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zz-feed-')), asRoot = process.getuid() === 0;
const who = asRoot ? { uid: Number(execFileSync('id', ['-u', 'postgres'])), gid: Number(execFileSync('id', ['-g', 'postgres'])) } : {};
if (asRoot) fs.chownSync(dir, who.uid, who.gid);
execFileSync(`${BIN}/initdb`, ['-D', `${dir}/d`, '-U', 'postgres', '-A', 'trust', '--no-sync'], { ...who, cwd: dir, stdio: 'ignore' });
const pg = spawn(`${BIN}/postgres`, ['-D', `${dir}/d`, '-k', dir, '-c', 'listen_addresses=', '-c', 'fsync=off'], { ...who, cwd: dir, stdio: 'ignore' });
const psql = (sql, role = null) => execFileSync(`${BIN}/psql`, ['-h', dir, '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1', '-f', '-'],
  { input: role ? `set role ${role}; ${sql}` : sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const tries = (sql, role) => { try { return { out: psql(sql, role) }; } catch (e) { return { err: String(e.stderr) }; } };
const q = v => v == null ? 'null' : `'${String(typeof v === 'object' ? JSON.stringify(v) : v).replaceAll("'", "''")}'`;
const row = sql => JSON.parse(psql(`select row_to_json(x) from (${sql}) x`) || 'null');

let clock = Date.parse('2026-12-26T13:00:00Z');   // the test's own clock, so 10 minutes of driving take seconds
const realFetch = globalThis.fetch, logged = [];
const servers = [];
try {
  for (let i = 0; ; i++) { try { psql('select 1'); break; } catch (e) { if (i > 80) throw e; await new Promise(r => setTimeout(r, 100)); } }
  // just enough of Personal Database for the migration: the tables it points at and an owner policy to copy
  psql(`create role anon; create role authenticated; create role service_role bypassrls;
    create table assets (id bigint generated always as identity primary key, item text);
    create table data_registry (table_name text primary key, area_key text, holds text, status text, notes text);
    create table zones (id int); alter table zones enable row level security;
    create policy z on zones for all using (current_setting('app.me', true) = 'owner');
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;   -- as Supabase does
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    insert into assets (item) values ('ZZ Jeep'), ('ZZ Jetta');`);
  const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261226000000_vehicle_live_feed.sql'), 'utf8');
  psql(sql); psql(sql);
  ok(true, 'the migration applies, and applying it twice changes nothing');
  ok(!/\bdrop\b|\bdelete\s+from\b|\btruncate\b|alter table (?!public\.vehicle_(feeds|live|live_minutes) enable row)/i.test(sql.replace(/--.*$/gm, '')), 'the migration only adds');

  // ── keys and who can see what
  const owner = `set app.me = 'owner';`;
  const jeep = psql(`${owner} select vehicle_feed_new_key(1);`, 'authenticated'), sim = psql(`${owner} select vehicle_feed_new_key(null);`, 'authenticated');
  ok(/^[0-9a-f]{64}$/.test(jeep) && jeep !== sim, 'the owner can make a key for the car and one for the simulated reader');
  ok(!psql('select * from vehicle_feeds').includes(jeep), 'the key itself is not stored, only its hash');
  ok(!!tries(`select vehicle_feed_new_key(2);`, 'authenticated').err, 'someone else signed in cannot make a key');
  ok(psql('select count(*) from vehicle_feeds', 'authenticated') === '0', 'someone else signed in sees no readers');
  for (const role of ['anon', 'authenticated']) ok(/permission denied/.test(tries(`${owner} select vehicle_feed_ingest('x', '{}');`, role).err || ''), `${role} cannot store readings directly`);
  ok(['vehicle_feeds', 'vehicle_live', 'vehicle_live_minutes', 'v_vehicle_live'].every(t => /permission denied/.test(tries(`select * from ${t}`, 'anon').err || '')), 'signed out sees nothing');
  ok(/check constraint/.test(tries('insert into vehicle_feeds (asset_id, simulated) values (2, true)').err || ''), 'a simulated reader cannot belong to a car');

  // ── the real function, with Supabase's REST answers coming from this database
  let handler, down = false;
  globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'zz-service' })[k] }, serve: h => { handler = h; } };
  for (const k of ['log', 'error', 'warn']) { const was = console[k]; console[k] = (...a) => { logged.push(a.join(' ')); if (!String(a[0]).startsWith('vehicle-ingest')) was(...a); }; }
  globalThis.fetch = async (url, o = {}) => {
    const u = new URL(url);
    if (u.host !== 'db.test') return realFetch(url, o);
    if (down) return new Response('down', { status: 503 });
    if (u.pathname === '/rest/v1/vehicle_feeds') return new Response(psql(`select coalesce(json_agg(x), '[]') from (select field_map, reader_fields from vehicle_feeds where key_hash = ${q(u.searchParams.get('key_hash').slice(3))}) x`, 'service_role'));
    const b = JSON.parse(o.body);
    return new Response(JSON.stringify(psql(`select vehicle_feed_ingest(${q(b.p_key_hash)}, ${q(b.p_readings)}, ${q(b.p_extra)}, ${q(b.p_fields)}, ${q(b.p_version)}, ${b.p_simulated}, ${q(new Date(clock).toISOString())})`, 'service_role')));
  };
  await import(path.join(root, 'supabase/functions/vehicle-ingest/index.ts'));
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await handler(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }));
    res.writeHead(r.status); res.end(await r.text());
  });
  servers.push(server);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/functions/v1/vehicle-ingest`;
  const post = async (body, key = sim) => (await realFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) })).status;
  const live = () => row('select *, extract(epoch from received_at - changed_at)::int held from vehicle_live where feed_id = (select id from vehicle_feeds where simulated)');

  // ── refusals
  ok((await realFetch(url)).status === 405, 'only POST is taken');
  ok(await post(asPost(drive(0)), null) === 401 && await post(asPost(drive(0)), 'f'.repeat(64)) === 401, 'no key or a wrong key is refused');
  ok(await post('{not json') === 400 && await post({}) === 400 && await post('null') === 400, 'a body that is not a reader post is refused');
  ok(await post('x'.repeat(70000)) === 413, 'an oversized body is refused');
  ok(await post(asPost(drive(60)), jeep) === 409, 'simulated data is refused for the real car');
  ok(await post({ autopid_data: { SPEED: 50 } }, sim) === 409, 'real data is refused for the simulated reader');
  ok(psql('select count(*) from vehicle_live') === '0' && psql('select count(*) from vehicle_live_minutes') === '0', 'none of those stored anything');

  // ── a 10-minute drive, a post every 2 s
  let bad = 0, metres = 0;
  for (let t = 0; t <= DRIVE_S; t += 2) {
    if (await post(asPost(drive(t), { first: t === 0, at: clock })) !== 200) bad++;
    if (t) metres += (drive(t).speed_kmh + drive(t - 2).speed_kmh) / 2 / 3.6 * 2;
    clock += 2000;
  }
  ok(bad === 0, 'all 301 posts of the drive are stored');
  const now = live(), end = drive(DRIVE_S);
  ok(now.readings.rpm === end.rpm && now.readings.fuel_pct === end.fuel_pct && now.readings.battery_v === end.battery_v && now.readings.mil_on === false && now.readings.dtc_count === 0, 'the latest readings are the last post, under OTTO’s names');
  ok(now.extra['06-ShortFuelTrimBank1'] === 1.56 && !('timestamp' in now.extra), 'a reading OTTO has no name for is kept under the reader’s own');
  const hist = row('select count(*)::int n, sum(samples)::int s, sum(distance_m) m, max(speed_max_kmh) top from vehicle_live_minutes');
  ok(hist.n === 11 && hist.s === 301, `301 posts became ${hist.n} history rows`);
  ok(Math.abs(hist.m - metres) < 1, `the distance adds up (${Math.round(hist.m)} m of ${Math.round(metres)})`);
  ok(hist.top === Math.max(...Array.from({ length: 301 }, (_, i) => drive(i * 2).speed_kmh)), 'top speed is right');
  const feed = row('select * from vehicle_feeds where simulated');
  ok(feed.reader_version === 'ZZ-SIM' && feed.reader_fields['0C-EngineRPM'] === 'rpm', 'field names, units and version from the first post are kept');
  const all = psql('select * from vehicle_feeds; select * from vehicle_live; select * from vehicle_live_minutes;') + logged.filter(l => l.startsWith('vehicle-ingest')).join();
  ok(!/ZZ-WIFI|ZZ-MQTT|192\.0\.2\.10|zz-sim\b/.test(all), 'network names, passwords and addresses from the first post are nowhere in the database or the log');

  // ── the engine stops but the reader repeats its last values
  const frozen = drive(300);
  for (let i = 0; i < 60; i++) { await post(asPost(frozen, { at: clock })); clock += 2000; }
  ok(live().held === 118, 'repeated values are noticed: received now, unchanged for 118 s');
  const rep = row(`select count(*)::int n, sum(distance_m) m from vehicle_live_minutes`);
  ok(rep.m - hist.m < 31 * frozen.speed_kmh / 3.6 + 30, `they stop adding distance after 30 s (${Math.round(rep.m - hist.m)} m)`);
  const parked = { ...drive(0), speed_kmh: 0, rpm: 0 };
  clock += 3600e3; const before = row('select count(*)::int n, sum(distance_m) m from vehicle_live_minutes');
  for (let i = 0; i < 20; i++) { await post(asPost({ ...parked, battery_v: 12.4 + (i % 2) / 100 }, { at: clock })); clock += 2000; }
  ok(row('select count(*)::int n from vehicle_live_minutes').n === before.n, 'parked with the engine off adds no history');
  clock += 7200e3; await post(asPost(drive(300), { at: clock }));
  ok(Math.abs(row('select sum(distance_m) m from vehicle_live_minutes').m - before.m) < 0.01, 'distance is not guessed across a gap');
  const newest = live().received_at; clock -= 60000; await post(asPost(drive(100))); clock += 62000;
  ok(live().received_at === newest, 'a post that arrives late does not replace a newer one');

  // ── odd readings
  const odd = async (data, extra = {}) => { clock += 2000; await post({ autopid_data: data, simulated: true, ...extra }); return live(); };
  let o = await odd({ '05-EngineCoolantTemp': -40, '0D-VehicleSpeed': 255, '0C-EngineRPM': 16383.75, '46-AmbientAirTemp': 215, '2F-FuelTankLevel': 0 });
  ok(JSON.stringify(o.readings) === '{"fuel_pct":0}', 'values that mean "no sensor" are left out, an empty tank is not');
  o = await odd({}); ok(JSON.stringify(o.readings) === '{}', 'a post with no readings clears the old ones');
  o = await odd({ '01-MonitorStatus': (128 + 2) * 0x1000000 + 0x076500 }); ok(o.readings.mil_on === true && o.readings.dtc_count === 2, 'check engine light on, 2 codes');
  o = await odd({ speed: 60, 'engine-rpm': 2000, TYRE_P_FL: 34, TRAN_F_TEMP: 80 }); ok(o.readings.speed_kmh === 60 && o.readings.rpm === 2000 && o.readings.tire_fl_psi === 34 && o.readings.trans_c === 80, 'other spellings and vehicle-profile names are understood');
  o = await odd({ ODOMETER: 100000, SPEED: 30 }, { config: { ODOMETER: { unit: 'mi' }, SPEED: { unit: 'mph' } } }); ok(o.readings.odometer_km === 160934.4 && o.readings.speed_kmh === 48.28, 'the units the reader announces are converted');
  psql(`update vehicle_feeds set field_map = '{"ZZ_TANK": "fuel_pct", "ZZ_TEMP": {"field": "oil_c", "unit": "F"}, "SPEED": null}' where simulated`);
  const real = Date.now; Date.now = () => real() + 61000;   // the function looks at the mapping again after a minute
  o = await odd({ ZZ_TANK: 41, ZZ_TEMP: 212, SPEED: 30 }); Date.now = real;
  ok(o.readings.fuel_pct === 41 && o.readings.oil_c === 100 && !('speed_kmh' in o.readings), 'field_map renames, converts and ignores without a deploy');

  // ── the real car's reader, and keys
  ok(await post({ autopid_data: { '0D-VehicleSpeed': 40 } }, jeep) === 200, 'a real post is stored for the car');
  ok(psql('select count(*) from vehicle_live l join vehicle_feeds f on f.id = l.feed_id where f.asset_id = 1') === '1', 'only that one post is under the car: no simulated data is');
  const age = row(`select age_s, held_s, asset_id from v_vehicle_live where asset_id = 1`); ok(age.asset_id === 1 && typeof age.age_s === 'number' && age.held_s === 0, 'the app’s view gives the age from the database’s clock');
  const jeep2 = psql(`${owner} select vehicle_feed_new_key(1);`, 'authenticated');
  ok(await post({ autopid_data: { SPEED: 41 } }, jeep) === 401 && await post({ autopid_data: { SPEED: 41 } }, jeep2) === 200, 'a new key works at once and stops the old one');
  psql('update vehicle_feeds set enabled = false where asset_id = 1');
  ok(await post({ autopid_data: { SPEED: 42 } }, jeep2) === 403, 'a reader that is turned off is refused');
  down = true; ok(await post(asPost(drive(1))) === 500, 'if the database is down the reader is told it failed'); down = false;
  const log = logged.filter(l => l.startsWith('vehicle-ingest')).join('\n');
  ok(log.length > 0 && ![jeep, jeep2, sim, 'autopid', 'zz-service'].some(s => log.includes(s)), 'no key and no post content is logged');
} catch (e) { ok(false, `stopped: ${e.stderr || e.stack}`); }
servers.forEach(s => s.close());
await new Promise(r => { pg.on('exit', r); pg.kill('SIGINT'); });
fs.rmSync(dir, { recursive: true, force: true });
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
