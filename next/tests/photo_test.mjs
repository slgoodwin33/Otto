// Asset photos (Samuel, Dec 25): the whole photo shows in the record panel, tall or wide (a fixed banner cropped the car out);
// tap opens it full screen; History says "Photo changed" instead of "Attributes — → —".
//   node next/tests/photo_test.mjs     (WIDE=1 for desktop; IPAD=1 for iPad size)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures } from './harness.mjs';

const WIDE = process.env.WIDE === '1', IPAD = process.env.IPAD === '1';
const tag = IPAD ? 'ipad' : WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const size = IPAD ? { viewport: { width: 820, height: 1180 }, mobile: true } : WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {};
const { browser, page, errors } = await launch({ signedIn: true, ...size });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-photo-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };

// the share of the photo's height that shows (1 = none cropped), and whether its bottom is visible
const visible = () => page.$eval('.record-hero img', img => {
  const r = img.getBoundingClientRect(), shownRatio = r.width / r.height, natRatio = img.naturalWidth / img.naturalHeight;
  return { h: Math.round(r.height), fit: getComputedStyle(img).objectFit, whole: getComputedStyle(img).objectFit === 'contain' || Math.abs(shownRatio - natRatio) < 0.02 };
});

try {
  console.log(`Otto asset photo test (${tag})`);
  const PATH = 'assets/3/photo-1798229059100.jpg';
  for (const t of ['v_asset_inventory', 'assets']) { const a = fixtures[t].find(r => r.id === 3); a.attributes = { ...(a.attributes || {}), photo_path: PATH }; }
  fixtures.change_log.push({ id: 2, table_name: 'assets', row_id: 3, action: 'update', changed_at: '2026-12-25T20:04:00Z',
    changes: { attributes: [{ body_wood: 'Alder', photo_path: 'assets/3/photo-1.jpg' }, { body_wood: 'Alder', photo_path: PATH }] } });

  // a tall (portrait) photo: all of it shows, the subject at the bottom included
  fixtures.photoSize = [600, 900];
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:3');
  await page.waitForFunction(() => document.querySelector('.record-hero img')?.complete && document.querySelector('.record-hero img').naturalWidth > 0);
  let v = await visible();
  ok(v.whole, `a tall photo shows whole, not cropped (object-fit ${v.fit}, ${v.h}px tall)`);
  ok(v.h > 190, `the photo area is taller than the old 190px banner for a tall photo: ${v.h}px`);
  await page.waitForTimeout(500);
  await scan('photo');
  await shot('1-tall');

  // tap: full screen
  await page.click('.hero-photo');
  await page.waitForSelector('dialog.photo-full[open] img');
  const full = await page.$eval('dialog.photo-full img', i => { const r = i.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  ok(full.h > v.h, `tapping the photo opens it full screen (${Math.round(full.w)}×${Math.round(full.h)})`);
  await scan('photo-full');
  await shot('2-full');
  await page.click('dialog.photo-full .photo-close');
  await page.waitForFunction(() => !document.querySelector('dialog.photo-full'));
  ok(true, 'Close shuts it');

  // History: "Photo changed", not "Attributes — → —"
  await page.click('.record-panel [role=tab]:has-text("History")');
  await page.waitForSelector('ul.history');
  const hist = await page.textContent('ul.history');
  ok(hist.includes('Photo changed') && !/Attributes\s*—\s*→\s*—/.test(hist), `History says "Photo changed": ${hist.replace(/\s+/g, ' ').slice(0, 140)}`);
  await shot('3-history');

  // a wide (landscape) photo shows whole too
  fixtures.photoSize = [1200, 600];
  await page.goto('http://localhost:8765/index.html#/assets/all');
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:3');
  await page.waitForFunction(() => document.querySelector('.record-hero img')?.naturalWidth === 1200);
  v = await visible();
  ok(v.whole, `a wide photo shows whole too (${v.h}px tall)`);
  await shot('4-wide');

  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
