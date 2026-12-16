// Record side panel: right side on iPad/desktop, a sheet on iPhone. Shows every filled field,
// "Show on map" when the record has a location, and the Linked strip (public.links).
import { h, clear, icon, humanize, money, date, dateTime } from '../util.js';
import { select } from '../api.js';
import { ENTITIES, routeFor } from '../modules.js';
import * as M from '../map.js';

const HIDDEN = new Set(['id', 'owner_id', 'geom', 'boundary', 'route', 'flight_area', 'search', 'content', 'attributes']);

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

export async function openRecord(panel, entity, id, nav, closeHref) {
  const meta = ENTITIES[entity];
  panel.hidden = false;
  document.body.classList.add('record-open');
  const close = () => nav(closeHref);
  clear(panel,
    h('div.record-head',
      h('span.record-kind', humanize(entity)),
      h('span.spacer'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Close record', onClick: close }, icon('close', 18))),
    h('div.record-body', h('p.muted', 'Loading…')));
  panel.querySelector('.record-head button').focus({ preventScroll: true });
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

  const title = row[meta.title] ?? row.description ?? row.code ?? `#${id}`;
  const feature = M.findFeature(entity, id);
  const lat = row.lat ?? null, lng = row.lng ?? null;
  const geom = feature?.geometry || (lat != null && lng != null ? { type: 'Point', coordinates: [lng, lat] } : null);
  if (geom) M.highlight(geom); else M.highlight(null);

  const fields = Object.entries(row)
    .filter(([k]) => !HIDDEN.has(k) && k !== meta.title && k !== 'code')
    .map(([k, v]) => [k, value(k, v)])
    .filter(([, v]) => v != null);
  const details = Object.entries(row).filter(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) && !v.name && !v.title && !HIDDEN.has(k));

  const linked = h('ul.linked', h('li.muted', 'Loading…'));
  clear(body,
    h('h2.record-title', String(title).replace(/_/g, ' ')),
    row.code ? h('p.record-code', row.code) : null,
    geom ? h('button.btn.ghost.sm', { type: 'button', onClick: () => M.fitGeometry(geom) }, icon('map', 16), 'Show on map') : null,
    h('dl.fields', fields.flatMap(([k, v]) => [h('dt', humanize(k)), h('dd', v)])),
    details.map(([k, obj]) => h('section.block', h('h3', humanize(k)),
      h('dl.fields', Object.entries(obj).filter(([dk]) => !HIDDEN.has(dk) && dk !== 'thing_id')
        .map(([dk, dv]) => [dk, value(dk, dv)]).filter(([, dv]) => dv != null)
        .flatMap(([dk, dv]) => [h('dt', humanize(dk)), h('dd', dv)])))),
    row.content ? h('section.block', h('h3', 'Text'), h('p.prewrap', row.content.slice(0, 2000))) : null,
    h('section.block', h('h3', 'Linked'), linked));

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
