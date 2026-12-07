// .115 GIS map (TD-00178): layers panel by feature class, tool rail, one search, things on the map; docked on iPad/desktop.
//   node tests/gis_test.mjs            (WIDE=1 runs it at iPad landscape 1180×820)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { stdio:'ignore' });
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
const pad = n => String(n).padStart(2, '0');
const today = new Date().toLocaleDateString('en-CA', { timeZone:'America/New_York' }), at = (d, h, m) => new Date(`${d}T${pad(h)}:${pad(m)}:00-05:00`).toISOString();
const ago = n => { const x = new Date(today + 'T12:00'); x.setDate(x.getDate() - n); return x.toLocaleDateString('en-CA'); };
const MOM = [42.49907, -70.89130], WORK = [42.5490, -70.8803];
fx.locations = [{ id:1, code:'LOC-00001', name:"Mom's house", lat:MOM[0], lng:MOM[1], notes:null, radius_m:120 }, { id:3, code:'LOC-00003', name:'City Hall', lat:WORK[0], lng:WORK[1], notes:'Work', radius_m:120 }];
const A = (id, item, category, extra = {}) => ({ id, code:`AS-${pad(id)}`, item, category, sub_category:null, brand:null, model:null, condition:'good', color:null, status:'owned', estimated_value:'250', purchase_price:null, location_id:1, location_note:null, location_lat:null, location_lng:null, location_source:null, location_updated_at:null, location:{ name:"Mom's house", lat:MOM[0], lng:MOM[1] }, ...extra });
fx.assets = [A(1, 'Fender Stratocaster', 'Musical Instrument', { brand:'Fender', model:'Player Strat' }), A(2, 'Yamaha keyboard', 'Musical Instrument'), A(3, 'MacBook Pro', 'Electronics', { brand:'Apple' }), A(4, 'iPad', 'Electronics'),
  A(5, 'Desk', 'Furniture'), A(6, 'Snowboard', 'Sporting Goods'), A(7, 'Drone', 'Electronics', { location_id:null, location:null, location_lat:'42.5500', location_lng:'-70.8800', location_source:'manual', location_updated_at:at(ago(2), 10, 0) }), A(8, 'Old watch', 'Jewelry', { location_id:null, location:null })];
fx.people = [{ id:3, code:'PE-00003', name:'Nana', relationship:'Grandmother', birthday:null, location_id:1 }];
fx.trips = [{ id:1, name:'Stowe weekend', destination:'Stowe, VT', start_on:ago(20), end_on:ago(18), status:'done', budget_cents:40000, lat:44.4654, lon:-72.6874, notes:null }];
fx.v_visits = [{ id:1, code:'VS-00001', location_id:3, place:'City Hall', arrived_at:at(today, 9, 0), left_at:at(today, 11, 0), minutes:120, is_open:false, lat:WORK[0], lon:WORK[1], status:'confirmed', source:'owntracks' }];
fx.location_points = Array.from({ length:30 }, (_, i)=>({ recorded_at:new Date(new Date(`${today}T08:00:00-05:00`).getTime() + i*2*60000).toISOString(), lat:MOM[0] + (WORK[0]-MOM[0])*i/29, lon:MOM[1] + (WORK[1]-MOM[1])*i/29, accuracy_m:8, speed_kmh:40, battery_pct:70 }));
fx.transaction_categories = [[1,'CAT-DINE','Dining out'],[2,'CAT-GROC','Groceries']].map(([id, code, name])=>({ id, code, name, category_type:'expense' }));
const tx = (id, d, merch, cents, cat, ll) => ({ id, transaction_date:d, authorized_date:d, description:merch.toUpperCase(), merchant:merch, amount_cents:-cents, pending:false, source:'plaid', category_id:cat, exclude_from_budget:false, plaid_category_primary:null, location_lat:ll[0], location_lon:ll[1], location_city:'Beverly', account:{ name:'Discover It' }, tags:[] });
fx.transactions = [tx(11, ago(3), 'Market Basket', 8400, 2, [42.5551, -70.9439]), tx(12, ago(10), "Dunkin'", 645, 1, [42.5470, -70.8780]), tx(13, ago(30), 'Market Basket', 9100, 2, [42.5551, -70.9439])];
const wide = !!process.env.WIDE;
const T = await launch({ dsf: Number(process.env.DSF || 1), fixtures: fx, viewport: wide ? { width:1180, height:820 } : null, mobile: !wide });
const { page } = T, out = (...a) => console.log(...a), tag = wide ? 'ipad' : 'phone';
await page.route(/nominatim\.openstreetmap\.org\/search/, r=>r.fulfill({ status:200, contentType:'application/json', body:JSON.stringify([{ lat:'42.5584', lon:'-70.8800', name:'Cabot Street', display_name:'Cabot Street, Beverly, Essex County, Massachusetts, 01915, United States' }]) }));
await page.evaluate(()=>{ try{ localStorage.removeItem('otto.world.layers'); }catch(e){} navigateTo('#/map'); });
await page.waitForFunction(()=>WORLD.ready && WORLD.data && WORLD.assets, null, { timeout:30000 }); await page.waitForTimeout(1200);
out('wide:', await page.evaluate(()=>WORLD.wide), '| panel open:', await page.evaluate(()=>!document.getElementById('wLayers').hidden));
await T.shot('gis_' + tag);
if(!wide){ await page.click('.w-laybtn'); await page.waitForTimeout(400); }
out('groups:', await page.$$eval('#wLayers .w-grp-h', els=>els.map(e=>e.innerText.replace(/\s+/g, ' ').trim()).join(' | ')));
await page.click('[data-wgrp="money"]'); await page.waitForTimeout(150);
out('things rows:', await page.$$eval('#wg-things .w-lay', els=>els.map(e=>e.innerText.replace(/\s+/g, ' ').trim()).join(' | ')));
out('spending rows:', await page.$$eval('#wg-money .w-lay', els=>els.map(e=>e.innerText.replace(/\s+/g, ' ').trim()).join(' | ')));
await T.shot('gis_panel_' + tag);
out('axe panel:', JSON.stringify(await T.axe('#wLayers')));
// turn a class off, a spend category on, the whole Things group off and back on
const feats = () => page.evaluate(()=>({ assets: WORLD.gisFc.assets.features.length, agg: WORLD.gisFc.agg.features.map(f=>f.properties.n), spend: WORLD.gisFc.spend.features.length, places: WORLD.gisFc.places.features.length }));
out('features:', JSON.stringify(await feats()));
await page.click('#wg-things [data-wpref="a:Electronics"]'); await page.waitForTimeout(200); out('electronics off:', JSON.stringify(await feats()), '| header', await page.$eval('#wgh-things i', e=>e.textContent));
await page.click('#wg-money [data-wpref="s:Groceries"]'); await page.waitForTimeout(200); out('groceries on:', JSON.stringify(await feats()));
await page.click('[data-wgrpall="things"]'); await page.waitForTimeout(200); out('things group:', await page.$eval('[data-wgrpall="things"]', e=>e.checked), JSON.stringify(await feats()));
// tool rail: basemap picker
if(!wide){ await page.click('.w-lp-x'); await page.waitForTimeout(300); out('drawer closed:', await page.evaluate(()=>document.getElementById('wLayers').hidden)); }
await page.click('[data-wbasemenu]'); await page.waitForTimeout(300); await T.shot('gis_basemap_' + tag); out('axe basemap:', JSON.stringify(await T.axe('#wBasePop')));
await page.click('[data-wbase="imagery"]'); await page.waitForTimeout(2000);
out('satellite:', await page.evaluate(()=>({ img: !!WORLD.map.getSource('img'), assets: !!WORLD.map.getLayer('w-asset'), feats: WORLD.gisFc.assets.features.length, pop: document.getElementById('wBasePop').hidden })));
await page.click('[data-wbasemenu]'); await page.waitForTimeout(200); await page.click('[data-wbase="dark"]'); await page.waitForTimeout(2000);
// search: a thing, then an address
await page.click('#wQ'); await page.keyboard.type('strat'); await page.waitForTimeout(500);
out('search strat:', await page.$eval('#wResults', e=>e.innerText.replace(/\s+/g, ' ').trim()));
await T.shot('gis_search_' + tag); out('axe search:', JSON.stringify(await T.axe('.w-top')));
await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
out('thing card:', await page.$eval('#wCard', e=>e.hidden ? 'HIDDEN' : e.innerText.replace(/\s+/g, ' ').slice(0, 200)), '| zoom', await page.evaluate(()=>WORLD.map.getZoom().toFixed(1)));
await T.shot('gis_thing_' + tag); out('axe card:', JSON.stringify(await T.axe('#wCard')));
// move its pin by tapping the map, then undo
const n0 = T.writes.length; await page.click('[data-wapick]'); await page.waitForTimeout(300);
const box = await page.evaluate(()=>{ const r = document.getElementById('wMap').getBoundingClientRect(); return [r.width*.62, r.height*.45]; });
await page.mouse.click(box[0], box[1]); await page.waitForTimeout(900);
out('move write:', JSON.stringify(T.writes.slice(n0).map(w=>({ q:w.query, b:w.body }))), '| own now', await page.evaluate(()=>WORLD.assets.find(a=>a.id === 1).own));
await page.click('#ottoNotice'); await page.waitForTimeout(900); out('undo write:', JSON.stringify(T.writes.slice(-1)[0].body), '| own now', await page.evaluate(()=>WORLD.assets.find(a=>a.id === 1).own));
await page.evaluate(()=>worldCloseCard());
await page.fill('#wQ', ''); await page.click('#wQ'); await page.keyboard.type('cabot st'); await page.waitForTimeout(1300);
out('search cabot:', await page.$eval('#wResults', e=>e.innerText.replace(/\s+/g, ' ').trim()));
await page.click('#wResults [aria-labelledby="wrg-addresses"] [data-wres]'); await page.waitForTimeout(1200);
out('address card:', await page.$eval('#wCard', e=>e.hidden ? 'HIDDEN' : e.innerText.replace(/\s+/g, ' ').slice(0, 160)), '| pin', await page.evaluate(()=>!!WORLD.qpin));
await T.shot('gis_address_' + tag);
// search a day and a place, Escape closes results
await page.fill('#wQ', 'city hall'); await page.waitForTimeout(400); out('search city hall:', await page.$eval('#wResults', e=>e.innerText.replace(/\s+/g, ' ').trim().slice(0, 120)));
await page.keyboard.press('Escape'); await page.waitForTimeout(200); out('escape closes results:', await page.evaluate(()=>document.getElementById('wResults').hidden), '| card still', await page.evaluate(()=>!document.getElementById('wCard').hidden));
// trips button
await page.evaluate(()=>worldCloseCard()); await page.click('[data-wglobe]'); await page.waitForTimeout(1500);
out('trips:', await page.evaluate(()=>({ pressed: document.querySelector('[data-wglobe]').getAttribute('aria-pressed'), trips:(WORLD.trips || []).length, markers:(WORLD.tripMarkers || []).length })));
await page.click('[data-wglobe]'); await page.waitForTimeout(800);
out('errors:', T.errors.length ? JSON.stringify(T.errors, null, 1) : 'none');
await T.close();
