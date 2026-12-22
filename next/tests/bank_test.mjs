// Banks (Plaid) on Money › Accounts: list with sync state, Connect a bank, Reconnect, Sync now, the OAuth return
// (?oauth_state_id=…). Plus sign-in: Forgot password emails a link; the link sets a new password.
//   node next/tests/bank_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const size = WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {};
const server = await serve(8765);
const fn = name => calls.filter(c => c.path === `/functions/v1/${name}`);
const toastHas = (page, t) => page.waitForFunction(t => document.getElementById('toast')?.textContent.includes(t), t, { timeout: 5000 });

{ // ── signed in: the bank card
  const { browser, page, errors } = await launch({ signedIn: true, ...size });
  const shot = name => page.screenshot({ path: path.join(shots, `${tag}-bank-${name}.png`) });
  const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
  try {
    console.log(`Otto bank test (${tag})`);
    await page.goto('http://localhost:8765/index.html#/money/accounts');
    await page.waitForSelector('.bank-row');
    const rows = await page.$$eval('.bank-row', r => r.map(x => x.textContent));
    ok(rows.length === 2 && /ZZ Mascoma.*Synced 5 min ago/.test(rows[0]) && /ZZ Discover.*Needs you to log in again/.test(rows[1]), `banks listed with their state: ${rows.join(' | ')}`);
    ok(await page.isVisible('.bank-card button:has-text("Sync now")'), 'Sync now shows when a bank is linked');
    await scan('accounts with banks');
    await shot('1-accounts');

    await page.click('.bank-card button:has-text("Connect a bank")');
    await toastHas(page, 'Connected. 3 transactions pulled in.');
    ok(fn('plaid-link-token').at(-1)?.body && !fn('plaid-link-token').at(-1).body.item_id, 'Connect asks for a new link token');
    const ex = fn('plaid-exchange').at(-1)?.body;
    ok(ex?.public_token === 'public-zz' && ex.institution_name === 'ZZ New Bank', `public token exchanged: ${JSON.stringify(ex)}`);
    await page.waitForFunction(() => document.querySelectorAll('.bank-row').length === 3);
    ok(true, 'the new bank appears in the list');
    ok(await page.evaluate(() => localStorage.getItem('otto.next.plaidPending')) === null, 'pending link cleared after success');

    await page.click('button[aria-label="Reconnect ZZ Discover"]');
    await toastHas(page, 'Reconnected');
    ok(fn('plaid-link-token').at(-1)?.body.item_id === 'zz-item-2', 'Reconnect opens Plaid in update mode for that bank');
    ok(fn('plaid-sync').length >= 1, 'a reconnect syncs right after');

    await page.click('.bank-card button:has-text("Sync now")');
    await page.waitForFunction(() => document.querySelector('.bank-status')?.textContent.includes('2 new transactions'));
    ok(true, 'Sync now reports new transactions');
    await shot('2-after-sync');

    // OAuth return: a bank sent him back with ?oauth_state_id=…
    await page.evaluate(() => localStorage.setItem('otto.next.plaidPending', JSON.stringify({ token: 'link-new', itemId: null, at: Date.now() })));
    const before = fn('plaid-exchange').length;
    await page.goto('http://localhost:8765/index.html?oauth_state_id=zz-state#/money/accounts');
    await page.waitForFunction(() => window.__plaidLog?.length > 0);
    const log = await page.evaluate(() => window.__plaidLog[0]);
    ok(log.token === 'link-new' && log.redirect.includes('oauth_state_id=zz-state'), `OAuth return resumes Plaid with the saved token: ${JSON.stringify(log)}`);
    await page.waitForFunction(n => true, before);
    await toastHas(page, 'Connected');
    ok(fn('plaid-exchange').length === before + 1, 'and finishes the connection');
    ok(!(await page.evaluate(() => location.search)), 'the oauth query is cleaned from the address');
    ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  } catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); await shot('crash').catch(() => {}); }
  await browser.close();
}

{ // ── signed out: forgot password + the reset link
  const { browser, page, errors } = await launch(size);
  const shot = name => page.screenshot({ path: path.join(shots, `${tag}-bank-${name}.png`) });
  const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
  try {
    await page.goto('http://localhost:8765/index.html');
    await page.waitForSelector('.signin-card');
    ok(!(await page.isVisible('text=Create the account')), 'no sign-up on the sign-in screen (one user)');
    await page.click('.signin-card button:has-text("Forgot password?")');
    ok(!(await page.isVisible('#si-pass')), 'Forgot password hides the password field');
    await page.fill('#si-email', 'zz-test@example.com');
    await page.click('.signin-card button:has-text("Email me a link")');
    await page.waitForSelector('.form-msg:has-text("reset link is on its way")');
    const rec = calls.find(c => c.path === '/auth/v1/recover');
    ok(rec?.body.email === 'zz-test@example.com' && rec.query.redirect_to === 'http://localhost:8765/index.html', `reset email asked for, back to this page: ${JSON.stringify(rec?.query)}`);
    await scan('forgot');
    await shot('3-forgot');

    await page.goto('about:blank');   // the email link opens a fresh page
    await page.goto(`http://localhost:8765/index.html#access_token=zz-recovery&refresh_token=r2&expires_in=3600&token_type=bearer&type=recovery`);
    await page.waitForSelector('.signin-card h1:has-text("Choose a new password")');
    ok(!(await page.evaluate(() => location.hash.includes('access_token'))), 'the token is removed from the address');
    await page.fill('#np-1', 'zz-new-pass-1'); await page.fill('#np-2', 'zz-different');
    await page.click('.signin-card button[type=submit]');
    await page.waitForSelector('.form-msg:has-text("don\'t match")');
    ok(true, 'mismatched passwords are caught');
    await page.fill('#np-2', 'zz-new-pass-1');
    await scan('new password');
    await shot('4-new-password');
    await page.click('.signin-card button[type=submit]');
    await toastHas(page, 'New password saved');
    const put = calls.find(c => c.method === 'PUT' && c.path === '/auth/v1/user');
    ok(put?.body.password === 'zz-new-pass-1', 'new password saved with the recovery session');
    ok(await page.isHidden('#signin'), 'then he is in');
    ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  } catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); await shot('crash2').catch(() => {}); }
  await browser.close();
}
server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
