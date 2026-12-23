// Money › Cards and Credit score: current rewards, only four digits ever sent, one score a month.
//   node next/tests/cards_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const PORT = Number(process.env.PORT) || 8765;
const server = await serve(PORT);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-cards-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const text = sel => page.$eval(sel, e => e.textContent);
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 5000 });
const writes = t => calls.filter(c => c.path.endsWith(`/${t}`) && ['POST', 'PATCH'].includes(c.method));
const fill = async (form, vals) => { for (const [k, v] of Object.entries(vals)) await page.fill(`form[aria-label="${form}"] [name="${k}"]`, v); };
page.setDefaultTimeout(8000);
const save = form => page.click(`form[aria-label="${form}"] button[type=submit]`);
page.on('dialog', d => d.accept());
try {
  console.log(`Otto cards test (${tag})`);
  await page.goto(`http://localhost:${PORT}/index.html#/money/cards`);
  await page.waitForSelector('.acct-card');
  const c = await text('.acct-card');
  ok(c.includes('••9876') && c.includes('5% ZZ Groceries') && c.includes('1% ZZ Everything') && !/ZZ Gas|ZZ Travel/.test(c), `a card shows its last four and what it earns now: ${c}`);
  await scan('cards'); await shot('1-list');

  // only four digits, ever
  await page.click('button:has-text("Add card")');
  await page.waitForSelector('form[aria-label="Add card"]');
  await fill('Add card', { name: 'ZZ Debit', last4: '4111111111111111' }); await save('Add card');
  ok((await text('.form-msg')).includes('last four digits') && !writes('cards').length, 'a full card number is refused and never sent');
  await fill('Add card', { name: 'ZZ 4111 1111 1111 1111', last4: '1111' }); await save('Add card');
  ok((await text('.form-msg')).includes('card number') && !writes('cards').length, 'nor inside the name');
  await scan('add card'); await shot('2-add');
  await fill('Add card', { name: 'ZZ Debit', last4: '4321' }); await page.selectOption('form[aria-label="Add card"] [name=kind]', 'debit'); await save('Add card');
  await page.waitForSelector('.acct-card:has-text("ZZ Debit")');
  ok(JSON.stringify(writes('cards')[0].body) === JSON.stringify({ name: 'ZZ Debit', last4: '4321', kind: 'debit', account_id: null }), `only name, last four, kind and account are saved: ${JSON.stringify(writes('cards')[0].body)}`);

  // a card opens on its current rewards
  await page.click('.acct-card:has-text("ZZ Rewards card")');
  await page.waitForSelector('#recordPanel .reward');
  const cur = await page.$eval('.card-details h3 + ul', e => e.textContent);
  ok(cur.includes('ZZ Groceries') && cur.includes('up to $1,500 spent') && cur.includes('ZZ Everything') && !cur.includes('ZZ Gas'), `current rewards first: ${cur}`);
  const all = await text('.card-details');
  ok(all.includes('Coming up') && all.includes('Not activated') && all.includes('Past rewards (1)'), 'then what is next and what is over');
  await page.waitForTimeout(400); await scan('card'); await shot('3-card');
  await page.click('.card-details button:has-text("Add reward")');
  await fill('Add reward', { category_name: 'ZZ Dining', cashback_rate: '2.5', spending_cap_cents: '1000.10', period_start: '2026-12-02', period_end: '2026-12-01' }); await save('Add reward');
  ok((await text('.card-details .form-msg')).includes('ends before'), 'dates the wrong way round are caught');
  await fill('Add reward', { period_start: '', period_end: '' }); await shot('4-reward-form'); await save('Add reward');
  await until(() => document.querySelector('.card-details h3 + ul')?.textContent.includes('ZZ Dining'));
  const r = writes('card_rewards')[0].body;
  ok(r.spending_cap_cents === 100010 && r.cashback_rate === 2.5 && r.card_id === 1 && r.account_id === 2, `the reward is saved on the card, cap in cents: ${JSON.stringify(r)}`);
  await page.click('button[aria-label="Edit ZZ Travel"]');
  await page.check('form[aria-label="Edit reward"] [name=activated]'); await save('Edit reward');
  await until(() => !document.querySelector('.card-details').textContent.includes('Not activated'));
  ok(true, 'a reward can be marked activated');
  await page.click('button[aria-label="Remove ZZ Dining"]');
  await until(() => !document.querySelector('.card-details').textContent.includes('ZZ Dining'));
  ok(true, 'and removed');
  await page.click('.card-details button:has-text("Edit card")');
  await page.waitForSelector('form[aria-label="Edit card"]');
  await fill('Edit card', { name: 'ZZ Renamed' }); await save('Edit card');
  await until(() => document.querySelector('.record-title').textContent === 'ZZ Renamed' && document.querySelector('.page-cards').textContent.includes('ZZ Renamed'));
  ok((await text('.card-details dl')).includes('ZZ Card'), 'editing a card updates the panel and the list, and keeps its account');

  // ── credit score
  await page.goto(`http://localhost:${PORT}/index.html#/money/credit`);
  await page.waitForSelector('.page-credit .kpi');
  let k = await text('.page-credit .kpis');
  ok(/Latest score712Good/.test(k) && k.includes('+11') && k.includes('Not yet'), `latest, change and whether this month is in: ${k}`);
  await page.click('button:has-text("Log score")');
  await fill('Log this month’s score', { score_value: '900' }); await save('Log this month’s score');
  ok(!writes('credit_snapshots').length, 'a score over 850 is refused');
  await fill('Log this month’s score', { score_value: '745' }); await scan('score form'); await shot('5-score-form'); await save('Log this month’s score');
  await until(() => document.querySelector('.page-credit .kpis').textContent.includes('745'));
  const w = writes('credit_snapshots')[0].body;
  ok(w.source === 'Discover' && w.score_value === 745, `saved as a Discover score: ${JSON.stringify(w)}`);
  k = await text('.page-credit .kpis');
  ok(k.includes('Very good') && k.includes('+33') && k.includes('Logged'), `the page follows: ${k}`);
  await scan('credit score'); await shot('6-credit');
  await page.click('button:has-text("Log score")');
  await fill('Log this month’s score', { score_value: '700' }); await save('Log this month’s score');
  ok((await text('.page-credit .form-msg')).includes('already has a score (745)') && writes('credit_snapshots').length === 1, 'one score a month');

  // before the migration is applied
  delete fixtures.cards;
  await page.goto(`http://localhost:${PORT}/index.html#/money/cards`); await page.reload();
  await until(() => document.querySelector('.page-cards')?.textContent.includes('database update'));
  ok(await page.isDisabled('button:has-text("Add card")'), 'without the cards table the page says so');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); await shot('crash').catch(() => {}); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
