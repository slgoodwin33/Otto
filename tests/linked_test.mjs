// .113 Linked strip (Otto, Connected step 3): charges, tasks and people show what they connect to and tap through.
//   node tests/linked_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { stdio:'ignore' });
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
const pad = n => String(n).padStart(2, '0'), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = new Date().toLocaleDateString('en-CA', { timeZone:'America/New_York' }), D = new Date(today + 'T12:00'), add = n => { const x = new Date(D); x.setDate(x.getDate() + n); return iso(x); };
const at = (d, h, m) => new Date(`${d}T${pad(h)}:${pad(m)}:00-05:00`).toISOString();
const MB = [42.5551, -70.9439], NANA = [42.5300, -70.8900];
fx.locations = [{ id:7, code:'LOC-00007', name:"Nana's house", lat:NANA[0], lng:NANA[1], notes:null, radius_m:120 }, { id:8, code:'LOC-00008', name:'Market Basket', lat:MB[0], lng:MB[1], notes:null, radius_m:120 }];
fx.people = [{ id:3, code:'PE-00003', name:'Nana', relationship:'Grandmother', birthday:null, last_seen_on:null, gift_ideas:null, location_id:7 }, { id:4, code:'PE-00004', name:'Jack Vulk', relationship:'Friend', birthday:null, last_seen_on:null, gift_ideas:null, location_id:null }, { id:5, code:'PE-00005', name:'Jack Adams', relationship:'Friend', birthday:null, last_seen_on:null, gift_ideas:null, location_id:null }];
fx.v_visits = [{ id:21, location_id:8, place:'Market Basket', arrived_at:at(add(-1), 18, 16), left_at:at(add(-1), 18, 49), minutes:33, is_open:false, lat:MB[0], lon:MB[1], status:'confirmed', source:'owntracks' },
  { id:22, location_id:7, place:"Nana's house", arrived_at:at(add(-3), 17, 30), left_at:at(add(-3), 20, 0), minutes:150, is_open:false, lat:NANA[0], lon:NANA[1], status:'confirmed', source:'owntracks' }];
const tx = (id, d, merch, cents, extra = {}) => ({ id, transaction_date:d, authorized_date:d, description:merch.toUpperCase(), merchant:merch, amount_cents:-cents, pending:false, source:'plaid', category_id:2, exclude_from_budget:false, plaid_category_primary:null, location_lat:null, location_lon:null, account:{ name:'Discover It' }, tags:[], ...extra });
fx.transactions = [tx(902, add(-1), 'Market Basket', 6420, { location_lat:MB[0], location_lon:MB[1] }), tx(903, add(-8), 'Market Basket', 8133), tx(904, add(-15), 'Market Basket', 5210)];
fx.receipts = [{ id:1, code:'RC-00001', store:'Market Basket', receipt_date:add(-1), total_cents:6420, kind:'grocery', transaction_id:902 }];
fx.grocery_trips = [{ id:1, code:'GT-00001', store:'Market Basket', trip_date:add(-1), total_cents:6420, transaction_id:902, source:'chat', grocery_trip_items:[{ count:12 }] }];
const base = fx.todos[0];
fx.todos = fx.todos.concat([{ ...base, code:'TD-00144', title:"Dinner at Nana's + help with her placard application", status:'open', due_date:today, priority:'high', someday:false, notes:null }]);
fx.v_next_steps = [{ id:9, code:'NS-00009', step:'Print the placard form at work', why:null, rank:1, source:'chat', created_at:new Date().toISOString(), task_id:144, task_code:'TD-00144', task_title:"Dinner at Nana's", due_date:null, priority:null, project_id:null, project_code:null, project_title:null }];
fx.v_day_plan = [{ plan_date:today, start_time:'18:00:00', end_time:'20:00:00', title:"Dinner at Nana's", kind:'task', source:'task', flexible:false, todo_code:'TD-00144', displaced:false, category:'task', color:null }];
const T = await launch({ dsf: Number(process.env.DSF || 1), fixtures: fx });
const { page } = T, out = (...a) => console.log(...a), txt = sel => page.$eval(sel, e=>e.innerText.replace(/\s+/g, ' ').trim()).catch(()=>'(none)');
// a charge
await page.evaluate(()=>navigateTo('#/money/txns')); await page.waitForTimeout(800);
await page.click('.txn-row[data-txn="902"]'); await page.waitForTimeout(1200);
out('charge linked:', await txt('.txn-row[data-txn="902"] .lnk'));
await page.evaluate(()=>document.querySelector('.txn-row[data-txn="902"]').scrollIntoView({ block:'center' })); await T.shot('lnk_charge');
out('axe charge:', JSON.stringify(await T.axe('.txn-row[data-txn="902"] .lnk')));
await page.click('.txn-row[data-txn="902"] [data-lnkgo^="#/map/"]'); await page.waitForTimeout(1500); out('stop tap →', await page.evaluate(()=>location.hash));
await page.evaluate(()=>navigateTo('#/money/txns')); await page.waitForTimeout(600); await page.evaluate(()=>{ expandedTxnId = 902; renderTxns(); }); await page.waitForTimeout(300);
await page.click('.txn-row[data-txn="902"] [data-lnkq]'); await page.waitForTimeout(500); out('search set:', await page.$eval('#txnSearch', e=>e.value), '| rows:', await page.$$eval('.txn-row', e=>e.length));
// a task
await page.evaluate(()=>navigateTo('#/plan/today/TD-00144')); await page.waitForTimeout(1500);
out('task rows found in:', await page.$$eval('.swipe[data-code="TD-00144"]', els=>els.map(e=>(e.closest('[id]')||{}).id + ' visible=' + !!e.offsetParent)), '| hash', await page.evaluate(()=>location.hash), '| expanded', await page.evaluate(()=>expandedCode));
out('task linked:', await txt('#planAgenda .plan-item.open .lnk'));
await page.evaluate(()=>document.querySelector('#planAgenda .plan-item.open')?.scrollIntoView({ block:'center' })); await T.shot('lnk_task');
out('axe agenda:', JSON.stringify(await T.axe('#planAgenda')));
await page.click('#planAgenda [data-agtask="TD-00144"]'); await page.waitForTimeout(400); out('tap closes:', await page.evaluate(()=>!document.querySelector('#planAgenda .plan-item.open')), '| hash', await page.evaluate(()=>location.hash));
// a person
await page.evaluate(()=>navigateTo('#/people')); await page.waitForTimeout(1200);
await page.evaluate(()=>{ lifeOpenRow = 'people:3'; renderLife(); }); await page.waitForTimeout(900);
out('person linked:', await txt('[data-lrow="people:3"] .lnk'));
await page.evaluate(()=>document.querySelector('[data-lrow="people:3"]')?.scrollIntoView({ block:'center' })); await T.shot('lnk_person');
out('errors:', T.errors.length ? JSON.stringify(T.errors, null, 1) : 'none');
await T.close();
