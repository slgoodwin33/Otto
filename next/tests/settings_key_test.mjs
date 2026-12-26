// Admin › Settings › Google Maps key (Dec 26): typed in, kept in app_settings (never in the repo); a wrong-looking key is
// refused; only its last 4 characters are shown; clearing keeps the row (value null).
//   node next/tests/settings_key_test.mjs     (WIDE=1 for desktop)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const KEY = 'AIzaZZtestkeyZZ0123456789abcdefghijk';   // made up

try {
  console.log(`Otto settings key test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/admin/settings');
  await page.waitForSelector('#gm-key');
  ok((await page.textContent('#gmHead + p + p')).includes('Not set'), 'says when no key is saved');
  await page.fill('#gm-key', 'hello');
  await page.click('#gm-key ~ button[type=submit]');
  ok((await page.textContent('section:has(#gmHead) .form-msg')).includes('AIza'), 'a wrong-looking key is refused');
  await page.fill('#gm-key', KEY);
  await page.click('#gm-key ~ button[type=submit]');
  await page.waitForFunction(() => /ends in/.test(document.querySelector('#gmHead + p + p')?.textContent || ''));
  ok(fixtures.app_settings.find(r => r.key === 'google_maps_key')?.value === KEY, 'saved to app_settings');
  ok(!(await page.content()).includes(KEY), 'the page shows only its last 4 characters');
  const v = await axe(page); if (v) ok(v.length === 0, `axe settings: ${v.length ? JSON.stringify(v) : 'no violations'}`);
  await page.screenshot({ path: path.join(shots, `${tag}-settings-key.png`), fullPage: true });
  page.once('dialog', d => d.accept());
  await page.click('button:has-text("Clear the key")');
  await page.waitForFunction(() => /Not set/.test(document.querySelector('#gmHead + p + p')?.textContent || ''));
  ok(fixtures.app_settings.length === 1 && fixtures.app_settings[0].value === null && !calls.some(c => c.method === 'DELETE'), 'clearing keeps the row, with no value');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
