// Outside-service layers (Samuel, Dec 26: "load in all the layers the right way"; Admin › Layers › Add an outside layer).
// A layer_sources row of kind xyz, wms or arcgis draws straight from that service in his browser; nothing is copied into
// Personal Database. Tiles (XYZ, WMS, a whole ArcGIS MapServer) are pictures; an ArcGIS feature layer (…/FeatureServer/0,
// …/MapServer/3) gives features in view that can be tapped, from a zoom where there are few enough of them.

export const ARCGIS_MAX = 2000;   // features asked for per view
const trim = u => String(u || '').trim().replace(/\/+$/, '').replace(/\?.*$/, '');

// What an ArcGIS URL is: a layer (number at the end) gives features, a service gives tiles.
export const arcgisLayerUrl = u => /\/(FeatureServer|MapServer)\/\d+$/i.test(trim(u));
export const arcgisServiceUrl = u => /\/(MapServer|ImageServer)$/i.test(trim(u));

// GET JSON from an ArcGIS REST endpoint. ArcGIS answers some errors with HTTP 200 and { error }.
export async function arcgisJSON(url, params = {}, { signal } = {}) {
  const q = new URLSearchParams({ f: 'json', ...params });
  const res = await fetch(`${trim(url)}?${q}`, { signal });
  if (!res.ok) throw new Error(`The service answered ${res.status}`);
  const j = await res.json();
  if (j?.error) throw new Error(j.error.message || 'The service refused the request');
  return j;
}

// Features of an ArcGIS layer touching a box [west, south, east, north] (WGS 84), as GeoJSON, page by page.
// Asks for GeoJSON; a server that can't gives Esri JSON, which esriToGeoJSON turns into GeoJSON.
export async function arcgisQueryBox(layerUrl, box, { outFields = '*', where = '1=1', max = ARCGIS_MAX, signal, pageSize = 1000 } = {}) {
  const base = { where, geometry: box.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
    outFields, outSR: '4326', returnGeometry: 'true' };
  const features = [];
  let offset = 0, exceeded = false;
  for (;;) {
    const params = { ...base, resultOffset: String(offset), resultRecordCount: String(Math.min(pageSize, max - features.length)) };
    let page;
    try { page = await arcgisJSON(`${trim(layerUrl)}/query`, { ...params, f: 'geojson' }, { signal }); }
    catch (e) {
      if (e.name === 'AbortError') throw e;
      page = esriToGeoJSON(await arcgisJSON(`${trim(layerUrl)}/query`, params, { signal }));
    }
    const got = page.features || [];
    features.push(...got);
    exceeded = !!(page.exceededTransferLimit || page.properties?.exceededTransferLimit);
    if (!exceeded || !got.length || features.length >= max) break;
    offset += got.length;
  }
  return { type: 'FeatureCollection', features, more: exceeded && features.length >= max };
}

// Esri JSON features → GeoJSON (points, polylines, polygons; rings by winding are kept as one polygon's rings)
export function esriToGeoJSON(j) {
  const geom = g => {
    if (!g) return null;
    if (g.x != null) return { type: 'Point', coordinates: [g.x, g.y] };
    if (g.points) return { type: 'MultiPoint', coordinates: g.points };
    if (g.paths) return g.paths.length === 1 ? { type: 'LineString', coordinates: g.paths[0] } : { type: 'MultiLineString', coordinates: g.paths };
    if (g.rings) return { type: 'Polygon', coordinates: g.rings };
    return null;
  };
  return { type: 'FeatureCollection', exceededTransferLimit: !!j.exceededTransferLimit,
    features: (j.features || []).map(f => ({ type: 'Feature', geometry: geom(f.geometry), properties: f.attributes || {} })).filter(f => f.geometry) };
}

// Point in polygon (GeoJSON Polygon / MultiPolygon; holes respected), for matching a spot to a parcel without asking anyone
export function pointInGeometry([x, y], g) {
  const inRing = r => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const inPoly = p => inRing(p[0]) && !p.slice(1).some(inRing);
  if (g?.type === 'Polygon') return inPoly(g.coordinates);
  if (g?.type === 'MultiPolygon') return g.coordinates.some(inPoly);
  return false;
}

// The tile URL MapLibre draws for a tiled outside source
export function rasterTiles(r) {
  const d = r.definition || {}, url = trim(r.url);
  if (r.kind === 'xyz') return [String(r.url).trim()];
  if (r.kind === 'wms') {
    const q = new URLSearchParams({ service: 'WMS', request: 'GetMap', version: '1.1.1', layers: d.layers || '', styles: '', format: d.format || 'image/png',
      transparent: 'true', srs: 'EPSG:3857', width: '256', height: '256' });
    return [`${url}?${q}&bbox={bbox-epsg-3857}`];
  }
  const img = /ImageServer$/i.test(url);
  return [`${url}/${img ? 'exportImage' : 'export'}?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image${d.layers ? `&layers=show:${d.layers}` : ''}`];
}

// A live weather layer (js/live.js, Dec 31): definition.live, or known by its address. A tap asks the service what is there.
export function liveKindOf(r) {
  const d = r.definition || {}, u = String(r.url || '');
  if (d.live) return d.live;
  if (/radar_base_reflectivity/i.test(u)) return 'radar';
  if (/watch_warn_adv/i.test(u)) return 'warnings';
  if (/NOHRSC_Snow/i.test(u)) return 'snow';
  if (/gibs\.earthdata\.nasa\.gov/i.test(u)) return 'picture';
  return null;
}

// A layer_sources row of an outside kind → a source in SOURCES' shape
export function remoteSource(r) {
  const d = r.definition || {};
  const features = r.kind === 'arcgis' && arcgisLayerUrl(r.url);
  const base = { key: r.key, label: r.label, group: r.folder || 'Outside services', spatial: true, remote: true, url: trim(r.url), kind: r.kind,
    attribution: d.attribution || '', fields: (d.fields || []).map(f => ({ key: f.key, label: f.label || f.key, type: f.type || 'text' })) };
  if (!features) return { ...base, raster: true, tiles: rasterTiles(r), geometry: 'raster', liveKind: liveKindOf(r), definition: d };
  return { ...base, entity: 'remote', geometry: d.geometry === 'polygon' ? 'polygon' : d.geometry === 'line' ? 'polygon' : 'point',
    minZoom: r.min_zoom ?? 14, titleField: d.title || null };
}

// What an ArcGIS URL holds, for the Add form: { mode: 'features' | 'tiles', name, geometry, fields, title, attribution }
export async function describeArcgis(url) {
  const j = await arcgisJSON(url);
  if (arcgisLayerUrl(url)) {
    const g = String(j.geometryType || '');
    const fields = (j.fields || []).filter(f => !/^(shape|st_area|st_length|shape_(area|length))/i.test(f.name) && f.type !== 'esriFieldTypeGeometry')
      .map(f => ({ key: f.name, label: f.alias || f.name, type: /Integer|Double|Single|OID/.test(f.type) ? 'num' : /Date/.test(f.type) ? 'date' : 'text' }));
    return { mode: 'features', name: j.name, geometry: /Polygon/.test(g) ? 'polygon' : /Polyline/.test(g) ? 'line' : 'point', fields,
      title: j.displayField || fields.find(f => /name|addr/i.test(f.key))?.key || null, attribution: j.copyrightText || '' };
  }
  return { mode: 'tiles', name: j.mapName || j.name || j.documentInfo?.Title || '', attribution: j.copyrightText || '', fields: [] };
}
