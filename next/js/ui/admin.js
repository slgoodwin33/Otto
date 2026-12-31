// Administration (Samuel's spec, Dec 19; modelled on OpenGov's asset administration, one user so no roles).
//   Overview      data health: assets with no location, tasks with no activity, automations, layers, imports
//   Import        new asset types come in by import only: drop a CSV or GeoJSON, Otto guesses each column's type,
//                 he maps name / value / location and picks the asset class; the other columns become the type's fields
//   Activities    the activity library: activities down, asset classes across, tick at class level, default schedule
//   Layouts       the record panel layout of each asset class, asset type and activity (js/layouts.js format), as JSON
//   Automations   trigger · conditions · action; on/off, last/next run, run history linking what each run made
//   Import history  every import, with Undo for the whole batch
import { h, clear, date, dateTime, toast, icon } from '../util.js';
import { select, insert, insertMany, update, updateWhere, rpc, countRows, removeWhere } from '../api.js';
import { SOURCES } from '../sources.js';
import { routeFor } from '../modules.js';
import { conditionEditor } from './layerpanel.js';
import * as M from '../map.js';
import { layoutsPage, newFieldRow } from './admin-layouts.js';
export { newFieldRow };
import { structurePage } from './admin-structure.js';
import { layersAdminPage } from './admin-layers.js';
import { librariesPage } from './admin-libraries.js';
import { newClassForm, NEW_CLASS } from './new-class.js';
import { gisImportSection, gisHistorySection, exportEverythingSection } from './admin-gis.js';
import { activitiesPage } from './admin-activities.js';
import { automationsPage } from './admin-automations.js';
import { historyPage } from './admin-history.js';
import { importPage } from './admin-import.js';
import { overview } from './admin-overview.js';

export const BATCH = 400;
export const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const slug = s => String(s ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1') || 'field';
export let fid = 0;
export const field = (label, control, hint) => {
  const id = control.id || (control.id = `af${++fid}`);
  return h('div.form-field', h('label.form-label', { for: id }, label), control, hint ? h('span.form-hint', hint) : null);
};

export function renderAdmin(mod, page, nav) {
  switch (page.view) {
    case 'overview': return overview(nav);
    case 'import': return importPage(nav);
    case 'activities': return activitiesPage();
    case 'layouts': return layoutsPage();
    case 'structure': return structurePage();
    case 'gis': return layersAdminPage({ part: 'integration' });
    case 'layers': return layersAdminPage();
    case 'libraries': return librariesPage();
    case 'automations': return automationsPage(nav);
    case 'history': return historyPage();
    default: return h('p.muted', 'Nothing here yet.');
  }
}

// CSV (RFC 4180: quotes, escaped quotes, newlines inside quotes) → { columns, rows: [{col: value}] }
export function parseCSV(text) {
  const out = []; let row = [], cell = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(v => v !== '')) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(v => v !== '')) out.push(row);
  if (!out.length) return { columns: [], rows: [] };
  const columns = out[0].map((c, i) => c.trim() || `Column ${i + 1}`);
  return { columns, rows: out.slice(1).map(r => Object.fromEntries(columns.map((c, i) => [c, (r[i] ?? '').trim()]))) };
}

// GeoJSON → { columns, rows, geometries } (WGS84 only, as RFC 7946 requires)
export function parseGeoJSON(text) {
  const g = JSON.parse(text);
  const crs = g.crs?.properties?.name;
  if (crs && !/4326|CRS84/i.test(crs)) throw new Error(`This file uses ${crs}. Export it as WGS 84 (EPSG:4326) GeoJSON.`);
  const feats = g.type === 'FeatureCollection' ? g.features : g.type === 'Feature' ? [g] : [{ type: 'Feature', geometry: g, properties: {} }];
  const columns = [...new Set(feats.flatMap(f => Object.keys(f.properties || {})))];
  return { columns, rows: feats.map(f => ({ ...(f.properties || {}) })), geometries: feats.map(f => f.geometry || null) };
}

export const family = t => /Point/.test(t) ? 'point' : /LineString/.test(t) ? 'line' : /Polygon/.test(t) ? 'polygon' : null;

// One value into a field type. Returns { v } or { err }.
export function coerce(f, raw) {
  const s = raw == null ? '' : String(raw).trim();
  if (s === '') return f.required ? { err: `${f.label} is required` } : { v: null };
  switch (f.type) {
    case 'number': case 'lat': case 'lng': {
      const n = Number(s.replace(/,/g, ''));
      if (!Number.isFinite(n)) return { err: `${f.label}: "${s}" is not a number` };
      if (f.type === 'lat' && Math.abs(n) > 90) return { err: `Latitude ${n} is out of range` };
      if (f.type === 'lng' && Math.abs(n) > 180) return { err: `Longitude ${n} is out of range` };
      return { v: n };
    }
    case 'money': {
      const n = Number(s.replace(/[$,\s]/g, ''));
      return Number.isFinite(n) ? { v: Math.round(n * 100) } : { err: `${f.label}: "${s}" is not an amount` };
    }
    case 'date': {
      let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
      if (m) return { v: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` };
      m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
      if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return { v: `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` }; }
      return { err: `${f.label}: "${s}" is not a date (use 2026-12-17 or 12/17/2026)` };
    }
    case 'bool': {
      if (/^(y|yes|true|1|x)$/i.test(s)) return { v: true };
      if (/^(n|no|false|0)$/i.test(s)) return { v: false };
      return { err: `${f.label}: "${s}" is not yes or no` };
    }
    case 'choice': {
      const o = (f.options || []).find(x => norm(x) === norm(s));
      return o != null ? { v: o } : { err: `${f.label}: "${s}" is not one of ${f.options.join(', ')}` };
    }
    case 'multichoice': {
      const parts = s.split(/[;,]/).map(x => x.trim()).filter(Boolean);
      const vals = parts.map(p => (f.options || []).find(x => norm(x) === norm(p)));
      return vals.every(v => v != null) ? { v: vals } : { err: `${f.label}: "${s}" has a value not in ${f.options.join(', ')}` };
    }
    default: return { v: s };
  }
}
