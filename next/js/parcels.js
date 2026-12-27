// Parcels I visit (Samuel, Dec 27, TD-00193: "a parcels layer that just shows the parcels I travel to").
// Only parcels a visit falls in are stored (table parcels, once each); visit counts are computed in the database
// (v_visit_parcels, v_parcels_visited). This file finds the parcels for visits that have none yet:
//   1. each such visit is snapped to a ~500 m square (CELL); the public parcel service is asked for the parcels touching that
//      square, never for his exact point;
//   2. here, in his browser, each visit is matched to the parcel its point falls in (the smallest, if they overlap);
//   3. only those parcels are saved. Owner names are left out. A square that found nothing isn't asked again for 30 days.
// Services: MassGIS L3 parcels (Massachusetts) and NH GRANIT's parcel mosaic (New Hampshire). Their layer and field names
// couldn't be checked from the code session, so the layer is found by its name and fields by a list of likely names.
import { select, insert, update } from './api.js';
import { arcgisJSON, arcgisQueryBox, pointInGeometry } from './remote.js';

export const SERVICES = [
  { key: 'massgis', state: 'MA', label: 'MassGIS', url: 'https://services1.arcgis.com/hGdibHYSPO59RG1h/ArcGIS/rest/services/L3_TAXPAR_POLY_ASSESS_gdb/FeatureServer' },
  { key: 'nh_granit', state: 'NH', label: 'NH GRANIT', url: 'https://nhgeodata.unh.edu/nhgeodata/rest/services/CAD/ParcelMosaic/MapServer' }];
export const CELL = 0.005;   // degrees: about 550 m north–south, 400 m east–west here
const RETRY_DAYS = 30;
const LS_CELLS = 'otto.parcels.cells', LS_LAYER = 'otto.parcels.layer';

// Likely field names (upper-cased) for what OTTO keeps; anything about owners is never kept
const PICK = {
  id: ['LOC_ID', 'MAP_PAR_ID', 'PARCELID', 'PARCEL_ID', 'PID', 'SLUM', 'NH_GIS_ID', 'DISPLAYID', 'OBJECTID'],
  address: ['SITE_ADDR', 'FULL_STR', 'SITEADDRESS', 'SITE_ADDRESS', 'ADDRESS', 'STREETADDRESS', 'LOCATION', 'ST_ADDRESS'],
  town: ['CITY', 'TOWN', 'TOWN_NAME', 'TOWNNAME', 'MUNICIPALITY', 'MUNI', 'SITE_CITY'],
  use: ['USE_CODE', 'LUC', 'LANDUSE', 'LAND_USE', 'USECODE', 'STATE_CLASS'],
  acres: ['ACRES', 'CALC_ACRES', 'GIS_ACRES', 'LOT_ACRES'],   // fields that are acres by name
  lot: ['LOT_SIZE', 'LOTSIZE'],                              // fields whose unit is in another field
  units: ['LOT_UNITS', 'LOTUNITS', 'LOT_UNIT', 'UNITS']
};
const PRIVATE = /OWN|MAIL|GRANTEE|GRANTOR|BOOK|PAGE|DEED/i;
// Lot size in acres. MassGIS LOT_SIZE is in acres or square feet, as LOT_UNITS says ("A" / "S"); a lot size with no
// unit given is left out (it stays in properties) rather than guessed.
export function lotAcres(p) {
  const a = Number(pick(p, PICK.acres));
  if (Number.isFinite(a) && a > 0) return Math.round(a * 1e4) / 1e4;
  const v = Number(pick(p, PICK.lot)), u = String(pick(p, PICK.units) ?? '').trim();
  if (!Number.isFinite(v) || v <= 0 || !u) return null;
  if (/^(s|sf|sq)/i.test(u)) return Math.round((v / 43560) * 1e4) / 1e4;
  if (/^a/i.test(u)) return Math.round(v * 1e4) / 1e4;
  return null;
}
const pick = (p, names) => { const up = Object.fromEntries(Object.entries(p).map(([k, v]) => [k.toUpperCase(), v])); for (const n of names) if (up[n] != null && up[n] !== '') return up[n]; return null; };

export const cellOf = (lat, lon) => [Math.floor(lon / CELL), Math.floor(lat / CELL)];
export const cellBox = ([cx, cy]) => [cx * CELL, cy * CELL, (cx + 1) * CELL, (cy + 1) * CELL].map(v => Math.round(v * 1e6) / 1e6);   // [w, s, e, n]
// Which service first: New Hampshire north of the Massachusetts line (roughly 42.70° west of the Merrimack, 42.87° by the coast)
export const servicesFor = (lat, lon) => (lat > 42.87 || (lat > 42.70 && lon < -71.25)) ? [SERVICES[1], SERVICES[0]] : [SERVICES[0], SERVICES[1]];

const readLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private */ } };

// The service's parcel layer: the polygon layer named like parcels (cached on this device)
export async function parcelLayer(svc, { signal } = {}) {
  const cached = readLS(LS_LAYER, {});
  if (cached[svc.key]) return cached[svc.key];
  const info = await arcgisJSON(svc.url, {}, { signal });
  const layers = info.layers || [];
  const named = layers.filter(l => /parcel|taxpar|tax_par|cad/i.test(l.name || ''));
  let chosen = null;
  for (const l of [...named, ...layers.filter(l => !named.includes(l))]) {
    const meta = await arcgisJSON(`${svc.url}/${l.id}`, {}, { signal }).catch(() => null);
    if (/Polygon/i.test(meta?.geometryType || '')) { chosen = `${svc.url}/${l.id}`; break; }
  }
  if (!chosen) throw new Error(`${svc.label}: no parcel layer found`);
  writeLS(LS_LAYER, { ...cached, [svc.key]: chosen });
  return chosen;
}

// A service's feature → a parcels row (owner names and the like left out)
export function parcelRow(svc, f) {
  const p = f.properties || {};
  const id = pick(p, PICK.id);
  const props = Object.fromEntries(Object.entries(p).filter(([k, v]) => !PRIVATE.test(k) && !/^shape|^st_(area|length)/i.test(k) && (v == null || typeof v !== 'object')));
  return { source: svc.key, source_id: String(id ?? `${f.geometry?.coordinates?.[0]?.[0]?.join(',')}`), address: pick(p, PICK.address) ?? null,
    town: pick(p, PICK.town) ?? null, state: svc.state, use_code: pick(p, PICK.use) != null ? String(pick(p, PICK.use)) : null,
    lot_acres: lotAcres(p), geojson: f.geometry, properties: props };
}
// planar ring area, enough to choose the smaller of two overlapping parcels
const area = g => { const ring = r => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
  const poly = p => ring(p[0]) - p.slice(1).reduce((s, r) => s + ring(r), 0);
  return g.type === 'Polygon' ? poly(g.coordinates) : g.type === 'MultiPolygon' ? g.coordinates.reduce((s, p) => s + poly(p), 0) : Infinity; };
export function containing(features, lon, lat) {
  return features.filter(f => pointInGeometry([lon, lat], f.geometry)).sort((a, b) => area(a.geometry) - area(b.geometry))[0] || null;
}

// The parcels row for a feature: the stored one, or a new one
async function storeParcel(row) {
  const { data } = await select('parcels', { select: 'id', source: `eq.${row.source}`, source_id: `eq.${row.source_id}`, limit: 1 });
  if (data?.[0]) return data[0].id;
  return (await insert('parcels', row))?.id;
}

let running = null, lastRun = 0;
// Find the parcels of visits that have none. Returns { looked, found, cells, errors }. Runs once at a time, at most every 10 min.
export function syncParcels({ force = false, onProgress = () => {} } = {}) {
  if (running) return running;
  if (!force && Date.now() - lastRun < 10 * 60 * 1000) return Promise.resolve({ looked: 0, found: 0, cells: 0, errors: [], skipped: true });
  running = (async () => {
    const out = { looked: 0, found: 0, cells: 0, errors: [] };
    const { data } = await select('v_visit_parcels', { select: 'visit_id,lat,lon', parcel_id: 'is.null', lat: 'not.is.null', limit: 5000 });
    const tried = readLS(LS_CELLS, {}), now = Date.now();
    const cells = new Map();
    for (const v of data || []) {
      const c = cellOf(v.lat, v.lon), k = c.join(':');
      if (tried[k] && now - tried[k] < RETRY_DAYS * 864e5) continue;
      if (!cells.has(k)) cells.set(k, { c, visits: [] });
      cells.get(k).visits.push(v);
    }
    let i = 0;
    for (const [k, { c, visits }] of cells) {
      onProgress(`Looking up parcels: area ${++i} of ${cells.size}…`);
      out.cells++;
      let matched = 0, answered = false;
      for (const svc of servicesFor(visits[0].lat, visits[0].lon)) {
        try {
          const layer = await parcelLayer(svc);
          const fc = await arcgisQueryBox(layer, cellBox(c), { max: 4000 });
          answered = true;
          const seen = new Map();
          for (const v of visits) {
            out.looked++;
            const f = containing(fc.features, v.lon, v.lat);
            if (!f) continue;
            const row = parcelRow(svc, f);
            if (!seen.has(row.source_id)) seen.set(row.source_id, await storeParcel(row));
            matched++;
          }
          if (matched) { out.found += seen.size; break; }
        } catch (e) { out.errors.push(`${svc.label}: ${e.message}`); }
      }
      if (!matched && answered) tried[k] = now;   // a service answered and nothing here: not asked again for a while (a failed call is retried next time)
      writeLS(LS_CELLS, tried);
    }
    lastRun = Date.now();
    return out;
  })().finally(() => { running = null; });
  return running;
}

// "Wrong parcel?": the parcels around a visit (from the service, the same ~500 m square), nearest first
export async function parcelsNear(visit) {
  const svc = servicesFor(visit.lat, visit.lon)[0];
  const fc = await arcgisQueryBox(await parcelLayer(svc), cellBox(cellOf(visit.lat, visit.lon)), { max: 4000 });
  const d = f => { let best = Infinity; const walk = c => typeof c[0] === 'number' ? (best = Math.min(best, (c[0] - visit.lon) ** 2 + (c[1] - visit.lat) ** 2)) : c.forEach(walk); walk(f.geometry.coordinates); return best; };
  return fc.features.filter(f => /Polygon/.test(f.geometry?.type || '')).map(f => ({ f, d: pointInGeometry([visit.lon, visit.lat], f.geometry) ? -1 : d(f) }))
    .sort((a, b) => a.d - b.d).slice(0, 8).map(({ f }) => ({ svc, f, row: parcelRow(svc, f) }));
}
// Correct a visit's parcel (row from parcelsNear), or null: back to matching by location
export async function setVisitParcel(visitId, row) {
  const pid = row ? await storeParcel(row) : null;
  await update('visits', visitId, { parcel_id: pid });
  return pid;
}
