// Record panel (Samuel's spec, Dec 19): opens from "Open record" in the map popup or a table row; right side on
// iPad/desktop (drag to move, drag the corner to resize), a sheet on iPhone. It stays open and swaps record when
// another dot is clicked. Four tabs:
//   Details      every filled field (an asset's own type fields too)
//   Work         linked tasks (asset, project, activity, automation) and a vehicle's service log
//   Attachments  documents and 3D models on the record (there is no Docs module: documents live here, Dec 20)
//   History      field-by-field changes from public.change_log
import { h, clear, icon, humanize, money, date, dateTime, toast } from '../util.js';
import { select, downloadBlob } from '../api.js';
import { ENTITIES, routeFor } from '../modules.js';
import { SOURCES } from '../sources.js';
import * as M from '../map.js';
import { modelBlock, openViewer } from './viewer3d.js';

const HIDDEN = new Set(['id', 'geom', 'geojson', 'search', 'content', 'attributes', 'definition', 'plaid_transaction_id', 'plaid_pending_transaction_id',
  'plaid_account_id', 'external_id', 'external_uid', 'file_url', 'import_key', 'claimed_by', 'claimed_at']);
// Base table of a record (for change_log), when the entity reads a view.
const BASE = { asset: 'assets', visit: 'visits', bill: 'recurring_bills' };
const KIND_LABEL = { asset: 'Asset', task: 'Task' };

function value(k, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (k.endsWith('_cents')) return money(v);
  if (/^(estimated_value|purchase_price)$/.test(k)) return money(Math.round(Number(v) * 100));
  if (/_(on|date)$|^birthday$|^last_made$/.test(k)) return date(v);
  if (/_at$|^bedtime$|^wake_time$|^start_time$|^end_time$|^starts_at$|^ends_at$/.test(k)) return dateTime(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.every(x => typeof x !== 'object') ? v.join(', ') : `${v.length} items`;
  if (typeof v === 'object') return v.name || v.title || v.item || null;   // embedded relation
  return String(v);
}

// The filled fields of a record as [label, value] pairs. Used by the map popup and the Details tab.
export function recordFields(entity, row) {
  const meta = ENTITIES[entity] || {};
  const out = [];
  for (const [k, v] of Object.entries(row)) {
    if (HIDDEN.has(k) || k === meta.title || k === 'code' || k.endsWith('_id') || /^(lat|lng|lon|location_lat|location_lon|location_lng)$/.test(k)) continue;
    const shown = value(k, v);
    if (shown != null) out.push([humanize(k), shown]);
  }
  return out;
}

export function titleFor(entity, row, id) {
  const meta = ENTITIES[entity] || {};
  return String(meta.titleOf ? meta.titleOf(row) : row[meta.title] ?? (meta.fallbackTitle ? row[meta.fallbackTitle] : null) ?? row.code ?? `#${id}`).replace(/_/g, ' ');
}

function geometryOf(entity, id, row) {
  const f = M.findFeature(entity, id);
  if (f) return f.geometry;
  const src = SOURCES[ENTITIES[entity]?.source];
  const dig = p => p?.split('.').reduce((a, k) => a?.[k], row);
  if (src?.geojson && row[src.geojson]) return row[src.geojson].type === 'Feature' ? row[src.geojson].geometry : row[src.geojson];
  const lat = Number(dig(src?.lat) ?? row.lat), lng = Number(dig(src?.lng) ?? row.lng ?? row.lon);
  return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { type: 'Point', coordinates: [lng, lat] } : null;
}

const list = (rows, item, empty) => rows.length ? h('ul.linked', rows.map(item)) : h('p.muted', empty);
const link = (entity, id, text, sub) => h('li', routeFor(entity, id) ? h('a', { href: routeFor(entity, id) }, text) : text, sub ? h('span.muted', ` · ${sub}`) : null);
const safe = p => p.then(r => r.data || []).catch(() => null);

// ───────────── tabs ─────────────
async function workTab(entity, id, row) {
  const q = 'id,code,title,status,due_date,activity:activities(name)';
  const parts = [];
  const tasks = (label, filter, empty) => safe(select('todos', { select: q, ...filter, order: 'status.desc,due_date.asc.nullslast', limit: 100 }))
    .then(rows => parts.push(h('section.block', h('h3', label), rows == null ? h('p.muted', 'Tasks unavailable.')
      : list(rows, t => link('task', t.id, `${t.code || ''} ${t.title}`.trim(), [t.status, t.activity?.name, t.due_date ? date(t.due_date) : null].filter(Boolean).join(' · ')), empty))));
  const jobs = [];
  if (entity === 'asset') {
    jobs.push(tasks('Tasks on this asset', { asset_id: `eq.${id}` }, 'No tasks on this asset.'));
    // The vehicle service log lives on the vehicle (Dec 20: no Vehicle log tab). Always shown for vehicles; on any other
    // asset only when it has service records.
    const isVehicle = row.asset_class === 'Vehicle';
    jobs.push(safe(select('vehicle_services', { select: 'id,service_on,kind,description,odometer_miles,cost_cents,shop,next_due_on,next_due_miles',
      asset_id: `eq.${id}`, order: 'service_on.desc', limit: 200 }))
      .then(rows => { if (rows?.length || isVehicle) parts.push(serviceLog(rows)); }));
  } else if (entity === 'project') jobs.push(tasks('Tasks in this project', { project_id: `eq.${id}` }, 'No tasks in this project.'));
  else if (entity === 'activity') jobs.push(tasks('Tasks of this activity', { activity_id: `eq.${id}` }, 'No tasks with this activity yet.'));
  else if (entity === 'automation') {
    jobs.push(tasks('Tasks it made', { automation_id: `eq.${id}` }, 'It has not made any tasks yet.'));
  } else if (entity === 'task') {
    parts.push(h('section.block', h('h3', 'This task is on'), h('ul.linked',
      row.asset_id ? link('asset', row.asset_id, row.asset?.item || `Asset #${row.asset_id}`, 'asset') : null,
      row.project_id ? link('project', row.project_id, row.project?.title || `Project #${row.project_id}`, 'project') : null,
      row.activity_id ? link('activity', row.activity_id, row.activity?.name || `Activity #${row.activity_id}`, 'activity') : null,
      !row.asset_id && !row.project_id && !row.activity_id ? h('li.muted', 'Not linked to an asset, project or activity.') : null)));
  } else parts.push(h('p.muted', 'No linked work for this kind of record.'));
  await Promise.all(jobs);
  return parts;
}

function serviceLog(rows) {
  if (rows == null) return h('section.block', h('h3', 'Service log'), h('p.muted', 'Service log unavailable.'));
  if (!rows.length) return h('section.block', h('h3', 'Service log'), h('p.muted', 'No service records for this vehicle yet.'));
  const spent = rows.reduce((s, v) => s + (v.cost_cents || 0), 0);
  const next = rows.find(v => v.next_due_on || v.next_due_miles);
  return h('section.block', h('h3', `Service log · ${rows.length}`),
    h('p.muted.small', [spent ? `${money(spent)} spent` : null, next ? `next due ${[next.next_due_on ? date(next.next_due_on) : null,
      next.next_due_miles ? `${Number(next.next_due_miles).toLocaleString()} mi` : null].filter(Boolean).join(' or ')}` : null].filter(Boolean).join(' · ') || null),
    h('div.table-wrap', h('table.data.dense', { 'aria-label': 'Service log' },
      h('thead', h('tr', ['Date', 'Service', 'Odometer', 'Cost', 'Shop'].map((l, i) => h('th', { scope: 'col', class: i === 2 || i === 3 ? 'num' : '' }, l)))),
      h('tbody', rows.map(v => h('tr',
        h('td.nowrap', h('a', { href: routeFor('vehicle_service', v.id) }, date(v.service_on) || 'No date')),
        h('td', [humanize(v.kind || 'service'), v.description].filter(Boolean).join(' · ')),
        h('td.num', v.odometer_miles != null ? Number(v.odometer_miles).toLocaleString() : ''),
        h('td.num', money(v.cost_cents)),
        h('td', v.shop || '')))))));
}

async function attachmentsTab(entity, id, row, quick3d, title) {
  const parts = [];
  if (entity === 'asset') {
    const docs = await safe(select('documents', { select: 'id,name,kind,expires_on', asset_id: `eq.${id}`, order: 'name.asc' }));
    parts.push(h('section.block', h('h3', 'Documents'), docs == null ? h('p.muted', 'Documents unavailable.')
      : list(docs, d => link('document', d.id, d.name, [d.kind, d.expires_on ? `expires ${date(d.expires_on)}` : null].filter(Boolean).join(' · ')), 'No documents on this asset.')));
    parts.push(modelBlock({ kind: 'asset', id: Number(id), name: title }, quick3d));
  } else if (entity === 'document' && row.file_path) {
    parts.push(h('section.block', h('h3', 'File'), h('button.btn.sm', { type: 'button', onClick: async e => {
      e.target.disabled = true;
      try { const blob = await downloadBlob('documents', row.file_path); window.open(URL.createObjectURL(blob), '_blank', 'noopener'); }
      catch (err) { toast(err.message, { error: true }); } finally { e.target.disabled = false; }
    } }, `Open ${row.mime_type?.includes('pdf') ? 'PDF' : 'file'}`)));
  } else if (entity === 'model') {
    parts.push(h('div.row-actions', h('button.btn.primary', { type: 'button', onClick: () => openViewer(row) }, 'View 3D model')));
  } else parts.push(h('p.muted', 'No attachments on this kind of record.'));
  return parts;
}

async function historyTab(entity, id, row) {
  const table = BASE[entity] || ENTITIES[entity]?.table;
  const rows = await safe(select('change_log', { select: 'id,action,changes,changed_at', table_name: `eq.${table}`, row_id: `eq.${id}`, order: 'changed_at.desc', limit: 100 }));
  const items = (rows || []).map(c => h('li.hist',
    h('span.hist-when', dateTime(c.changed_at)),
    c.action === 'insert' ? h('span', 'Created') : h('dl.hist-changes', Object.entries(c.changes || {}).flatMap(([k, [a, b]]) =>
      [h('dt', humanize(k)), h('dd', h('span.old', value(k, a) ?? '—'), ' → ', h('span.new', value(k, b) ?? '—'))]))));
  if (row.created_at && !(rows || []).some(c => c.action === 'insert')) items.push(h('li.hist', h('span.hist-when', dateTime(row.created_at)), h('span', 'Created')));
  return [rows == null ? h('p.muted', 'History unavailable.') : null,
    items.length ? h('ul.history', items) : h('p.muted', 'No changes recorded yet. Changes are kept from Dec 20 on.')];
}

// ───────────── panel ─────────────
let tabSeq = 0;
let lastTab = 'details';
let openSeq = 0;
export async function openRecord(panel, entity, id, nav, closeHref) {
  const mine = ++openSeq;
  const meta = ENTITIES[entity];
  panel.hidden = false;
  document.body.classList.add('record-open');
  const close = () => nav(typeof closeHref === 'function' ? closeHref() : closeHref);
  clear(panel,
    h('div.record-head',
      h('button.rp-grip', { type: 'button', title: 'Drag to move. Arrow keys move, Shift + arrows resize.',
        'aria-label': 'Move or resize panel: arrow keys move, Shift and arrow keys resize' }, icon('grip', 16)),
      h('span.record-kind', meta?.label || KIND_LABEL[entity] || humanize(entity)),
      h('span.spacer'),
      h('button.icon-btn.sm.rp-dock', { type: 'button', 'aria-label': 'Dock panel on the right', title: 'Dock on the right',
        onClick: () => panel.dispatchEvent(new CustomEvent('panel:dock')) }, icon('dock', 16)),
      h('button.icon-btn.rp-close', { type: 'button', 'aria-label': 'Close record', onClick: close }, icon('close', 18))),
    h('div.record-body', h('p.muted', 'Loading…')),
    h('span.rp-resize', { 'aria-hidden': 'true', title: 'Drag to resize' }),
    h('span.rp-edge', { 'aria-hidden': 'true', title: 'Drag to change the width' }));
  panel.querySelector('.record-head .rp-close').focus({ preventScroll: true });
  const body = panel.querySelector('.record-body');
  if (!meta) { clear(body, h('p', `Unknown record type ${entity}.`)); return; }

  let row;
  try {
    const { data } = await select(meta.table, { select: meta.select || '*', id: `eq.${id}`, limit: 1 });
    row = data?.[0];
    if (row && entity === 'asset') {   // the asset's own type fields (from an import) and its notes
      const { data: extra } = await select('assets', { select: 'notes,location_note,attributes,asset_type:asset_types(name,field_defs)', id: `eq.${id}`, limit: 1 }).catch(() => ({ data: [] }));
      if (extra?.[0]) { const { asset_type: typeDef, ...rest } = extra[0]; row = { ...row, ...rest, type_def: typeDef }; }
    }
  } catch (e) {
    if (mine === openSeq) clear(body, h('p', 'Could not load this record.'), h('p.muted', e.message));
    return;
  }
  if (mine !== openSeq) return;
  if (!row) { clear(body, h('p', 'This record was not found.'), h('p.muted', 'It may have been removed.')); return; }

  const title = titleFor(entity, row, id);
  const geom = geometryOf(entity, id, row);
  M.highlight(geom);

  const fields = recordFields(entity, row).filter(([k]) => entity !== 'asset' || !['Type def', 'Asset class', 'Asset group', 'Asset type'].includes(k));
  const own = (row.type_def?.field_defs || []).map(f => [f.label || humanize(f.key), row.attributes?.[f.key]]);
  const extraAttrs = Object.entries(row.attributes || {}).filter(([k]) => !(row.type_def?.field_defs || []).some(f => f.key === k));
  const quick3d = h('span.quick3d');
  const n = ++tabSeq;
  const tabs = [
    { key: 'details', label: 'Details', load: () => [
      h('section.block', h('dl.fields', fields.flatMap(([k, v]) => [h('dt', k), h('dd', v)]))),
      own.length || extraAttrs.length ? h('section.block', h('h3', `${row.type_def?.name || row.asset_type || 'Type'} fields`),
        h('dl.fields', [...own, ...extraAttrs.map(([k, v]) => [humanize(k), v])].flatMap(([k, v]) =>
          [h('dt', k), h('dd', v == null || v === '' ? h('span.muted', '—') : String(v))]))) : null,
      entity === 'zone' && row.geojson ? h('p.muted.small', `Zone shape: ${row.geojson.type || 'GeoJSON'}`) : null] },
    { key: 'work', label: 'Work', load: () => workTab(entity, id, row) },
    { key: 'attachments', label: 'Attachments', load: () => attachmentsTab(entity, id, row, quick3d, title) },
    { key: 'history', label: 'History', load: () => historyTab(entity, id, row) }
  ];
  const tablist = h('div.record-tabs', { role: 'tablist', 'aria-label': 'Record sections' });
  const show = async (i, focus) => {
    tabs.forEach((t, j) => {
      t.btn.setAttribute('aria-selected', String(i === j));
      t.btn.tabIndex = i === j ? 0 : -1;
      t.panel.hidden = i !== j;
    });
    const t = tabs[i];
    lastTab = t.key;
    if (focus) t.btn.focus();
    if (!t.loaded) {
      t.loaded = true;
      clear(t.panel, h('p.muted', 'Loading…'));
      try { const kids = await t.load(); if (mine === openSeq) clear(t.panel, kids); }
      catch (e) { clear(t.panel, h('p.muted', `Could not load: ${e.message}`)); }
    }
  };
  tabs.forEach((t, i) => {
    t.panel = h('div', { role: 'tabpanel', id: `rp${n}-${t.key}`, hidden: true });
    t.btn = h('button.record-tab', { type: 'button', role: 'tab', id: `rt${n}-${t.key}`, 'aria-controls': t.panel.id,
      onClick: () => show(i),
      onKeydown: e => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (k) { e.preventDefault(); show((i + k + tabs.length) % tabs.length, true); } } }, t.label);
    t.panel.setAttribute('aria-labelledby', t.btn.id);
    tablist.append(t.btn);
  });

  clear(body,
    h('h2.record-title', title),
    row.code ? h('p.record-code', row.code) : null,
    entity === 'asset' ? h('p.record-class', [row.asset_class, row.asset_group, row.asset_type].filter(Boolean).join(' › ')) : null,
    h('div.record-actions',
      geom ? h('button.btn.ghost.sm', { type: 'button', onClick: () => showOnMap(geom) }, icon('map', 16), 'Show on map') : null,
      quick3d,
      entity === 'model' && row.file_path ? h('button.btn.primary.sm', { type: 'button', onClick: () => openViewer(row) }, 'View 3D model') : null),
    tablist, tabs.map(t => t.panel));
  // the same tab as the last record, so swapping dots keeps him where he was
  show(Math.max(0, tabs.findIndex(t => t.key === lastTab)));
  if (entity === 'asset') attachmentsTab(entity, id, row, quick3d, title).then(kids => {   // the 3D button by "Show on map"
    const t = tabs[2]; if (!t.loaded && mine === openSeq) { t.loaded = true; clear(t.panel, kids); }
  });
}

// On a full page (any module but Map) the map isn't showing: go to the Map with this record open, then fit to it.
function showOnMap(geom) {
  if (document.body.dataset.view === 'page') {
    const rec = location.hash.split('/')[3];
    location.hash = `#/map/layers${rec ? '/' + rec : ''}`;
    setTimeout(() => { M.getMap()?.resize(); M.fitGeometry(geom); }, 120);
  } else M.fitGeometry(geom);
}

export function closeRecord(panel) {
  openSeq++;
  panel.hidden = true;
  panel.replaceChildren();
  document.body.classList.remove('record-open');
  M.highlight(null);
}
