// Live weather layers (Samuel, Dec 31: TD-00203 "click live layers to see their data", TD-00202 "a detailed weather radar").
// Tapping the radar shows its value and scan time; a warning shows its fields and NWS text; a tap over a feature and the
// radar pages through both; the radar swaps to a newer scan without disappearing; turning layers off stops their requests.
// The NWS services are faked here, shaped like their real answers on Dec 31 (nothing real is asked).
//   node next/tests/live_layers_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures, makePNG } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };

const RADAR = 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer';
const WWA = 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/WWA/watch_warn_adv/MapServer';
const SNOW = 'https://mapservices.weather.noaa.gov/raster/rest/services/snow/NOHRSC_Snow_Analysis/MapServer';
const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_GeoColor/default/default/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png';
const ATTR = 'NOAA, National Weather Service';
const row = (id, key, label, kind, url, definition, extra = {}) => ({ id, key, label, folder: 'Weather', kind, url, spatial: true, sort: 2000 + id, hidden: false,
  min_zoom: null, max_zoom: null, feature_class: null, import_batch_id: null, notes: null, definition: { mode: 'tiles', layer_type: 'reference', attribution: ATTR, ...definition }, ...extra });
fixtures.layer_sources.push(
  row(1, 'ext_weather_radar', 'Weather radar, live', 'arcgis', RADAR, { refresh_s: 2 }),   // refresh fast so the test sees a newer scan
  row(2, 'ext_weather_warnings', 'Weather warnings, live', 'arcgis', WWA, {}),
  row(3, 'ext_snow_depth', 'Snow depth, daily', 'arcgis', SNOW, { layers: '3' }),
  row(4, 'ext_clouds', 'Clouds from space, live', 'xyz', GIBS, {}, { max_zoom: '6.5' }),
  { id: 950, key: 'gis_zzlots', label: 'ZZ Lots', folder: 'ZZ', kind: 'gis', spatial: true, sort: 1000, hidden: false, min_zoom: null, max_zoom: null, feature_class: 'parcels',
    definition: { geometry: 'polygon', title: 'addr', properties: [{ key: 'addr', label: 'Address' }], features: 1, layer_type: 'reference' }, notes: null, url: null, import_batch_id: null });
fixtures.gis_features.push({ id: 9501, layer_key: 'gis_zzlots', import_batch_id: null, global_id: '00000000-0000-4000-8000-000000009501',
  geojson: { type: 'Polygon', coordinates: [[[-70.8810, 42.5575], [-70.8790, 42.5575], [-70.8790, 42.5585], [-70.8810, 42.5585], [-70.8810, 42.5575]]] }, properties: { addr: 'ZZ 1 Cabot St' } });
const style = { color: '#2F80ED', symbol: 'circle', size: 1 };
fixtures.map_sets.push(
  { id: 851, code: 'MS-00851', kind: 'layer', name: 'Weather radar', feature_class: null, definition: { source: 'ext_weather_radar', where: [], style }, sort: 0 },
  { id: 852, code: 'MS-00852', kind: 'layer', name: 'Weather warnings', feature_class: null, definition: { source: 'ext_weather_warnings', where: [], style }, sort: 1 },
  { id: 853, code: 'MS-00853', kind: 'layer', name: 'Snow depth', feature_class: null, definition: { source: 'ext_snow_depth', where: [], style }, sort: 2 },
  { id: 854, code: 'MS-00854', kind: 'layer', name: 'Clouds', feature_class: null, definition: { source: 'ext_clouds', where: [], style }, sort: 3 },
  { id: 855, code: 'MS-00855', kind: 'layer', name: 'ZZ Lots', feature_class: 'parcels', definition: { source: 'gis_zzlots', where: [], style }, sort: 4 });

// ── the fake NWS, shaped like the real answers on Dec 31
const T0 = Date.now() - 6 * 60000;          // the mosaic's newest scan (ms), like idp_validtime
let kboxTime = new Date(Date.now() - 7 * 60000).toISOString().replace(/\.\d+Z$/, 'Z');   // KBOX's newest scan (the WMS time default)
const asked = [];
const png = makePNG([256, 256]);
const json = (r, body, type = 'application/json') => r.fulfill({ contentType: type, headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const fake = r => {
  const u = new URL(r.request().url());
  asked.push({ u, at: Date.now() });
  const p = u.pathname;
  if (p.endsWith('/ImageServer/query')) return json(r, { objectIdFieldName: 'objectid', fields: [{ name: 'objectid', type: 'esriFieldTypeOID' }, { name: 'idp_validtime', type: 'esriFieldTypeDate' }],
    features: [{ attributes: { objectid: 285552037, idp_validtime: T0 } }], exceededTransferLimit: true });
  if (p.endsWith('/ImageServer/getSamples')) return json(r, { samples: [{ location: { x: -7890000, y: 5243000, spatialReference: { wkid: 102100, latestWkid: 3857 } }, locationId: 0,
    value: '250 223 0 255', rasterId: 285552037, resolution: 1272.2157483977483, attributes: { idp_validtime: T0 } }] });   // 38 dBZ on the colour bar
  if (/\/(exportImage|export)$/.test(p)) return r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png });
  if (p.endsWith('/MapServer/1/query')) return json(r, { displayFieldName: 'cap_id', features: [{ attributes: { prod_type: 'Winter Storm Warning',
    onset: '2026-12-31T19:00:00-05:00', ends: '2027-01-01T13:00:00-05:00', expiration: '2027-01-01T13:00:00-05:00', issuance: '2026-12-31T11:11:00-05:00', wfo: 'KBOX',
    url: 'https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.zz.001.1', cap_id: 'urn:oid:2.49.0.1.840.0.zz.001.1' } }] });
  if (p.endsWith('/MapServer/identify')) return json(r, { results: [{ layerId: 3, layerName: 'Image', displayFieldName: '', attributes: { 'Service Pixel Value': '0.24',
    'Classify.Pixel Value': '0.240000', 'Classify.Class value': '3', objectid: '2099708', name: 'zz_ssmv11036tS__T0001_latest.grib2' } }] });
  if (p.endsWith('/MapServer/2/query')) return json(r, { displayFieldName: 'name', features: [{ attributes: { idp_validtime: 1798696800000 } }] });
  return r.fulfill({ status: 404 });
};
const fakeGeo = r => {
  const u = new URL(r.request().url());
  asked.push({ u, at: Date.now() });
  const req = u.searchParams.get('request');
  if (req === 'GetCapabilities') return r.fulfill({ contentType: 'text/xml', headers: { 'access-control-allow-origin': '*' }, body:
    `<?xml version="1.0"?><WMS_Capabilities version="1.3.0"><Capability><Layer><Layer queryable="1"><Name>kbox_sr_bref</Name><Dimension name="time" default="${kboxTime}" units="ISO8601" nearestValue="1">${kboxTime}</Dimension></Layer></Layer></Capability></WMS_Capabilities>` });
  if (req === 'GetMap') return r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png });
  if (req === 'GetFeatureInfo') return json(r, { type: 'FeatureCollection', features: [{ type: 'Feature', id: '', geometry: null,
    properties: { RED_BAND: 249, GREEN_BAND: 1, BLUE_BAND: 1, ALPHA_BAND: 255 } }], totalFeatures: 'unknown', numberReturned: 1, crs: null });   // 49 dBZ
  return r.fulfill({ status: 404 });
};

const server = await serve(8765);
const { browser, page, errors, context } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
await context.route('https://mapservices.weather.noaa.gov/**', fake);
await context.route('https://opengeo.ncep.noaa.gov/**', fakeGeo);
await context.route('https://api.weather.gov/**', r => json(r, { properties: { areaDesc: 'ZZ Eastern Essex; ZZ Suffolk', headline: 'Winter Storm Warning issued December 31 by NWS Boston MA',
  description: '* WHAT...Heavy snow. Total snow accumulations of 8 to 12 inches.\n\n* WHERE...ZZ Eastern Essex.', instruction: 'If you must travel, keep an extra flashlight.' } }, 'application/geo+json'));
await context.route('https://gibs.earthdata.nasa.gov/**', r => r.fulfill({ contentType: 'image/png', body: png }));
await context.addInitScript(() => localStorage.setItem('otto.next.view', JSON.stringify({ center: [-70.88, 42.558], zoom: 6 })));
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const radarLayers = () => page.evaluate(() => window.__ottoMap.getStyle().layers.filter(l => /^L-ms_851-raster-[ab]$/.test(l.id))
  .map(l => ({ id: l.id, vis: window.__ottoMap.getLayoutProperty(l.id, 'visibility'), op: window.__ottoMap.getPaintProperty(l.id, 'raster-opacity'),
    tiles: window.__ottoMap.getSource(l.source)?.tiles?.[0] || '' })));
const tap = async (lng, lat) => {
  const pt = await page.evaluate(([x, y]) => { const p = window.__ottoMap.project([x, y]); return { x: p.x, y: p.y }; }, [lng, lat]);
  const box = await page.locator('.maplibregl-canvas').first().boundingBox();
  await page.mouse.click(box.x + pt.x, box.y + pt.y);
  await page.waitForSelector('.feat-pop', { timeout: 5000 }).catch(() => {});
};
const closeLayers = async () => { const b = await page.$('#sideRail [aria-controls=layersPanel][aria-expanded=true]'); if (b) { await b.click(); await page.waitForTimeout(400); } };
const openLayers = async () => { const b = await page.$('#sideRail [aria-controls=layersPanel][aria-expanded=false]'); if (b) { await b.click(); await page.waitForTimeout(400); } };
const popText = () => page.textContent('.feat-pop').catch(() => '');
const waitPop = re => page.waitForFunction(r => new RegExp(r).test(document.querySelector('.feat-pop')?.textContent || ''), re.source, { timeout: 8000 }).catch(() => {});
const next = async () => { await page.click('.feat-pop [data-dir=next]'); await page.waitForTimeout(150); };

try {
  console.log(`Otto live layers test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded());
  await closeLayers();

  // ── zoomed out: the national mosaic, drawn at its newest scan time
  await page.waitForFunction(() => window.__ottoMap.getStyle().layers.some(l => /^L-ms_851-raster-[ab]$/.test(l.id)), null, { timeout: 8000 }).catch(() => {});
  let rl = await radarLayers();
  ok(rl.length === 1 && rl[0].tiles.includes('/exportImage') && rl[0].tiles.includes(`time=${T0}`), `zoomed out, the mosaic at its newest scan (${rl[0]?.tiles.slice(0, 90)})`);
  ok(asked.some(a => a.u.pathname.endsWith('/ImageServer/query') && a.u.searchParams.get('orderByFields') === 'idp_validtime DESC'), 'it asks the mosaic for its newest scan time');

  // tap with nothing else there: radar, warnings, snow and clouds each have a page
  await tap(...(await page.evaluate(() => { const c = window.__ottoMap.unproject([window.__ottoMap.getCanvas().clientWidth * 0.4, window.__ottoMap.getCanvas().clientHeight * 0.5]); return [c.lng, c.lat]; })));
  await waitPop(/dBZ/);
  let t = await popText();
  ok(/Moderate rain, or heavy snow/.test(t) && /38 dBZ/.test(t) && /Scan/.test(t) && /min ago/.test(t), `the radar's value, a plain word and the scan time: ${t.slice(0, 160)}`);
  ok(/National mosaic/.test(t), 'it says which radar picture it read');
  const gs = asked.find(a => a.u.pathname.endsWith('/getSamples'));
  ok(gs && gs.u.searchParams.get('time') === String(T0) && /"wkid":3857/.test(gs.u.searchParams.get('geometry')), 'the mosaic is sampled at the scan on screen (with its time)');
  ok(/1 of 4/.test(t), `radar, warnings, snow depth and clouds page together (${(t.match(/\d of \d/) || [''])[0]})`);
  await page.screenshot({ path: path.join(shots, `${tag}-live-radar.png`) });
  await scan('radar pop-up');
  await next(); await waitPop(/Winter Storm Warning/);
  t = await popText();
  ok(/Winter Storm Warning/.test(t) && /ZZ Eastern Essex/.test(t) && /Starts/.test(t) && /Ends/.test(t) && /NWS BOX/.test(t), `a warning shows its name, area, start, end and office: ${t.slice(0, 200)}`);
  const wq = asked.find(a => a.u.pathname.endsWith('/MapServer/1/query'));
  ok(wq && wq.u.searchParams.get('geometryType') === 'esriGeometryPoint' && wq.u.searchParams.get('inSR') === '4326', 'warnings are queried at the tapped spot');
  await page.click('.feat-pop .pop-text summary');
  ok(/Total snow accumulations of 8 to 12 inches/.test(await page.textContent('.feat-pop .pop-text')), 'the NWS text opens under the fields');
  await page.waitForTimeout(500);   // the map slides the taller pop-up into view
  const pr = await page.$eval('.feat-pop', e => e.getBoundingClientRect().top), hb = await page.$eval('.stage, #map', e => e.getBoundingClientRect().top);
  ok(pr >= hb - 1, `the opened pop-up stays below the header (${Math.round(pr)} ≥ ${Math.round(hb)})`);
  await page.screenshot({ path: path.join(shots, `${tag}-live-warning.png`) });
  await scan('warning pop-up');
  await next(); await waitPop(/in of snow/);
  t = await popText();
  ok(/9\.4 in of snow/.test(t) && /24 cm/.test(t) && /As of/.test(t), `snow depth at the spot (metres → inches): ${t.slice(0, 140)}`);
  await next(); t = await popText();
  ok(/None to show/.test(t), `clouds say plainly there are no values: ${t.slice(0, 120)}`);
  await page.click('.feat-pop .maplibregl-popup-close-button');

  // ── zoomed in near Boston: the KBOX super-resolution picture, swapped in without a gap
  const samples = [];
  const watch = setInterval(async () => { try { const l = await radarLayers(); samples.push(l.some(x => x.vis === 'visible' && x.op > 0)); } catch { /* navigation */ } }, 60);
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.8800, 42.5580], zoom: 15 }));
  await page.waitForFunction(() => window.__ottoMap.getStyle().layers.some(l => /^L-ms_851-raster-[ab]$/.test(l.id) && /kbox_sr_bref/.test(window.__ottoMap.getSource(l.source)?.tiles?.[0] || '')
    && window.__ottoMap.getPaintProperty(l.id, 'raster-opacity') > 0), null, { timeout: 10000 }).catch(() => {});
  rl = await radarLayers();
  const kb = rl.find(l => /kbox_sr_bref/.test(l.tiles));
  ok(kb && kb.tiles.startsWith('https://opengeo.ncep.noaa.gov/geoserver/kbox/kbox_sr_bref/ows') && kb.tiles.includes('srs=EPSG%3A3857') && kb.tiles.includes(`time=${encodeURIComponent(new Date(kboxTime).toISOString())}`),
    `zoomed in, the Boston radar's detail at its newest scan (${kb?.tiles.slice(0, 120)})`);
  ok(rl.length === 1, `the mosaic picture was taken away once the detail one loaded (${rl.length} radar layers)`);
  await page.waitForFunction(() => /Boston radar \(KBOX\)/.test(document.querySelector('.layer-sub, .lg-note')?.textContent || document.body.textContent), null, { timeout: 4000 }).catch(() => {});

  // a newer scan: swapped in without the radar disappearing
  const before = kb?.tiles;
  kboxTime = new Date(Date.now() - 1 * 60000).toISOString().replace(/\.\d+Z$/, 'Z');
  await page.waitForFunction(old => window.__ottoMap.getStyle().layers.some(l => /^L-ms_851-raster-[ab]$/.test(l.id) && (window.__ottoMap.getSource(l.source)?.tiles?.[0] || '') !== old
    && window.__ottoMap.getPaintProperty(l.id, 'raster-opacity') > 0) && window.__ottoMap.getStyle().layers.filter(l => /^L-ms_851-raster-[ab]$/.test(l.id)).length === 1, before, { timeout: 12000 }).catch(() => {});
  rl = await radarLayers();
  ok(rl.length === 1 && rl[0].tiles.includes(`time=${encodeURIComponent(new Date(kboxTime).toISOString())}`), 'the newer scan replaced the old one');
  clearInterval(watch);
  const firstShown = samples.indexOf(true);
  ok(firstShown >= 0 && samples.slice(firstShown).every(Boolean), `the radar never went blank while it changed (${samples.length} looks, ${samples.slice(firstShown).filter(x => !x).length} blank)`);

  // the scan time is shown small: the layer row and the legend
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await openLayers();
  await page.waitForSelector('#layersPanel .layer-row[data-layer="ms_851"]');
  await page.waitForFunction(() => /Boston radar \(KBOX\) · scan/.test(document.querySelector('#layersPanel .layer-row[data-layer="ms_851"] .layer-sub')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
  const sub = await page.textContent('#layersPanel .layer-row[data-layer="ms_851"] .layer-sub').catch(() => '');
  ok(/Boston radar \(KBOX\) · scan \d/.test(sub), `the layer row shows the radar and scan time: ${sub}`);
  await page.$eval('#layersPanel .layer-row[data-layer="ms_851"]', e => e.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(shots, `${tag}-live-layer-row.png`) });
  await scan('layers panel with the radar');
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded());
  await closeLayers();
  await page.click('.map-tool[aria-controls=legendPanel]');
  await page.waitForSelector('#legendPanel .lg-note', { timeout: 8000 }).catch(() => {});
  ok(/scan \d/.test(await page.textContent('#legendPanel .lg-note').catch(() => '')), 'the legend shows the scan time');
  await page.click('.map-tool[aria-controls=legendPanel]');

  // ── a tap over a lot and the radar: both show, the lot first
  await page.waitForFunction(() => (window.__ottoMap.getSource('L-ms_855')?.serialize?.().data?.features || []).length === 1, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(400);
  await tap(-70.8800, 42.5580);
  await waitPop(/ZZ Lots/);
  t = await popText();
  ok(/ZZ Lots/.test(t) && /1 of 4/.test(t), `the lot first, then radar, warnings and snow depth (${(t.match(/\d of \d/) || [''])[0]}): ${t.slice(0, 80)}`);
  await next(); await waitPop(/dBZ/);
  t = await popText();
  ok(/Heavy rain/.test(t) && /49 dBZ/.test(t) && /Boston \(KBOX\), about 150 m detail/.test(t), `paging on: the radar's own value at the spot: ${t.slice(0, 160)}`);
  const fi = asked.find(a => a.u.searchParams.get('request') === 'GetFeatureInfo');
  ok(fi && fi.u.searchParams.get('info_format') === 'application/json' && fi.u.searchParams.get('time') === new Date(kboxTime).toISOString(), 'the detail radar is read at the scan on screen');
  await page.screenshot({ path: path.join(shots, `${tag}-live-parcel-radar.png`) });
  await scan('lot + radar pop-up');
  await page.click('.feat-pop .maplibregl-popup-close-button');

  // ── turning the layers off: no more requests to the weather services
  await page.goto('http://localhost:8765/index.html#/map/layers');
  await openLayers();
  await page.waitForSelector('#layersPanel .layer-row[data-layer="ms_851"]');
  for (const k of ['ms_851', 'ms_852', 'ms_853', 'ms_854']) await page.uncheck(`#layersPanel .layer-row[data-layer="${k}"] input[type=checkbox]`);
  await page.waitForTimeout(800);
  const mark = Date.now();
  await page.waitForTimeout(5000);   // more than twice the radar's 2 s refresh
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForFunction(() => window.__ottoMap?.isStyleLoaded());
  await closeLayers();
  await page.waitForTimeout(600);
  await tap(-70.8800, 42.5580);
  await waitPop(/ZZ Lots/);
  t = await popText();
  ok(/ZZ Lots/.test(t) && !/\d of \d/.test(t), `with them off, a tap shows only the lot: ${t.slice(0, 100)}`);
  await page.waitForTimeout(2500);
  const after = asked.filter(a => a.at > mark);
  ok(after.length === 0, `no weather requests once the layers are off (${after.length}: ${after.slice(0, 3).map(a => a.u.pathname + '?' + (a.u.searchParams.get('request') || '')).join(', ')})`);
  ok(!errors.filter(e => !/404|Failed to load resource/.test(e)).length, `no page errors ${errors.join(' | ').slice(0, 300)}`);
} catch (e) { ok(false, `crashed: ${e.message}`); }
console.log(failures ? `${failures} failed` : 'all passed');
await browser.close(); server.close();
process.exit(failures ? 1 : 0);
