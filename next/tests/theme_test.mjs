// Design tokens (css/tokens.css): Settings › Appearance picks Match device / Light / Dark and one of six accents;
// the choice is saved, applied before first paint, and every screen passes axe in light and dark.
//   node next/tests/theme_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-theme-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const css = v => page.evaluate(v => getComputedStyle(document.documentElement).getPropertyValue(v).trim(), v);
const attrs = () => page.evaluate(() => ({ theme: document.documentElement.dataset.theme || null, accent: document.documentElement.dataset.accent }));

try {
  console.log(`Otto theme test (${tag})`);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('http://localhost:8765/index.html#/admin/settings');
  await page.waitForSelector('.appearance [role=radiogroup]');
  let a = await attrs();
  ok(a.theme === null && a.accent === 'blue', `defaults: follow the device, blue accent ${JSON.stringify(a)}`);
  ok(await css('--accent') === '#2563EB' && await css('--bg-page') === '#F5F6F8', 'light device → light tokens');
  await page.emulateMedia({ colorScheme: 'dark' });
  ok(await css('--bg-page') === '#0E1013' && await css('--accent') === '#6FA8FF', 'dark device → dark tokens (Match device)');
  await scan('settings-dark-device');
  await page.emulateMedia({ colorScheme: 'dark' });

  await page.click('.appearance button:has-text("Light")');
  a = await attrs(); ok(a.theme === 'light' && await css('--bg-page') === '#F5F6F8', 'Light overrides a dark device');
  await page.click('.appearance button:has-text("Teal")');
  ok((await attrs()).accent === 'teal' && await css('--accent') === '#0F766E', 'Teal accent (light value)');
  ok(await page.getAttribute('.appearance button:has-text("Teal")', 'aria-checked') === 'true', 'the picked accent is checked');
  await scan('settings-light-teal');
  await shot('1-settings-light');
  await page.click('.appearance button:has-text("Dark")');
  ok(await css('--accent') === '#3CC7B8', 'Dark + teal uses the dark accent value');
  await page.reload();
  await page.waitForSelector('.appearance');
  a = await attrs(); ok(a.theme === 'dark' && a.accent === 'teal', `remembered after reload ${JSON.stringify(a)}`);
  ok(await page.evaluate(() => document.querySelector('meta[name=theme-color]').content) === '#15181D', 'status bar colour follows the theme');
  await scan('settings-dark');
  await shot('2-settings-dark');

  // every accent passes in both themes on a busy screen
  for (const theme of ['Light', 'Dark']) {
    await page.goto('http://localhost:8765/index.html#/admin/settings');
    await page.waitForSelector('.appearance');
    await page.click(`.appearance button:has-text("${theme}")`);
    for (const acc of ['Blue', 'Teal', 'Green', 'Amber', 'Violet', 'Rose']) {
      await page.goto('http://localhost:8765/index.html#/admin/settings');
      await page.waitForSelector('.appearance');
      await page.click(`.appearance button:has-text("${acc}")`);
      await page.goto('http://localhost:8765/index.html#/money/overview');
      await page.waitForTimeout(700);
      await scan(`money ${theme.toLowerCase()} ${acc.toLowerCase()}`);
    }
    await page.goto('http://localhost:8765/index.html#/map/layers');
    await page.waitForTimeout(800);
    await scan(`map ${theme.toLowerCase()}`);
    await shot(`3-map-${theme.toLowerCase()}`);
    await page.goto('http://localhost:8765/index.html#/money/overview');
    await page.waitForTimeout(800);
    await shot(`4-money-${theme.toLowerCase()}`);
  }
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, 'crashed: ' + e.message.split('\n')[0]); await shot('crash').catch(() => {}); }
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
