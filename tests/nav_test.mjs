// .116 Navigation (TD-00178): Directions from a card → route preview (modes, alternatives, steps) → Start → live turn banner,
// spoken turns, off-route reroute, arrival. Router (OSRM) and GPS are faked.   node tests/nav_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { stdio:'ignore' });
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
const A = [-70.8800, 42.5500], C = [-70.8800, 42.5527], B = [-70.8751, 42.5527];
fx.locations = [{ id:5, code:'LOC-00005', name:'YMCA', lat:B[1], lng:B[0], notes:null, radius_m:120 }];
fx.assets = []; fx.v_visits = []; fx.location_points = [];
const route = (via) => ({ distance:700, duration:120, weight:120, legs:[{ summary: via, steps:[
  { distance:300, duration:50, name:'Cabot Street', maneuver:{ type:'depart', bearing_after:0, location:A } },
  { distance:400, duration:70, name:'Elm Street', maneuver:{ type:'turn', modifier:'right', location:C } },
  { distance:0, duration:0, name:'Elm Street', maneuver:{ type:'arrive', modifier:'left', location:B } } ] }],
  geometry:{ type:'LineString', coordinates:[A, [-70.8800, 42.5513], C, [-70.8775, 42.5527], B] } });
const T = await launch({ dsf: Number(process.env.DSF || 1), fixtures: fx });
const { page } = T, out = (...a) => console.log(...a), ctx = page.context();
let routerCalls = [];
await page.route(/routing\.openstreetmap\.de|router\.project-osrm\.org/, r=>{ routerCalls.push(r.request().url().replace(/\?.*/, '')); r.fulfill({ status:200, contentType:'application/json', body:JSON.stringify({ code:'Ok', routes:[route('Cabot Street, Elm Street'), { ...route('Rantoul Street'), duration:180, distance:900 }] }) }); });
await ctx.grantPermissions(['geolocation'], { origin:'http://localhost:8765' });
const gps = (ll, acc = 8) => ctx.setGeolocation({ longitude:ll[0], latitude:ll[1], accuracy:acc });
await gps(A);
await page.evaluate(()=>{ try{ localStorage.removeItem('otto.world.layers'); }catch(e){} navigateTo('#/map'); });
await page.waitForFunction(()=>WORLD.ready && WORLD.assets && WORLD.all, null, { timeout:30000 }); await page.waitForTimeout(800);
// search → place card → Directions
await page.click('#wQ'); await page.keyboard.type('ymca'); await page.waitForTimeout(400); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
await page.click('#wCard [data-wnav]'); await page.waitForFunction(()=>WORLD.nav && WORLD.nav.routes, null, { timeout:10000 }); await page.waitForTimeout(600);
out('preview:', await page.$eval('#wCard', e=>e.innerText.replace(/\s+/g, ' ').slice(0, 330)), '| router', routerCalls[0]);
await T.shot('nav_preview'); out('axe preview:', JSON.stringify(await T.axe('#wCard')));
await page.click('[data-wnavrt="1"]'); await page.waitForTimeout(200); out('alt selected:', await page.evaluate(()=>WORLD.nav.sel));
await page.click('[data-wnavrt="0"]'); await page.click('[data-wnavmode="walk"]'); await page.waitForFunction(()=>WORLD.nav && WORLD.nav.routes && WORLD.nav.mode === 'walk'); out('walk router:', routerCalls.at(-1));
await page.click('[data-wnavmode="drive"]'); await page.waitForFunction(()=>WORLD.nav && WORLD.nav.routes && WORLD.nav.mode === 'drive'); await page.waitForTimeout(300);
// Start
await page.click('[data-wnavgo]'); await page.waitForTimeout(1200);
const banner = () => page.$eval('#wNavTop', e=>e.innerText.replace(/\s+/g, ' ').trim());
out('started:', await page.evaluate(()=>({ nav: document.body.classList.contains('navigating'), dock: getComputedStyle(document.getElementById('ia2Dock')).display, locOn: WORLD.locOn })));
out('banner at start:', await banner(), '| eta', await page.$eval('#wNavBar', e=>e.innerText.replace(/\s+/g, ' ').trim()));
await T.shot('nav_start'); out('axe nav:', JSON.stringify(await T.axe('#world')));
// drive north toward the corner
await gps([-70.8800, 42.5518]); await page.waitForTimeout(1200); out('near corner:', await banner());
await gps([-70.8800, 42.5525]); await page.waitForTimeout(1200); out('at corner:', await banner());
// wander off the route twice → reroute
const n0 = routerCalls.length; await gps([-70.8830, 42.5540]); await page.waitForTimeout(600); await gps([-70.8832, 42.5541]); await page.waitForTimeout(1500);
out('reroute calls:', routerCalls.length - n0, '| reroutes', await page.evaluate(()=>WORLD.nav && WORLD.nav.reroutes));
await gps([-70.8760, 42.5527]); await page.waitForTimeout(1200); out('almost there:', await banner());
await gps(B); await page.waitForTimeout(1200); out('arrive:', await banner()); await T.shot('nav_arrive');
out('spoken:', JSON.stringify(await page.evaluate(()=>WORLD.navSaid)));
await page.waitForTimeout(6500); out('ended:', await page.evaluate(()=>({ nav: !!WORLD.nav, navigating: document.body.classList.contains('navigating'), bearing: WORLD.map.getBearing() })));
out('errors:', T.errors.length ? JSON.stringify(T.errors, null, 1) : 'none');
await T.close();
