// .114 Map tab is a flat 2D GIS map (TD-00162): no pitch/terrain/extrusion, stops as circles, basemap switch keeps every layer.
//   node tests/map2d_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { stdio:'ignore' });
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
const pad = n => String(n).padStart(2, '0'), D = new Date(), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = D.toLocaleDateString('en-CA', { timeZone:'America/New_York' }), at = (h, m) => new Date(`${today}T${pad(h)}:${pad(m)}:00-05:00`).toISOString();
const HOME = [42.5631, -70.8712], WORK = [42.5490, -70.8803];
fx.location_points = Array.from({ length:60 }, (_, i)=>{ const u = Math.min(1, i/40); return { recorded_at:new Date(new Date(`${today}T07:00:00-05:00`).getTime() + i*3*60000).toISOString(), lat:HOME[0] + (WORK[0]-HOME[0])*u, lon:HOME[1] + (WORK[1]-HOME[1])*u + (i%3)*0.0003, accuracy_m:8, speed_kmh: i < 40 ? 40 : 0, battery_pct:70 }; });
fx.v_visits = [{ id:1, code:'VS-00001', location_id:null, place:"Mom's house", arrived_at:at(0, 0), left_at:at(7, 0), minutes:420, is_open:false, lat:HOME[0], lon:HOME[1], status:'confirmed', source:'owntracks' },
  { id:2, code:'VS-00002', location_id:null, place:'Work', arrived_at:at(9, 0), left_at:at(11, 30), minutes:150, is_open:false, lat:WORK[0], lon:WORK[1], status:'confirmed', source:'owntracks' }];
fx.transactions = [{ id:7, transaction_date:today, authorized_date:today, description:"DUNKIN'", merchant:"Dunkin'", amount_cents:-645, pending:false, source:'plaid', category_id:1, exclude_from_budget:false, plaid_category_primary:null, location_lat:WORK[0], location_lon:WORK[1], location_city:'Beverly', account:{ name:'Discover It' }, tags:[] }];
const T = await launch({ dsf: Number(process.env.DSF || 1), fixtures: fx });
const { page } = T, out = (...a) => console.log(...a);
await page.evaluate(()=>navigateTo('#/map')); await page.waitForFunction(()=>WORLD.ready && WORLD.data, null, { timeout:30000 }); await page.waitForTimeout(1500);
const state = () => page.evaluate(()=>{ const m = WORLD.map, st = m.getStyle(); return { pitch:m.getPitch(), bearing:m.getBearing(), maxPitch:m.getMaxPitch(), terrain: !!m.getTerrain(), extrusions: st.layers.filter(l=>l.type === 'fill-extrusion').map(l=>l.id), stopsType: m.getLayer('w-pillar') && m.getLayer('w-pillar').type, ours: st.layers.filter(l=>/^w-/.test(l.id)).length, rendered: m.queryRenderedFeatures({ layers:['w-pillar','w-route','w-buy'] }).length }; });
out('dark:', JSON.stringify(await state())); out('data:', await page.evaluate(()=>JSON.stringify({ day:WORLD.day, pts:WORLD.data.pts.length, stops:WORLD.data.stops.map(s=>s.name), buys:WORLD.data.buys.length, allVisits:(WORLD.all||{visits:[]}).visits.length }))); await T.shot('map2d_dark');
await page.click('[data-wlayers]'); await page.waitForTimeout(300); out('layers panel:', await page.$eval('#wLayers', e=>e.innerText.replace(/\s+/g, ' ').slice(0, 220))); await T.shot('map2d_layers');
out('axe layers:', JSON.stringify(await T.axe('#wLayers'))); await page.click('.w-lp-x'); await page.waitForTimeout(200);
await page.click('[data-wbasemenu]'); await page.waitForTimeout(200); await page.click('[data-wbase="light"]'); await page.waitForTimeout(2000); out('light:', JSON.stringify(await state()), '| saved', await page.evaluate(()=>JSON.parse(localStorage.getItem('otto.world.layers')).basemap));
await page.click('[data-wbasemenu]'); await page.waitForTimeout(200); await page.click('[data-wbase="imagery"]'); await page.waitForTimeout(2000); out('imagery:', JSON.stringify(await state()), '| source', await page.evaluate(()=>!!WORLD.map.getSource('img')));
await page.click('[data-wbasemenu]'); await page.waitForTimeout(200); await page.click('[data-wbase="dark"]'); await page.waitForTimeout(2000);
// a stop still opens its card
const pt = await page.evaluate(()=>{ const s = WORLD.data.stops.find(x=>x.name === 'Work'); const q = WORLD.map.project([s.lon, s.lat]); return [q.x, q.y]; });
await page.evaluate(()=>document.getElementById('wLayers').hidden = true); await page.mouse.click(pt[0], pt[1]); await page.waitForTimeout(600);
out('card:', await page.$eval('#wCard', e=>e.hidden ? 'HIDDEN' : e.innerText.replace(/\s+/g, ' ').slice(0, 120)));
await page.evaluate(()=>worldCloseCard()); await page.evaluate(()=>worldGlobe(true)); await page.waitForTimeout(1500); out('trips map pitch:', await page.evaluate(()=>WORLD.map.getPitch()), 'projection', await page.evaluate(()=>JSON.stringify(WORLD.map.getProjection ? WORLD.map.getProjection() : null)));
out('errors:', T.errors.length ? JSON.stringify(T.errors, null, 1) : 'none');
await T.close();
