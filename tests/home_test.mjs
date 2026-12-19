// .110 Home v3: readings, To review, Today (+ Re-plan, This evening), Upcoming, Your day so far, Highlights, Edit; Map tab.
//   node tests/home_test.mjs            (DSF=2 for screenshots a person will look at)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { stdio:'ignore' });
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
// Home needs a budget with categories, bills with status, a day plan, next steps, today's route and 8 weeks of spending.
const pad = n => String(n).padStart(2, '0'), D = new Date(), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = iso(D), add = n => { const x = new Date(D); x.setDate(x.getDate() + n); return iso(x); };
const W = fx.v_weekly_summary[0];
fx.v_weekly_budget = [['CAT-DINE','Dining out',15000,12000],['CAT-GROC','Groceries',12000,30698],['CAT-FUN','Personal and fun',10000,3839],['CAT-GAS','Gas and transport',8000,4140]]
  .map(([code, name, p, s])=>({ period_code:W.period_code, week_start:W.week_start, week_end:W.week_end, category_code:code, category:name, category_type:'expense', rollover_enabled:false, planned_cents:p, carried_in_cents:0, spent_cents:s, remaining_cents:p - s, pct_used:Math.round(100*s/p) }));
fx.recurring_bills = [{ id:1, code:'RB-00001', name:'Rent', account_id:null, match_text:'apple cash', amount_cents:50000, frequency:'monthly', due_day:1, autopay:false, category:null },
  { id:3, code:'RB-00003', name:'Claude subscription', account_id:null, match_text:'anthropic', amount_cents:2000, frequency:'monthly', due_day:4, autopay:true, category:null },
  { id:5, code:'RB-00005', name:'Student loan payment', account_id:null, match_text:null, amount_cents:0, frequency:'monthly', due_day:null, autopay:false, category:null },
  { id:6, code:'RB-00006', name:'Auto insurance', account_id:null, match_text:null, amount_cents:0, frequency:'monthly', due_day:null, autopay:false, category:null }];
fx.v_bill_status = [{ code:'RB-00001', status:'due', paid_on:null, paid_cents:null, due_this_month:add(3), next_due_on:add(3) }, { code:'RB-00003', status:'paid', paid_on:add(-24), paid_cents:2000, due_this_month:add(-24), next_due_on:add(6) }];
fx.transaction_categories = [[1,'CAT-DINE','Dining out'],[2,'CAT-GROC','Groceries'],[4,'CAT-FUN','Personal and fun'],[5,'CAT-GAS','Gas and transport']].map(([id, code, name])=>({ id, code, name, category_type:'expense' }));
fx.income_sources = fx.income_sources || []; fx.financial_goals = fx.financial_goals || [];
fx.v_day_plan = [['08:00','09:30','Slow morning + breakfast','routine'],['09:30','17:00','Free day / Hannah / plans','free'],['18:00','19:30','Dinner at Nana\'s','routine'],['22:30','06:00','Sleep','sleep']]
  .map(([a, b, t, k])=>({ plan_date:today, start_time:a + ':00', end_time:b + ':00', title:t, kind:k, source:'routine', flexible:false, todo_code:null, displaced:false, category:k, color:null }));
fx.v_next_steps = [1, 2, 3].map(i=>({ id:i, code:'NS-0000' + i, step:'Next step ' + i, why:null, rank:i, source:'chat', created_at:new Date().toISOString(), task_id:null, task_code:null, task_title:null, due_date:null, priority:null, project_id:null, project_code:null, project_title:null }));
const stamp = (d, h, m) => new Date(`${d}T${pad(h)}:${pad(m)}:00-05:00`).toISOString();
fx.location_points = Array.from({ length:40 }, (_, i)=>({ recorded_at:new Date(new Date(`${today}T08:00:00-05:00`).getTime() + i*6*60000).toISOString(), lat:42.5631 - i*0.0004, lon:-70.8712 - (i % 10)*0.0006, accuracy_m:10, speed_kmh:30, battery_pct:70 }));
fx.v_visits = [{ id:1, location_id:1, place:"Mom's house", arrived_at:stamp(add(-1), 22, 10), left_at:stamp(today, 8, 0), minutes:590, is_open:false, lat:42.5631, lon:-70.8712, status:'confirmed', source:'owntracks' },
  { id:2, location_id:null, place:"Dunkin', Cabot St", arrived_at:stamp(today, 9, 30), left_at:stamp(today, 10, 5), minutes:35, is_open:false, lat:42.5470, lon:-70.8780, status:'suggested', source:'owntracks' }];
const tx = (id, d, merch, cents, cat) => ({ id, transaction_date:d, authorized_date:d, description:merch.toUpperCase(), merchant:merch, amount_cents:-cents, pending:false, source:'plaid', category_id:cat, exclude_from_budget:false, plaid_category_primary:null, location_lat:null, location_lon:null, account:{ name:'Discover It' }, tags:[] });
fx.transactions = [tx(1, add(-1), 'Market Basket', 30698, 2), tx(2, add(-2), "Dunkin'", 1174, 1), tx(3, add(-3), 'Chipotle', 30000, 1), tx(4, add(-4), 'Steam', 3839, 4), tx(5, add(-1), 'Venmo', 1500, null)]
  .concat(Array.from({ length:8 }, (_, w)=>[tx(100 + w, add(-9 - 7*w), 'Market Basket', 5419, 2), tx(200 + w, add(-10 - 7*w), 'Tavern', 26680, 1), tx(300 + w, add(-11 - 7*w), 'Steam', 25983, 4)]).flat());
const T = await launch({ dsf: Number(process.env.DSF || 1), fixtures: fx });
const { page } = T, out = (...a) => console.log(...a);
await page.evaluate(()=>{ navigateTo('#/today'); renderIa2HomeNow(); }); await page.waitForTimeout(1500);
const txt = sel => page.$eval(sel, e=>e.innerText.replace(/\s+/g, ' ').trim()).catch(()=>'(none)');
out('readings:', await txt('.h2-readings'));
out('sections:', await page.$$eval('#ia2Home .h2-card .h2-h', els=>els.map(e=>e.firstChild.textContent.trim())));
out('review:', await txt('#h2rv + .h2-chips'));
out('today:', (await txt('section[aria-labelledby="h2td"]')).slice(0, 260));
out('upcoming:', (await txt('section[aria-labelledby="h2up"]')).slice(0, 220));
out('day:', (await txt('section[aria-labelledby="h2dy"]')).slice(0, 200));
out('highlights:', (await txt('section[aria-labelledby="h2hl"]')).slice(0, 300));
out('dock:', await page.$$eval('#ia2Dock [data-area2]', els=>els.map(e=>e.innerText.trim()).join(' · ')));
await T.shot('home_top');
await page.evaluate(()=>window.scrollTo(0, 99999)); await page.waitForTimeout(300); await T.shot('home_bottom'); await page.evaluate(()=>window.scrollTo(0, 0));
out('axe home:', JSON.stringify(await T.axe('#ia2Home')));
// Re-plan opens the deck with the overdue task
await page.click('section[aria-labelledby="h2td"] [data-h2replan]'); await page.waitForTimeout(500); await page.click('[data-cfm="deck"]'); await page.waitForTimeout(600);
out('replan deck:', await txt('.deck-title')); await T.shot('home_replan');
await page.keyboard.press('Escape'); await page.evaluate(()=>{ try{ closeInboxDeck && closeInboxDeck(); }catch(e){} document.querySelector('[data-deck-close]')?.click(); }); await page.waitForTimeout(400);
// Edit: hide Highlights, turn off time-of-day order, move Upcoming up
await page.evaluate(()=>{ navigateTo('#/today'); }); await page.waitForTimeout(300);
await page.click('[data-h2edit]'); await page.waitForTimeout(300); await T.shot('home_edit');
out('axe edit:', JSON.stringify(await T.axe('#ia2Home')));
await page.click('#h2Auto'); await page.waitForTimeout(200); await page.click('[data-h2show="highlights"]'); await page.waitForTimeout(200); await page.click('[data-h2mv="upcoming:-1"]'); await page.waitForTimeout(200);
await page.click('[data-h2edit]'); await page.waitForTimeout(300);
out('after edit:', await page.$$eval('#ia2Home .h2-card .h2-h', els=>els.map(e=>e.firstChild.textContent.trim())));
await page.evaluate(()=>{ try{ localStorage.removeItem('otto.home2'); }catch(e){} renderIa2HomeNow(); });
// taps go where they say
await page.click('.h2-rd.money'); await page.waitForTimeout(700); out('money tap →', await page.evaluate(()=>location.hash), '| module:', await txt('#gx .gx-mods [aria-current="page"]'));
await page.click('#gx .gx-mod[data-gxgo="#/today"]'); await page.waitForTimeout(600); out('back →', await page.evaluate(()=>location.hash));
// Map tab: the 3D day map lives here now
await page.click('#gx .gx-mods [data-gxgo="#/map"]'); await page.waitForTimeout(3500);
out('map tab →', await page.evaluate(()=>location.hash), '| world-on', await page.evaluate(()=>document.body.classList.contains('world-on')), '| map ready', await page.evaluate(()=>!!(WORLD && WORLD.ready)), '| home hidden', await page.evaluate(()=>getComputedStyle(document.getElementById('ia2Home')).display));
await T.shot('map_tab');
await page.click('#gx .gx-mods [data-gxgo="#/today"]'); await page.waitForTimeout(600);
out('home again →', await page.evaluate(()=>location.hash), '| world-on', await page.evaluate(()=>document.body.classList.contains('world-on')));
// chat from Home says Home
await page.click('[data-ia2search]'); await page.waitForTimeout(400); out('chat placeholder:', await page.$eval('#askInput', e=>e.placeholder)); await page.evaluate(()=>closeChatSheet());
out('errors:', T.errors.length ? JSON.stringify(T.errors, null, 1) : 'none');
await T.close();
