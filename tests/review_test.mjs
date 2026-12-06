// .111 One review queue (Otto, Connected step 2): Home's To review card, Review all deck order, next-step cards,
// and bulk Re-plan for overdue tasks (spread / all today / one by one) with Undo.   node tests/review_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { stdio:'ignore' });
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
const pad = n => String(n).padStart(2, '0'), D = new Date(), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = iso(D), add = n => { const x = new Date(D); x.setDate(x.getDate() + n); return iso(x); };
// 10 overdue tasks (2 high), the shape fixtures_gen uses for todos
const base = fx.todos[0];
const over = Array.from({ length:10 }, (_, i)=>({ ...base, code:`TD-009${pad(i)}`, title:`Overdue task ${i + 1}`, status:'open', due_date:add(-3 - i), priority: i < 2 ? 'high' : 'medium', someday:false }));
fx.todos = fx.todos.filter(t=>!(t.status === 'open' && t.due_date && t.due_date < today)).concat(over);
// Otto's questions as v_clarifications returns them: one unsorted charge, the overdue tasks, a stop to name
fx.v_clarifications = [{ kind:'transaction', ref_id:'5', priority:1, occurred_on:add(-1), title:'Venmo $15.00', detail:'No category' }]
  .concat(over.map(t=>({ kind:'todo', ref_id:t.code, priority:2, occurred_on:t.due_date, title:t.title, detail:'Was due' })))
  .concat([{ kind:'place', ref_id:'2', priority:2, occurred_on:today, title:"Dunkin', Cabot St", detail:'today' }]);
fx.v_next_steps = [1, 2, 3].map(i=>({ id:i, code:'NS-0000' + i, step:'Call the registrar ' + i, why: i === 1 ? 'Enrollment closes Friday' : null, rank:i, source:'chat', created_at:new Date().toISOString(), task_id:null, task_code:null, task_title:'Transfer to UNH', due_date:null, priority:null, project_id:null, project_code:null, project_title:null }));
fx.transactions = [{ id:5, transaction_date:add(-1), authorized_date:add(-1), description:'VENMO', merchant:'Venmo', amount_cents:-1500, pending:false, source:'plaid', category_id:null, exclude_from_budget:false, plaid_category_primary:null, location_lat:null, location_lon:null, account:{ name:'Discover It' }, tags:[] }];
const T = await launch({ dsf: Number(process.env.DSF || 1), fixtures: fx });
const { page } = T, out = (...a) => console.log(...a), txt = sel => page.$eval(sel, e=>e.innerText.replace(/\s+/g, ' ').trim()).catch(()=>'(none)');
await page.evaluate(()=>{ navigateTo('#/today'); try{ localStorage.removeItem('otto.home2'); }catch(e){} renderIa2HomeNow(); }); await page.waitForTimeout(1600);
out('to review:', await txt('section[aria-labelledby="h2rv"]'));
await page.evaluate(()=>document.querySelector('section[aria-labelledby="h2rv"]').scrollIntoView()); await T.shot('rq_card');
out('axe card:', JSON.stringify(await T.axe('section[aria-labelledby="h2rv"]')));
// Review all: charges first, then stops, next steps, then overdue tasks
await page.click('[data-h2review="all"]'); await page.waitForTimeout(700);
const order = []; for(let i = 0; i < 5; i++){ order.push(await page.$eval('#deckCard', e=>e.dataset.kind).catch(()=>'?')); if(i < 4) await page.click('[data-deck-swipe="-1"]').catch(()=>{}); await page.waitForTimeout(450); }
out('deck order:', order.join(' → '));
out('next step card:', await txt('#deckCard')); await T.shot('rq_nextstep');
out('axe deck:', JSON.stringify(await T.axe('#inboxDeck')));
await page.click('[data-deck-ns="done"]'); await page.waitForTimeout(700);
out('write:', JSON.stringify(T.writes.slice(-1)), '| toast:', await txt('#ottoNotice'));
await page.click('[data-deck-close]'); await page.waitForTimeout(400);
// Re-plan from the Today card: choice sheet → spread → Undo
await page.evaluate(()=>renderIa2HomeNow()); await page.waitForTimeout(300);
await page.click('section[aria-labelledby="h2td"] [data-h2replan]'); await page.waitForTimeout(500);
out('sheet:', await txt('.cfm')); await T.shot('rq_replan');
out('axe sheet:', JSON.stringify(await T.axe('.cfm-wrap')));
const n0 = T.writes.length; await page.click('[data-cfm="spread"]'); await page.waitForTimeout(900);
const w = T.writes.slice(n0); out('spread writes:', w.length, w.map(x=>decodeURIComponent(x.query).replace('?code=in.', '') + ' → ' + x.body.due_date).join(' | '));
out('toast:', await txt('#ottoNotice'), '| overdue left:', await page.evaluate(()=>overdueTasks().length));
const n1 = T.writes.length; await page.click('#ottoNotice'); await page.waitForTimeout(900);
out('undo writes:', T.writes.length - n1, '| overdue after undo:', await page.evaluate(()=>overdueTasks().length));
// Escape cancels the sheet without writing
await page.click('section[aria-labelledby="h2td"] [data-h2replan]'); await page.waitForTimeout(400); const n2 = T.writes.length;
await page.keyboard.press('Escape'); await page.waitForTimeout(400); out('escape: sheet gone', await page.evaluate(()=>!document.querySelector('.cfm-wrap')), '| writes', T.writes.length - n2, '| still home', await page.evaluate(()=>location.hash));
out('errors:', T.errors.length ? JSON.stringify(T.errors, null, 1) : 'none');
await T.close();
