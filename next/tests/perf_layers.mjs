// Speed check (Samuel, Dec 28: "load well at any zoom … a ton of features and layers at once and zoom quickly").
// Not part of run.mjs: it times things. 34,442 lots like the real Parcels (9 points, ~280 bytes of fields each) plus 20 more
// layers (points, lines, polygons), at iPhone size. Prints the first load, a load from the phone's cache, and zooming 10 ↔ 18.
//   node next/tests/perf_layers.mjs            MODE=view to time a layer read by view (the old way for big layers)
// The fake API answers on this machine, so the times leave out the phone network: the bytes it would download are printed.
import { serve, launch, fixtures, calls } from './harness.mjs';

const MODE = process.env.MODE || 'whole', N = Number(process.env.N || 34442);
const KEY = 'gis_zzperf';
const fields = ['map_par_id', 'loc_id', 'site_addr', 'town', 'owner_city', 'use_code', 'lot_size', 'bldg_val', 'land_val', 'fy'];
fixtures.layer_sources.push({ id: 950, key: KEY, label: 'ZZ Parcels', folder: 'ZZ', kind: 'gis', spatial: true, sort: 1000, hidden: false,
  min_zoom: MODE === 'view' ? 13 : null, max_zoom: null, feature_class: 'parcels',
  definition: { geometry: 'polygon', title: 'site_addr', properties: fields.map(k => ({ key: k, label: k })), features: N, by_view: MODE === 'view' }, notes: null, created_at: '2026-12-28T12:00:00Z' });
const lot = (cx, cy, r) => { const c = []; for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; c.push([+(cx + Math.cos(a) * r * 1.3).toFixed(6), +(cy + Math.sin(a) * r).toFixed(6)]); } c.push(c[0]); return { type: 'Polygon', coordinates: [c] }; };
const side = Math.ceil(Math.sqrt(N));
for (let i = 0; i < N; i++) {
  const x = -70.95 + (i % side) * 0.00055, y = 42.50 + Math.floor(i / side) * 0.0004;
  fixtures.gis_features.push({ id: 100000 + i, layer_key: KEY, import_batch_id: null, global_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, geojson: lot(x, y, 0.00018),
    properties: { map_par_id: `${i % 99}-${i}`, loc_id: `F_${800000 + i}_${2900000 + i}`, site_addr: `ZZ ${i % 300} Lot Street`, town: 'BEVERLY', owner_city: 'BEVERLY', use_code: '101', lot_size: 0.21, bldg_val: 312000 + i, land_val: 228000, fy: 2026 } });
}
// 20 more layers: 8 point layers of 400, 6 line layers of 150, 6 polygon layers of 200
const more = [];
for (let j = 0; j < 20; j++) {
  const key = `gis_zzmore${j}`, kind = j < 8 ? 'point' : j < 14 ? 'line' : 'polygon', n = kind === 'point' ? 400 : kind === 'line' ? 150 : 200;
  fixtures.layer_sources.push({ id: 960 + j, key, label: `ZZ Layer ${j + 1}`, folder: 'ZZ', kind: 'gis', spatial: true, sort: 1001 + j, hidden: false, min_zoom: null, max_zoom: null,
    feature_class: 'imported', definition: { geometry: kind, title: 'name', properties: [{ key: 'name', label: 'Name' }], features: n }, notes: null, created_at: '2026-12-28T12:00:00Z' });
  for (let i = 0; i < n; i++) {
    const x = -70.95 + Math.random() * 0.1, y = 42.50 + Math.random() * 0.08;
    const g = kind === 'point' ? { type: 'Point', coordinates: [x, y] } : kind === 'line' ? { type: 'LineString', coordinates: Array.from({ length: 12 }, (_, k) => [x + k * 0.0004, y + Math.sin(k) * 0.0003]) } : lot(x, y, 0.0006);
    fixtures.gis_features.push({ id: 200000 + j * 1000 + i, layer_key: key, import_batch_id: null, global_id: null, geojson: g, properties: { name: `ZZ ${kind} ${i}` } });
  }
  more.push(key);
}

const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true });
const bytes = () => JSON.stringify(fixtures.gis_features.map(f => ({ id: f.id, global_id: f.global_id, geojson: f.geojson, ...f.properties }))).length;   // what a whole read sends
const out = {};
// time from the jump until every source's tiles are loaded and drawn (checked each frame; "idle" never comes in the test
// browser because the blocked terrain tiles keep it repainting)
const settle = `(m, t, r) => { let ok = 0; const tick = () => { const done = m.areTilesLoaded() && !m.isMoving() && Object.values(m.style.tileManagers || m.style.sourceCaches || {}).every(c => c.loaded());
  ok = done ? ok + 1 : 0; if (ok >= 3) return r(Math.round(performance.now() - t)); if (performance.now() - t > 60000) return r(-1); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }`;
const idle = () => page.evaluate(settle => new Promise(r => eval(settle)(window.__ottoMap, performance.now(), r)), settle);
const zoomTo = z => page.evaluate(([z, settle]) => new Promise(r => { const m = window.__ottoMap, t = performance.now();
  m.jumpTo({ center: [-70.90, 42.535], zoom: z }); eval(settle)(m, t, r); }), [z, settle]);
try {
  await page.goto('http://localhost:8765/index.html#/map/map');
  await page.waitForSelector('.maplibregl-canvas');
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.90, 42.535], zoom: 15 }));
  const t0 = Date.now();
  const keys = await page.evaluate(async ([k, more]) => {
    const M = await import('/js/map.js');
    await M.loadCatalog();
    const keys = [];
    for (const [i, s] of [k, ...more].entries()) keys.push(await M.addLayer('layer', { name: i ? `ZZ Layer ${i}` : 'ZZ Parcels', source: s }));
    M.setLayers(keys, true);
    await Promise.all(keys.map(x => M.loadLayer(x)));
    return keys;
  }, [KEY, more]);
  await idle();
  out.firstLoadMs = Date.now() - t0;
  out.parcelsDrawn = await page.evaluate(k => import('/js/map.js').then(M => M.layerData(k)?.features.length), keys[0]);
  out.zoomTo10Ms = await zoomTo(10);
  out.drawnAt10 = await page.evaluate(k => window.__ottoMap.queryRenderedFeatures().filter(f => f.source?.includes(k)).length, keys[0]);
  out.at10 = await page.evaluate(k => { const m = window.__ottoMap; const ls = m.getStyle().layers.filter(l => l.source?.includes(k));
    return { layers: ls.map(l => [l.id, l.minzoom, l.layout?.visibility]), srcFeatures: ls[0] ? m.querySourceFeatures(ls[0].source).length : -1, zoom: m.getZoom() }; }, keys[0]);
  out.zoomTo13Ms = await zoomTo(13);
  out.zoomTo16Ms = await zoomTo(16);
  out.zoomTo18Ms = await zoomTo(18);
  out.zoomBack10Ms = await zoomTo(10);
  // a second visit: from the phone's cache
  out.cacheParts = await page.evaluate(async k => {
    const C = await import('/js/cache.js'), S = await import('/js/sources.js');
    let t = performance.now(); const hit = await C.cacheGet(`layer:${k}`); const get = performance.now() - t;
    t = performance.now(); const fc = S.toFeatures(S.SOURCES[k], hit.rows); const feat = performance.now() - t;
    return { idbReadMs: Math.round(get), toFeaturesMs: Math.round(feat), rows: hit.rows.length, features: fc.features.length };
  }, KEY);
  const before = calls.length; const reqs = []; const t0r = Date.now();
  page.on('request', q => { if (Date.now() - t0r < 30000) reqs.push([Date.now() - t0r, q.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 70)]); });
  await page.reload(); await page.waitForSelector('.maplibregl-canvas');
  const t1 = Date.now();
  await page.evaluate(() => window.__ottoMap.jumpTo({ center: [-70.90, 42.535], zoom: 15 }));
  await page.waitForFunction(k => import('/js/map.js').then(M => M.layerData(k)?.features.length > 0 || M.layerData(k)?.zoomIn), keys[0], { timeout: 120000 }).catch(() => {});
  out.cachedDrawnMs = Date.now() - t1;
  await idle();
  out.cachedLoadMs = Date.now() - t1;
  out.reqTimeline = reqs.filter(r => !/\.(js|css|png|svg|woff2?)(\?|$)/.test(r[1])).slice(0, 40);
  const second = calls.slice(before).filter(c => c.path.includes('gis_features'));
  out.secondVisit = { requests: second.length, fullPages: second.filter(c => c.query?.order !== 'id.desc').length };
  out.mode = MODE; out.layers = keys.length; out.lots = N;
  out.wholeLayerMB = +(bytes() / 1e6).toFixed(1); out.requests = calls.filter(c => c.path.includes('gis_features')).length;
  out.memMB = await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null);
  out.errors = errors.length;
  console.log(JSON.stringify(out, null, 1));
} finally { await browser.close(); server.close(); }
