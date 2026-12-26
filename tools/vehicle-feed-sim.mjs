#!/usr/bin/env node
// Pretend to be the car reader: posts a made-up 10-minute drive to a vehicle-ingest address. The posts are marked simulated,
// so they are only accepted with the simulated reader's key (select vehicle_feed_new_key(null)), never a real car's.
//   VEHICLE_FEED_URL=… VEHICLE_FEED_KEY=… node tools/vehicle-feed-sim.mjs [seconds between posts, 2] [seconds in total, 600]
// The key is read from the environment so it stays out of the command line and the screen.
import { drive, asPost, DRIVE_S } from '../next/js/vehicle-sim.js';
const { VEHICLE_FEED_URL: url, VEHICLE_FEED_KEY: key } = process.env;
if (!url || !key) { console.error('Set VEHICLE_FEED_URL and VEHICLE_FEED_KEY.'); process.exit(2); }
const every = Math.max(1, Number(process.argv[2]) || 2), total = Number(process.argv[3]) || DRIVE_S;
let first = true, sent = 0;
for (let t = 0; t <= total; t += every) {
  const started = Date.now();
  const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(asPost(drive(t), { first })) }).catch(e => ({ ok: false, status: e.message }));
  if (r.ok) { first = false; sent++; } else { console.error(`post at ${t} s: ${r.status}`); if (r.status === 401 || r.status === 409) process.exit(1); }
  await new Promise(go => setTimeout(go, Math.max(0, every * 1000 - (Date.now() - started))));
}
console.log(`${sent} posts stored`);
