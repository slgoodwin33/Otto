// .112 Source health on Home: a card when location, steps, sleep or a bank goes quiet, with the fix; hide for today.
//   node tests/sources_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { stdio:'ignore' });
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
const pad = n => String(n).padStart(2, '0'), D = new Date(), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const add = n => { const x = new Date(D); x.setDate(x.getDate() + n); return iso(x); };
// location last came in 9 days ago, steps stopped 3 days ago, sleep 25 days ago, one bank needs a sign-in
fx.location_points = [{ recorded_at:new Date(`${add(-9)}T07:37:00-05:00`).toISOString(), lat:42.5631, lon:-70.8712, accuracy_m:10, speed_kmh:0, battery_pct:60 }];
fx.daily_activity = fx.daily_activity.filter(r=>r.activity_date <= add(-3));
fx.sleep_nights = [{ sleep_date:add(-25), asleep_min:393, deep_min:70, rem_min:60, core_min:250, awake_min:15 }];
fx.v_bank_connections = [{ id:1, item_id:'itm_1', institution_name:'Mascoma Bank', status:'good', last_error:null, last_synced_at:new Date(Date.now() - 3*36e5).toISOString(), created_at:'2026-10-01T00:00:00Z' },
  { id:2, item_id:'itm_2', institution_name:'Discover', status:'login_required', last_error:'ITEM_LOGIN_REQUIRED', last_synced_at:new Date(Date.now() - 50*36e5).toISOString(), created_at:'2026-10-01T00:00:00Z' }];
const T = await launch({ dsf: Number(process.env.DSF || 1), fixtures: fx });
const { page } = T, out = (...a) => console.log(...a), txt = sel => page.$eval(sel, e=>e.innerText.replace(/\s+/g, ' ').trim()).catch(()=>'(none)');
await page.evaluate(()=>{ try{ localStorage.removeItem('otto.srcHide'); }catch(e){} navigateTo('#/today'); renderIa2HomeNow(); }); await page.waitForTimeout(1500);
out('card:', await txt('.h2-src'));
out('readings steps:', await txt('.h2-readings .h2-rd:nth-child(2)'));
out('day card warn (should not repeat):', await txt('section[aria-labelledby="h2dy"] .h2-warn'));
await page.click('.h2-srow:first-of-type summary'); await page.waitForTimeout(250);
out('fix:', await txt('.h2-srow[open] p')); await T.shot('src_open');
out('axe:', JSON.stringify(await T.axe('.h2-src')));
await page.click('[data-h2srchide]'); await page.waitForTimeout(300);
out('after hide:', await page.evaluate(()=>!document.querySelector('.h2-src')), '| toast:', await txt('#ottoNotice'));
// a new day brings it back
await page.evaluate(()=>{ const h = JSON.parse(localStorage.getItem('otto.srcHide')); Object.keys(h).forEach(k=>{ h[k] = '2000-01-01'; }); localStorage.setItem('otto.srcHide', JSON.stringify(h)); renderIa2HomeNow(); });
out('next day:', await page.evaluate(()=>!!document.querySelector('.h2-src')));
out('errors:', T.errors.length ? JSON.stringify(T.errors, null, 1) : 'none');
await T.close();
