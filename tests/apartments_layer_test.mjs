// .121 Apartment listings layer: import / refresh a GeoJSON file, toggle the layer, tap a point for its details.
//   node tests/apartments_layer_test.mjs        (WIDE=1 for iPad landscape)
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const wide = !!process.env.WIDE, tag = wide ? 'ipad' : 'phone';
let fails = 0; const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if(!c) fails++; };
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
fx.apartment_listings = [];
const T = await launch({ fixtures: fx, viewport: wide ? { width: 1180, height: 820 } : null, mobile: !wide });
const { page } = T;
const gj = { type: 'FeatureCollection', features: [
  { type: 'Feature', id: 'zz-101', geometry: { type: 'Point', coordinates: [-70.8801, 42.5590] },
    properties: { title: 'ZZ Cabot St studio', address: '1 ZZ Cabot St, Beverly, MA', price: '$1,850/mo', room_type: 'Studio', available_date: '2027-02-01', url: 'https://www.example.com/listing/101', beds: 0, baths: 1 } },
  { type: 'Feature', geometry: { type: 'Point', coordinates: [-70.89, 42.55] },
    properties: { name: 'ZZ Room near the common', rent_cents: 120000, type: 'Room in shared apartment', available: 'now', link: 'https://rooms.example.org/zz-2', source: 'ZZ Rooms' } },
  { type: 'Feature', id: 'zz-101', geometry: { type: 'Point', coordinates: [-70.8801, 42.5590] }, properties: { title: 'dup' } },
  { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-70.88, 42.55], [-70.87, 42.56]] }, properties: {} } ] };

await page.evaluate(() => { try{ localStorage.removeItem('otto.world.layers'); }catch(e){} navigateTo('#/map'); });
await page.waitForFunction(() => WORLD.ready && WORLD.data && WORLD.assets, null, { timeout: 30000 }); await page.waitForTimeout(1000);
if(!wide){ await page.click('.w-laybtn'); await page.waitForTimeout(400); }
await page.click('[data-wgrp="places"]'); await page.waitForTimeout(200);
ok((await page.textContent('#wg-places')).includes('Apartment listings'), 'layer panel has "Apartment listings"');
await page.click('#wg-places [data-apt-import]');
await page.waitForSelector('dialog.mdl-dialog[open]');
await page.setInputFiles('dialog.mdl-dialog input[type=file]', { name: 'apartment-listings.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(JSON.stringify(gj)) });
await page.waitForFunction(() => /ready/.test(document.querySelector('dialog.mdl-dialog .mdl-status')?.textContent || ''));
const st = await page.textContent('dialog.mdl-dialog .mdl-status');
ok(/^2 listings ready · 2 skipped/.test(st), `preview: ${st}`);
const axe1 = await T.axe('dialog.mdl-dialog'); ok(!axe1.length, `import dialog axe: ${JSON.stringify(axe1)}`);
await T.shot(`apts_${tag}_import`);
await page.click('dialog.mdl-dialog button[type=submit]');
await page.waitForSelector('dialog.mdl-dialog', { state: 'detached', timeout: 8000 });
const w = T.writes.find(x => x.table === 'apartment_listings');
ok(w && w.method === 'POST' && /on_conflict=import_key/.test(w.query), `upsert on import_key: ${w?.query}`);
const [a, b] = w.body;
ok(a.import_key === 'id:zz-101' && a.rent_cents === 185000 && a.room_type === 'Studio' && a.available_on === '2027-02-01' && a.source === 'example.com' && a.lat === 42.559 && a.lon === -70.8801, `row 1 mapped: ${JSON.stringify(a)}`);
ok(b.import_key === 'url:https://rooms.example.org/zz-2' && b.rent_cents === 120000 && b.room_type === 'Room in shared apartment' && b.source === 'ZZ Rooms' && !!b.available_on, `row 2 mapped: ${JSON.stringify(b)}`);
ok(!('status' in a) && !('pros' in a) && !('notes' in a), 'his own status, pros, cons and notes are not sent');

// The imported rows come back from the database → points on the map → tap → details
fx.apartment_listings = w.body.map((r, i) => ({ id: 70 + i, status: 'saved', pros: null, cons: null, commute_work_min: null, notes: null, ...r }));
await page.evaluate(async () => { WORLD.life = null; await worldLoadLife(); worldRenderLife(); });
await page.waitForTimeout(400);
const n = await page.$$eval('.w-life.apartment', e => e.length);
ok(n === 2, `2 listing points on the map (${n})`);
await page.evaluate(() => document.querySelector('.w-life.apartment').click());
await page.waitForTimeout(500);
const card = await page.evaluate(() => (document.querySelector('.w-card.open, .w-card:not([hidden]), #wCard') || document.body).innerText);
ok(/\$1,850/.test(card) && /Studio/.test(card) && /room type/i.test(card) && /available/i.test(card) && /example\.com/.test(card) && /Location/.test(card), 'card shows price, room type, available date, location and source');
const link = await page.$eval('a[href="https://www.example.com/listing/101"]', e => e.target + ' ' + e.rel).catch(() => null);
ok(link === '_blank noopener', 'source link opens the listing in a new tab');
await T.shot(`apts_${tag}_card`);
// toggle off
await page.evaluate(() => { WORLD.prefs.apts = false; worldRenderLife(); });
ok((await page.$$eval('.w-life.apartment', e => e.length)) === 0, 'toggling the layer off hides the points');

console.log('errors:', T.errors.length ? JSON.stringify(T.errors.slice(0, 5)) : 'none');
if(T.errors.length) fails++;
await T.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
