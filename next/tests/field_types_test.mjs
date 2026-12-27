// Photo and location field types (Samuel, Dec 26: "I should have field types"): a photo field shows its picture and
// adds / changes it (private bucket closet, old ones kept); a location field takes "lat, lng" or "Here" and shows on the map.
//   node next/tests/field_types_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors, context } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
await context.grantPermissions(['geolocation']);
await context.setGeolocation({ latitude: 42.5584, longitude: -70.8801 });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };

// Furniture gets two fields, defined once in `fields`, placed by its layout
const base = { unit: null, digits: null, options: {}, hidden: false, scope: 'asset_class', entity: null, asset_class_id: 2, asset_type_id: null, activity_id: null, help: null };
fixtures.fields.push({ id: 90, key: 'asset.attributes.zz_receipt', label: 'ZZ Receipt', type: 'photo', sort: 90, ...base },
  { id: 91, key: 'asset.attributes.zz_spot', label: 'ZZ Where it was bought', type: 'location', sort: 91, ...base });
const furniture = fixtures.asset_classes.find(c => c.id === 2);
furniture.layout.sections.push({ title: 'ZZ Proof', fields: [{ path: 'asset.attributes.zz_receipt' }, { path: 'asset.attributes.zz_spot' }] });
const asset = () => fixtures.assets.find(a => a.asset_class === 'Furniture' || a.id === fixtures.v_asset_inventory.find(v => v.asset_class === 'Furniture')?.id);
const id = fixtures.v_asset_inventory.find(v => v.asset_class === 'Furniture').id;

try {
  console.log(`Otto field types test (${tag})`);
  await page.goto(`http://localhost:8765/index.html#/assets/all/asset:${id}`);
  const sec = '.lv-section:has(dt:text-is("ZZ Receipt"))';
  const css = '.lv-section.zz-proof';
  await page.waitForSelector(sec);
  await page.$eval(sec, el => el.classList.add('zz-proof'));
  ok((await page.textContent(sec)).includes('Add photo'), 'an empty photo field offers Add photo');

  // photo: pick a file → shrunk JPEG in closet, the path saved in the field
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles(`${sec} input[type=file]`, { name: 'zz_receipt.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(s => !!document.querySelector(`${s} img.lv-photo`), css, { timeout: 8000 }).catch(() => {});
  const up = calls.find(c => c.method === 'POST' && /\/storage\/v1\/object\/closet\/assets\/\d+\/attributes-zz_receipt-\d+\.jpg$/.test(c.path));
  ok(!!up, `the photo is uploaded to the private closet bucket: ${up?.path}`);
  const a1 = fixtures.assets.find(a => a.id === id);
  ok(/^assets\/\d+\/attributes-zz_receipt-\d+\.jpg$/.test(a1?.attributes?.zz_receipt || ''), `the field holds the photo's path: ${a1?.attributes?.zz_receipt}`);
  ok(await page.$eval(`${sec} img.lv-photo`, i => i.alt) === 'ZZ Receipt' && (await page.textContent(sec)).includes('Change photo'), 'its picture shows, with Change photo');

  // location: typed
  await page.click(`${sec} button[aria-label="ZZ Where it was bought: edit"]`);
  await page.fill(`${sec} .ip-edit input`, '42.5, nowhere');
  await page.keyboard.press('Enter');
  ok((await page.textContent(`${sec} .ip-msg`)).includes('latitude, longitude'), 'a place that isn\'t latitude, longitude is refused, saying how');
  await page.fill(`${sec} .ip-edit input`, '42.55612, -70.87734');
  await page.keyboard.press('Enter');
  await page.waitForFunction(s => !document.querySelector(`${s} .ip-edit`), css);
  ok(JSON.stringify(fixtures.assets.find(a => a.id === id).attributes.zz_spot) === '{"lat":42.55612,"lng":-70.87734}', 'saved as { lat, lng }');
  ok((await page.textContent(sec)).includes('42.55612, -70.87734'), 'shown as latitude, longitude');
  // location: Here
  await page.click(`${sec} button[aria-label="Set ZZ Where it was bought to where I am"]`);
  await page.waitForFunction(s => /42\.55840, -70\.88010/.test(document.querySelector(s)?.textContent || ''), css, { timeout: 8000 }).catch(() => {});
  ok(fixtures.assets.find(a => a.id === id).attributes.zz_spot?.lat === 42.5584, 'Here saves where the phone is');
  ok(!!(await page.$(`${sec} a[aria-label="Show ZZ Where it was bought on the map"]`)), 'a Map button shows it on the map');
  ok(fixtures.assets.find(a => a.id === id).attributes.zz_receipt === a1.attributes.zz_receipt, 'saving the location keeps the photo');
  await scan('field-types');
  await page.screenshot({ path: path.join(shots, `${tag}-field-types.png`) });

  // the section form leaves the photo alone
  await page.click(`${sec} button[aria-label="Edit ZZ Proof"]`);
  ok((await page.textContent('.lv-form')).includes('with its button in the panel'), 'the section form says the photo changes with its button');
  await page.click('.lv-form button[type=submit]');
  await page.waitForTimeout(400);
  ok(fixtures.assets.find(a => a.id === id).attributes.zz_receipt === a1.attributes.zz_receipt, 'saving the form keeps the photo');

  // Structure offers both types
  await page.goto('http://localhost:8765/index.html#/admin/structure');
  await page.waitForSelector('.st-row');
  await page.click('.st-row >> nth=0');
  await page.waitForSelector('.st-edit select[id$="-type"]');
  const opts = await page.$$eval('.st-edit select[id$="-type"] option', o => o.map(x => x.textContent));
  ok(opts.includes('Photo') && opts.includes('Location (on the map)'), 'Structure offers Photo and Location');
  ok(!calls.some(c => c.method === 'DELETE'), 'nothing deleted');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) { ok(false, `crashed: ${e.message.split('\n')[0]}`); }
console.log(failures ? `${failures} failed` : 'all passed');
await browser.close(); server.close();
process.exit(failures ? 1 : 0);
