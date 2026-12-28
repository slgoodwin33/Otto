// Record panel (Samuel's spec, Dec 19): opens from "Open record" in the map popup or a table row; right side on
// iPad/desktop (drag to move, drag the corner to resize), a sheet on iPhone. It stays open and swaps record when
// another dot is clicked. Four tabs:
//   Details      every filled field (an asset's own type fields too)
//   Work         linked tasks (asset, project, activity, automation) and service records
// Assets show a photo at the top (Add / Change photo). Drag the left edge (iPad/desktop) or the top bar (iPhone) to resize.
//   Attachments  documents and 3D models on the record
//   History      field-by-field changes from public.change_log
import { h, clear, icon, humanize, money, date, dateTime, toast } from '../util.js';
import { select, downloadBlob, uploadFile, update } from '../api.js';
import { shrink } from '../image.js';
import { ENTITIES, routeFor } from '../modules.js';
import { SOURCES } from '../sources.js';
import * as M from '../map.js';
import { amount } from './amount.js';
import { accountDetails } from './money.js';
import { cardDetails } from './cards.js';
import { layoutForAsset, activityLayout, SIDE } from '../layouts.js';
import { layoutView, editableValue, loadFieldDefs } from './layout-view.js';
import { loadLibraries, libraryOf } from '../libraries.js';
import { modelBlock, openViewer } from './viewer3d.js';

const HIDDEN = new Set(['id', 'details', 'layout', 'geom', 'geojson', 'search', 'content', 'attributes', 'definition', 'plaid_transaction_id', 'plaid_pending_transaction_id',
  'plaid_account_id', 'external_id', 'external_uid', 'file_url', 'import_key', 'claimed_by', 'claimed_at']);
// Base table of a record (for change_log), when the entity reads a view.
const BASE = { asset: 'assets', visit: 'visits', bill: 'recurring_bills' };
const KIND_LABEL = { asset: 'Asset', task: 'Task' };

// Phone fields (Samuel, Dec 22: office and cell split): their own labels, and a tap calls.
const PHONES = { phone: 'Cell', phone_office: 'Office', phone_secondary: 'Other phone' };
const LABELS = { icao24: 'ICAO address', altitude_ft: 'Altitude (ft)', speed_kt: 'Speed (kt)', climb_fpm: 'Climb (ft/min)', track_deg: 'Heading',
  contact_at: 'Last heard', pulled_at: 'Pulled', origin_country: 'Country' };
const label = k => PHONES[k] || LABELS[k] || humanize(k);
function value(k, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (/^(altitude_ft|speed_kt|climb_fpm)$/.test(k)) return Number(v).toLocaleString();
  if (k === 'track_deg') return `${Math.round(v)}°`;
  if (k in PHONES) return h('a', { href: `tel:${String(v).replace(/[^\d+]/g, '')}` }, String(v));
  if (k.endsWith('_cents')) return money(v);
  if (/^(estimated_value|purchase_price)$/.test(k)) return money(Math.round(Number(v) * 100));
  if (/_(on|date)$|^birthday$|^last_made$/.test(k)) return date(v);
  if (/_at$|^bedtime$|^wake_time$|^start_time$|^end_time$|^starts_at$|^ends_at$/.test(k)) return dateTime(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.every(x => typeof x !== 'object') ? v.join(', ') : `${v.length} items`;
  if (typeof v === 'object') return v.name || v.title || v.item || null;   // embedded relation
  return String(v);
}

// Edit in place (Samuel, Dec 26): a record's own fields can be tapped and edited, with the input their type calls for.
// Read-only: data that comes from elsewhere (bank, health, live feeds, views), codes, links to other records, timestamps.
const READONLY = new Set(['parcel', 'gis_feature', 'aircraft', 'visit', 'bill', 'sleep', 'daily', 'workout', 'import_batch', 'account', 'card']);
const WRITE = {   // where an entity's fields are saved, and (only) which ones, when not all
  asset: { table: 'assets', only: ['status', 'owner', 'notes', 'location_note', 'condition', 'estimated_value', 'purchase_price', 'acquired_date',
    'brand', 'model', 'color', 'category', 'sub_category', 'domain_tag'] },
  transaction: { only: ['notes', 'exclude_from_budget'] }
};
const CHOICES = { task: { status: ['open', 'done', 'cancelled'], priority: ['low', 'medium', 'high'] },
  asset: { status: ['owned', 'sold', 'lost', 'disposed'], condition: ['excellent', 'good', 'fair', 'poor'] } };
// lookup fields of a record's own columns: tied to a library (B6, Dec 28: a place's type; Dad's house is Family)
const LOOKUPS = { place: { place_type: 'place_types' } };
const ALWAYS = { task: ['status', 'priority', 'due_date', 'notes'], asset: ['status', 'notes', 'location_note'], place: ['place_type'] };   // shown even when empty, to fill in
const writeTable = entity => READONLY.has(entity) ? null : WRITE[entity]?.table || (/^v_/.test(ENTITIES[entity]?.table || 'v_') ? null : ENTITIES[entity].table);
function fieldFor(entity, k, v) {
  const values = CHOICES[entity]?.[k], lib = LOOKUPS[entity]?.[k];
  if (lib) return { path: `row.${k}`, label: k === 'place_type' ? 'Type' : label(k), type: 'lookup', library: libraryOf(lib)?.id ?? lib };
  const type = values ? 'choice' : k in PHONES ? 'phone' : /(^|_)email$/.test(k) ? 'email' : /(^|_)(url|website)$/.test(k) ? 'url'
    : /^(notes|description)$/.test(k) ? 'note' : k.endsWith('_cents') ? 'cents' : /^(estimated_value|purchase_price)$/.test(k) ? 'usd'
    : /_(on|date)$|^birthday$/.test(k) ? 'date' : typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'num')
    : Array.isArray(v) ? 'list' : 'text';
  return { path: `row.${k}`, label: label(k), type, values };
}
const editableKey = (entity, k, v) => !!writeTable(entity) && (!WRITE[entity]?.only || WRITE[entity].only.includes(k))
  && !/_at$|^created|^updated|_id$|^code$|^id$/.test(k) && !(v && typeof v === 'object' && !Array.isArray(v)) && !(Array.isArray(v) && v.some(x => x && typeof x === 'object'))
  && !(entity === 'transaction' && k === 'amount_cents');

const ASSET_COLS = 'brand,model,color,condition,acquired_date,purchase_price,estimated_value';
const VCOLS = 'id,asset_id,make,model,year,vin,plate,mileage,odometer_on,purchased_on,tire_psi_front,tire_psi_rear,specs';

// A task's activity (every task has one; General by default) and its layout: the activity's own fields in todos.details,
// and, on a car, what it needs from the car (an oil change shows the oil spec and capacity).
async function activityBlock(task) {
  const box = h('div.activity-block');
  const [acts, vehicle] = await Promise.all([
    select('activities', { select: 'id,name,layout,service_kind', active: 'is.true', order: 'sort.asc,name.asc' }).then(r => r.data || []).catch(() => []),
    task.asset_id ? select('asset_vehicles', { select: VCOLS, asset_id: `eq.${task.asset_id}`, limit: 1 }).then(r => r.data?.[0] || null).catch(() => null) : null]);
  const ctx = { task: { id: task.id, details: task.details || {} }, vehicle };
  const draw = () => {
    const a = acts.find(x => x.id === task.activity_id);
    const pick = h('select#task-activity', { onChange: async e => {
      const next = e.target.value ? Number(e.target.value) : null;
      try { await update('todos', task.id, { activity_id: next }); task.activity_id = next; toast('Activity changed'); draw(); }
      catch (err) { toast(`Not changed: ${err.message}`, { error: true }); e.target.value = task.activity_id ?? ''; }
    } }, h('option', { value: '' }, 'None'), acts.map(x => h('option', { value: x.id, selected: x.id === task.activity_id }, x.name)));
    const lay = a ? activityLayout(a.name, a.layout) : null;
    const note = a?.service_kind && vehicle ? h('p.muted.small', 'Finishing this task adds it to the car’s service history.') : null;
    clear(box, h('section.block.lv-section', h('div.form-field', h('label.form-label', { for: 'task-activity' }, 'Activity'), pick), note),
      lay ? layoutView(lay, ctx) : null);
  };
  draw();
  return box;
}

// The filled fields of a record as [label, value] pairs. Used by the map popup and the Details tab.
export function recordFields(entity, row) {
  const meta = ENTITIES[entity] || {};
  const out = [];
  for (const [k, v] of Object.entries(row)) {
    if (HIDDEN.has(k) || k === meta.title || k === 'code' || k.endsWith('_id') || /^(lat|lng|lon|location_lat|location_lon|location_lng)$/.test(k)) continue;
    const shown = entity === 'transaction' && k === 'amount_cents' ? amount(v) : value(k, v);
    if (shown != null) out.push([label(k), shown]);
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

// One task in the Work tab: status dot · title (link) · due (red when overdue) · code · activity / project · priority
function workItem(t) {
  const today = new Date().toISOString().slice(0, 10), done = t.status !== 'open';
  const due = t.due_date ? (t.due_date < today && !done ? 'overdue' : t.due_date <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10) && !done ? 'soon' : '') : '';
  const href = routeFor('task', t.id);
  return h('li.work-item', { class: done ? 'work-item is-done' : 'work-item' },
    h('span.wi-dot', { class: `wi-dot ${done ? 'done' : t.priority === 'high' ? 'high' : ''}`, 'aria-hidden': 'true' }),
    h('div.wi-main',
      href ? h('a.wi-title', { href }, t.title) : h('span.wi-title', t.title),
      h('span.wi-meta', [t.code, t.activity?.name, t.project?.title, done ? humanize(t.status) : null].filter(Boolean).join(' · '))),
    t.due_date ? h('span.wi-due', { class: `wi-due ${due}` }, due === 'overdue' ? `Overdue · ${date(t.due_date, { month: 'short', day: 'numeric' })}` : date(t.due_date, { month: 'short', day: 'numeric' })) : null,
    t.priority === 'high' && !done ? h('span.badge.wi-pri', 'High') : null);
}

// ───────────── asset photo (header). Stored in the private "closet" bucket at assets/<id>/…; the path is in assets.attributes.photo_path
function fullPhoto(url, title) {
  const close = () => dlg.close();
  const dlg = h('dialog.photo-full', { 'aria-label': `Photo of ${title}`, onClose: () => dlg.remove(), onClick: e => { if (e.target === dlg) close(); } },
    h('img', { src: url, alt: `Photo of ${title}` }),
    h('button.btn.sm.photo-close', { type: 'button', onClick: close }, icon('close', 16), h('span', 'Close')));
  document.body.append(dlg); dlg.showModal();
}
function photoHero(id, row, title) {
  const hero = h('div.record-hero');
  let path = row.attributes?.photo_path || null;
  const input = h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-hidden': 'true', tabindex: '-1', onChange: async () => {
    const f = input.files?.[0]; if (!f) return;
    btn.disabled = true; btn.lastChild.textContent = 'Saving…';
    try {
      const blob = await shrink(f);
      const p = `assets/${id}/photo-${Date.now()}.jpg`;
      await uploadFile('closet', p, blob, 'image/jpeg');
      const attributes = { ...(row.attributes || {}), photo_path: p };
      await update('assets', id, { attributes });
      row.attributes = attributes; path = p; toast('Photo saved'); show();
    } catch (e) { toast(`Could not save the photo: ${e.message}`, { error: true }); }
    finally { btn.disabled = false; btn.lastChild.textContent = path ? 'Change photo' : 'Add photo'; input.value = ''; }
  } });
  const btn = h('button.btn.sm.hero-btn', { type: 'button', onClick: () => input.click() }, icon('camera', 16), h('span', path ? 'Change photo' : 'Add photo'));
  const show = async () => {
    clear(hero, input, btn);
    hero.classList.toggle('has-photo', !!path);
    if (!path) { hero.prepend(h('div.hero-empty', { 'aria-hidden': 'true' }, icon('image', 28))); return; }
    try {
      const b = await downloadBlob('closet', path), url = URL.createObjectURL(b);
      // the whole photo, tall or wide (Samuel, Dec 25: a fixed banner cropped the car out); tap to see it full size
      hero.prepend(h('button.hero-photo', { type: 'button', 'aria-label': `Photo of ${title}, open full size`, onClick: () => fullPhoto(url, title) },
        h('img', { src: url, alt: '' })));
    } catch { hero.prepend(h('div.hero-empty', h('span.muted.small', 'Photo unavailable'))); }
  };
  show();
  return hero;
}

// ───────────── tabs ─────────────
async function workTab(entity, id, row) {
  const q = 'id,code,title,status,priority,due_date,activity:activities(name),project:projects!todos_project_id_fkey(title)';
  const parts = [];
  const tasks = (label, filter, empty) => safe(select('todos', { select: q, ...filter, order: 'status.desc,due_date.asc.nullslast', limit: 100 }))
    .then(rows => parts.push(h('section.block', h('h3', label, rows?.length ? h('span.head-n', String(rows.length)) : null),
      rows == null ? h('p.muted', 'Tasks unavailable.') : rows.length ? h('ul.work-list', rows.map(workItem)) : h('p.muted', empty))));
  const jobs = [];
  if (entity === 'asset') {
    jobs.push(tasks('Tasks on this asset', { asset_id: `eq.${id}` }, 'No tasks on this asset.'));
    jobs.push(safe(select('vehicle_services', { select: 'id,service_on,kind,description,cost_cents', asset_id: `eq.${id}`, order: 'service_on.desc', limit: 50 }))
      .then(rows => { if (rows?.length) parts.push(h('section.block', h('h3', 'Service log'),
        list(rows, v => link('vehicle_service', v.id, `${date(v.service_on)} ${humanize(v.kind || 'service')}`, [v.description, v.cost_cents ? money(v.cost_cents) : null].filter(Boolean).join(' · ')), ''))); }));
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

// change_log rows → [key, old, new]; an `attributes` change is split into the attribute keys that changed
function changeRows(changes = {}) {
  return Object.entries(changes || {}).flatMap(([k, [a, b] = []]) => {
    if (k !== 'attributes' || typeof (a ?? b) !== 'object') return [[k, a, b]];
    const A = a || {}, B = b || {};
    return [...new Set([...Object.keys(A), ...Object.keys(B)])].filter(x => JSON.stringify(A[x]) !== JSON.stringify(B[x])).map(x => [x, A[x], B[x]]);
  });
}
async function historyTab(entity, id, row) {
  const table = BASE[entity] || ENTITIES[entity]?.table;
  const rows = await safe(select('change_log', { select: 'id,action,changes,changed_at', table_name: `eq.${table}`, row_id: `eq.${id}`, order: 'changed_at.desc', limit: 100 }));
  const items = (rows || []).map(c => h('li.hist',
    h('span.hist-when', dateTime(c.changed_at)),
    c.action === 'insert' ? h('span', 'Created') : h('dl.hist-changes', changeRows(c.changes).flatMap(([k, a, b]) =>
      k === 'photo_path' ? [h('dt', 'Photo'), h('dd', a ? 'Photo changed' : 'Photo added')]
        : [h('dt', label(k)), h('dd', h('span.old', value(k, a) ?? '—'), ' → ', h('span.new', value(k, b) ?? '—'))]))));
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
  const close = () => nav(closeHref);
  clear(panel,
    h('div.rp-sheet-bar', { 'aria-hidden': 'true', title: 'Drag to change the height' }, h('span')),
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
    h('span.rp-edge', { role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Panel width: drag, or use the arrow keys',
      'aria-valuemin': '320', 'aria-valuemax': '1200', 'aria-valuenow': String(Math.round(panel.getBoundingClientRect().width || 400)), title: 'Drag to change the width' }, h('span')));
  panel.querySelector('.record-head .rp-close').focus({ preventScroll: true });
  const body = panel.querySelector('.record-body');
  if (!meta) { clear(body, h('p', `Unknown record type ${entity}.`)); return; }

  let row;
  try {
    const [{ data }] = await Promise.all([select(meta.table, { select: meta.select || '*', id: `eq.${id}`, limit: 1 }),
      entity === 'asset' || entity === 'task' ? loadFieldDefs() : LOOKUPS[entity] ? loadLibraries() : null]);
    row = data?.[0];
    if (row && entity === 'gis_feature') {   // an imported GIS feature: its own fields, then which layer it is in
      const src = SOURCES[row.layer_key];
      row = { id: row.id, ...Object.fromEntries(Object.entries(row.properties || {}).filter(([, v]) => v == null || typeof v !== 'object')), layer: src?.label || row.layer_key, 'Global ID': row.global_id };
      if (src?.title?.startsWith('p_')) row.title = row[src.fields.find(f => f.key === src.title)?.col.split('->>')[1]];
    }
    if (row && entity === 'asset') {   // the asset's own type fields (from an import) and its notes
      const { data: extra } = await select('assets', { select: `notes,location_note,attributes,${ASSET_COLS},asset_type:asset_types(name,field_defs,layout)`, id: `eq.${id}`, limit: 1 }).catch(() => ({ data: [] }));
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

  // Layouts (Dec 26): an asset's Details follow its class's layout (plus its type's), a task's its activity's. Each value is read
  // from one place (a car's make / model / year from asset_vehicles), and a field a layout shows isn't listed again above it.
  const cls = entity === 'asset' && row.asset_class
    ? await select('asset_classes', { select: 'name,side_table,layout', name: `eq.${row.asset_class}`, limit: 1 }).then(r => r.data?.[0] || null).catch(() => null) : null;
  const layout = entity === 'asset' ? layoutForAsset(row, { classLayout: cls?.layout, typeLayout: row.type_def?.layout }) : null;
  const owned = new Set(layout ? layout.sections.flatMap(s => s.fields.map(f => label(f.path.split('.')[1]))) : []);
  if (owned.has('Make')) owned.add('Brand');
  const fields = recordFields(entity, row).filter(([k]) => !(entity === 'asset' && ['Type def', 'Feature class', 'Asset class', 'Asset group', 'Asset type', ...owned].includes(k))
    && !(entity === 'task' && k === 'Activity'));
  const layoutBlock = async () => {
    if (!layout) return null;
    const key = SIDE[cls?.side_table] || (row.asset_class === 'Vehicle' ? 'vehicle' : null);
    const side = key ? await select(key === 'vehicle' ? 'asset_vehicles' : cls.side_table, { select: key === 'vehicle' ? VCOLS : '*', asset_id: `eq.${id}`, limit: 1 })
      .then(r => r.data?.[0] || null).catch(() => null) : null;
    const asset = Object.fromEntries(['id', 'attributes', ...ASSET_COLS.split(',')].map(k => [k, row[k] ?? null]));
    return layoutView(layout, { asset: { ...asset, id: Number(id) }, ...(key ? { [key]: side } : {}) });
  };
  const taskBlock = () => entity === 'task' ? activityBlock(row) : null;
  // the record's own fields: editable ones are tapped to edit (saved to its table), the rest shown as before
  const generalFields = () => {
    const table = writeTable(entity), ctx = { row: { ...row, id: Number(id) } };
    const shownLabels = new Set(fields.map(([k]) => k));
    const keys = [...Object.keys(row), ...(ALWAYS[entity] || []).filter(k => !(k in row) || row[k] == null)];
    const items = [];
    for (const k of new Set(keys)) {
      const v = row[k], lab = label(k), always = (ALWAYS[entity] || []).includes(k);
      if (owned.has(lab) || (!shownLabels.has(lab) && !(always && table))) continue;    // the same fields as before, plus the fill-in ones
      if (table && editableKey(entity, k, v)) items.push([lab, editableValue(fieldFor(entity, k, v), ctx, { tables: { row: table } })]);
      else { const f = fields.find(([l]) => l === lab); if (f) items.push([lab, h('dd', f[1])]); }
    }
    for (const [l, v] of fields) if (!items.some(([x]) => x === l)) items.push([l, h('dd', v)]);   // computed ones (amounts…)
    return h('section.block', h('dl.fields', items.flatMap(([l, dd]) => [h('dt', l), dd])));
  };
  const own = (row.type_def?.field_defs || []).map(f => [f.label || humanize(f.key), row.attributes?.[f.key]]);
  const extraAttrs = Object.entries(row.attributes || {}).filter(([k]) => k !== 'photo_path' && !(row.type_def?.field_defs || []).some(f => f.key === k));
  const quick3d = h('span.quick3d');
  const n = ++tabSeq;
  const tabs = [
    { key: 'details', label: 'Details', load: async () => entity === 'card' ? [cardDetails(row)] : [
      entity === 'account' ? await accountDetails(row, nav).catch(e => h('p.muted', `Could not load its transactions: ${e.message}`)) : null,
      generalFields(),
      entity === 'parcel' ? await import('./parcels-ui.js').then(m => m.parcelVisitsBlock(row, nav)).catch(e => h('p.muted', `Could not load its visits: ${e.message}`)) : null,
      entity === 'visit' ? await import('./parcels-ui.js').then(m => m.visitParcelBlock(row, nav)).catch(() => null) : null,
      await layoutBlock(),
      await taskBlock(),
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
    entity === 'asset' ? photoHero(id, row, title) : null,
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
