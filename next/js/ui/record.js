// Record side panel: right side on iPad/desktop, a sheet on iPhone. Two tabs:
//   Details: the layout sections of the record's activity (tasks) or asset type (assets), every
//            field shown, empty ones too, then the record's own filled fields.
//   Linked:  records linked through public.links, plus open tasks on an asset.
// "Show on map" appears when the record has a location.
import { h, clear, icon, humanize, money, date, dateTime } from '../util.js';
import { select } from '../api.js';
import { ENTITIES, routeFor } from '../modules.js';
import * as M from '../map.js';
import { modelBlock, openViewer } from './viewer3d.js';

const HIDDEN = new Set(['id', 'owner_id', 'geom', 'boundary', 'route', 'flight_area', 'search', 'content', 'attributes', 'fields', 'layout',
  'properties']);
const TYPE_LABEL = { text: 'Text', longtext: 'Long text', number: 'Number', money: 'Money', date: 'Date', bool: 'Yes / no',
  choice: 'Choice', multichoice: 'Choices', url: 'Link', thing: 'Asset', person: 'Person', place: 'Place' };
const REF_ENTITY = { thing: 'thing', person: 'person', place: 'place' };

// One value of a layout field, shown by its type.
function fieldValue(f, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return h('span.muted', '—');
  switch (f.type) {
    case 'money': return money(v);
    case 'date': return date(v);
    case 'bool': return v ? 'Yes' : 'No';
    case 'number': return `${Number(v).toLocaleString()}${f.unit ? ` ${f.unit}` : ''}`;
    case 'multichoice': return v.join(', ');
    case 'url': return h('a', { href: v, target: '_blank', rel: 'noopener' }, v.replace(/^https?:\/\//, ''));
    case 'thing': case 'person': case 'place': {
      const r = routeFor(REF_ENTITY[f.type], v);
      return r ? h('a', { href: r }, `${humanize(f.type)} #${v}`) : `#${v}`;
    }
    default: return String(v);
  }
}

// Layout sections with values (a task's activity, an asset's type).
function layoutSections(layout, values) {
  return (layout?.sections || []).map(sec => h('section.block',
    h('h3', sec.title),
    sec.fields?.length
      ? h('dl.fields', sec.fields.flatMap(f => [h('dt', f.label), h('dd', fieldValue(f, values?.[f.key]))]))
      : h('p.muted', 'No fields in this section yet.')));
}

// The layout itself (activity or asset type record): which fields its records get.
function layoutPreview(layout) {
  const secs = layout?.sections || [];
  if (!secs.length) return [h('section.block', h('h3', 'Field layout'), h('p.muted', 'No fields yet. Records of this kind show only their standard fields.'))];
  return secs.map(sec => h('section.block', h('h3', sec.title),
    h('dl.fields', (sec.fields || []).flatMap(f => [h('dt', f.label),
      h('dd', [TYPE_LABEL[f.type] || f.type, f.unit ? ` (${f.unit})` : '', f.required ? ' · required' : '',
        f.options?.length ? ` · ${f.options.join(', ')}` : ''].join(''))]))));
}

let tabSeq = 0;
const KIND_LABEL = { thing: 'Asset', asset_type: 'Asset group', asset_class: 'Asset class', vehicle_log: 'Vehicle log' };

function value(k, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (k.endsWith('_cents')) return money(v);
  if (/_(on|date)$|^birthday$|^night_of$/.test(k)) return date(v);
  if (/_at$|^bedtime$/.test(k)) return dateTime(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') {
    const named = v.name || v.title;
    return named || null;   // embedded relation (place, account…) or detail row; detail rows render below
  }
  return String(v);
}

// The filled fields of a record as [label, value] pairs: the layout's values first (activity or asset
// type), then the record's own fields. Used by the map popup.
export function recordFields(entity, row) {
  const meta = ENTITIES[entity] || {};
  const source = meta.layoutFrom ? row[meta.layoutFrom] : null;
  const vals = (meta.valuesIn && row[meta.valuesIn]) || {};
  const out = [];
  if (source?.name) out.push([meta.layoutFrom === 'activity' ? 'Activity' : 'Type',
    [source.group?.name || source.area?.name, source.name].filter(Boolean).join(' › ')]);
  for (const f of (source?.layout?.sections || []).flatMap(s => s.fields || [])) {
    const v = vals[f.key];
    if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) out.push([f.label, fieldValue(f, v)]);
  }
  if (meta.propsIn) for (const [k, v] of Object.entries(row[meta.propsIn] || {}))
    if (v != null && v !== '' && typeof v !== 'object') out.push([k, String(v)]);
  for (const [k, v] of Object.entries(row)) {
    if (HIDDEN.has(k) || k === meta.title || k === 'code' || k === meta.layoutFrom || k.endsWith('_id') || /_at$/.test(k)) continue;
    const shown = value(k, v);
    if (shown != null) out.push([humanize(k), shown]);
  }
  return out;
}

export async function openRecord(panel, entity, id, nav, closeHref) {
  const meta = ENTITIES[entity];
  panel.hidden = false;
  document.body.classList.add('record-open');
  const close = () => nav(closeHref);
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
    h('span.rp-resize', { 'aria-hidden': 'true', title: 'Drag to resize' }));
  panel.querySelector('.record-head .rp-close').focus({ preventScroll: true });
  if (!meta) { clear(panel.querySelector('.record-body'), h('p', `Unknown record type ${entity}.`)); return; }

  let row;
  try {
    const { data } = await select(meta.table, { select: meta.select || '*', id: `eq.${id}`, limit: 1 });
    row = data?.[0];
  } catch (e) {
    clear(panel.querySelector('.record-body'), h('p', 'Could not load this record.'), h('p.muted', e.message)); return;
  }
  const body = panel.querySelector('.record-body');
  if (!row) { clear(body, h('p', 'This record was not found.'), h('p.muted', 'It may have been removed, or it belongs to someone else.')); return; }

  const title = meta.titleOf ? meta.titleOf(row) : row[meta.title] ?? row.description ?? row.code ?? `#${id}`;
  const feature = M.findFeature(entity, id);
  const lat = row.lat ?? null, lng = row.lng ?? null;
  const geom = feature?.geometry || (lat != null && lng != null ? { type: 'Point', coordinates: [lng, lat] } : null);
  if (geom) M.highlight(geom); else M.highlight(null);

  const fields = Object.entries(row)
    .filter(([k]) => !HIDDEN.has(k) && k !== meta.title && k !== 'code' && k !== meta.layoutFrom && !k.endsWith('_id'))
    .map(([k, v]) => [k, value(k, v)])
    .filter(([, v]) => v != null);
  const details = Object.entries(row).filter(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) && !v.name && !v.title && !HIDDEN.has(k));

  const source = meta.layoutFrom ? row[meta.layoutFrom] : null;
  const sections = source ? layoutSections(source.layout, row[meta.valuesIn]) : [];
  const ownFields = [
    h('section.block', sections.length ? h('h3', meta.layoutFrom === 'activity' ? 'Task' : 'Asset') : null,
      h('dl.fields', fields.flatMap(([k, v]) => [h('dt', humanize(k)), h('dd', v)]))),
    details.map(([k, obj]) => h('section.block', h('h3', humanize(k)),
      h('dl.fields', Object.entries(obj).filter(([dk]) => !HIDDEN.has(dk) && dk !== 'thing_id')
        .map(([dk, dv]) => [dk, value(dk, dv)]).filter(([, dv]) => dv != null)
        .flatMap(([dk, dv]) => [h('dt', humanize(dk)), h('dd', dv)]))))
  ];

  const linked = h('ul.linked', h('li.muted', 'Loading…'));
  const tasksList = entity === 'thing' ? h('ul.linked', h('li.muted', 'Loading…')) : null;
  const quick3d = h('span.quick3d');
  const models = entity === 'thing' || entity === 'place' ? modelBlock({ kind: entity, id: Number(id), name: String(title) }, quick3d) : null;
  const n = ++tabSeq;
  const tabs = [
    { key: 'details', label: 'Details', panel: h('div', { role: 'tabpanel' },
      entity === 'model' ? h('div.row-actions', h('button.btn.primary', { type: 'button', onClick: () => openViewer(row) }, 'View 3D model')) : null,
      sections, meta.showsLayout ? layoutPreview(row.layout) : null,
      meta.propsIn ? h('section.block', h('h3', 'Attributes'), h('dl.fields', Object.entries(row[meta.propsIn] || {})
        .filter(([, v]) => v != null && v !== '').flatMap(([k, v]) => [h('dt', k), h('dd', typeof v === 'object' ? JSON.stringify(v) : String(v))]))) : null,
      ownFields, models,
      row.content ? h('section.block', h('h3', 'Text'), h('p.prewrap', row.content.slice(0, 2000))) : null) },
    { key: 'linked', label: 'Linked', panel: h('div', { role: 'tabpanel', hidden: true },
      tasksList ? h('section.block', h('h3', 'Open tasks'), tasksList) : null,
      meta.linkable === false ? null : h('section.block', h('h3', 'Linked records'), linked)) }
  ];
  const tablist = h('div.record-tabs', { role: 'tablist', 'aria-label': 'Record sections' });
  const select_ = (i, focus) => tabs.forEach((t, j) => {
    t.btn.setAttribute('aria-selected', String(i === j));
    t.btn.tabIndex = i === j ? 0 : -1;
    t.panel.hidden = i !== j;
    if (i === j && focus) t.btn.focus();
  });
  tabs.forEach((t, i) => {
    t.btn = h('button.record-tab', { type: 'button', role: 'tab', id: `rt${n}-${t.key}`, 'aria-controls': `rp${n}-${t.key}`,
      onClick: () => select_(i),
      onKeydown: e => {
        const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (k) { e.preventDefault(); select_((i + k + tabs.length) % tabs.length, true); }
      } }, t.label);
    t.panel.id = `rp${n}-${t.key}`;
    t.panel.setAttribute('aria-labelledby', t.btn.id);
    tablist.append(t.btn);
  });
  select_(0);

  clear(body,
    h('h2.record-title', String(title).replace(/_/g, ' ')),
    row.code ? h('p.record-code', row.code) : null,
    source?.name ? h('p.record-class', [source.group?.name || source.area?.name, source.name].filter(Boolean).join(' › ')) : null,
    h('div.record-actions',
      geom ? h('button.btn.ghost.sm', { type: 'button', onClick: () => M.fitGeometry(geom) }, icon('map', 16), 'Show on map') : null,
      quick3d),
    tablist, tabs.map(t => t.panel));

  if (tasksList) {
    try {
      const { data } = await select('tasks', { select: 'id,code,title,due_on,activity:activities(name)', thing_id: `eq.${id}`,
        status: 'eq.open', order: 'due_on.asc.nullslast', limit: 50 });
      clear(tasksList, data.length ? data.map(t => h('li', h('a', { href: routeFor('task', t.id) }, `${t.code} ${t.title}`),
        h('span.muted', ` · ${[t.activity?.name, t.due_on ? date(t.due_on) : null].filter(Boolean).join(' · ')}`)))
        : h('li.muted', 'No open tasks on this asset.'));
    } catch { clear(tasksList, h('li.muted', 'Tasks unavailable.')); }
  }
  if (meta.linkable === false) return;
  try {
    const or = `(and(from_type.eq.${entity},from_id.eq.${id}),and(to_type.eq.${entity},to_id.eq.${id}))`;
    const { data } = await select('links', { select: 'id,from_type,from_id,to_type,to_id,relation,note', or, limit: 50 });
    clear(linked, data.length ? data.map(l => {
      const out = l.from_type === entity && String(l.from_id) === String(id);
      const t = out ? l.to_type : l.from_type, tid = out ? l.to_id : l.from_id;
      const r = routeFor(t, tid);
      return h('li', r ? h('a', { href: r }, `${humanize(t)} #${tid}`) : `${humanize(t)} #${tid}`, h('span.muted', ` · ${l.relation}`));
    }) : h('li.muted', 'Nothing linked yet.'));
  } catch { clear(linked, h('li.muted', 'Links unavailable.')); }
}

export function closeRecord(panel) {
  panel.hidden = true;
  panel.replaceChildren();
  document.body.classList.remove('record-open');
  M.highlight(null);
}
