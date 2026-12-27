// Record panel pieces for Parcels I visit (TD-00193): a parcel lists its visits; a visit shows its parcel and lets him
// correct it when GPS landed on the neighbour's lot ("Wrong parcel?"), or put it back to matching by location.
import { h, clear, toast, icon, dateTime } from '../util.js';
import { select } from '../api.js';
import { routeFor } from '../modules.js';

const when = v => v ? dateTime(v) : '—';

export async function parcelVisitsBlock(row, nav) {
  const { data } = await select('v_visit_parcels', { select: 'visit_id,code,arrived_at,status,place_name,corrected', parcel_id: `eq.${row.id}`, order: 'arrived_at.desc', limit: 200 });
  const list = data || [];
  return h('section.block', h('h3', `Visits here (${list.length})`),
    list.length ? h('ul.pv-list', list.map(v => h('li', h('a', { href: routeFor('visit', v.visit_id) || '#', onClick: e => { const r = routeFor('visit', v.visit_id); if (r) { e.preventDefault(); nav(r); } } },
      h('strong', when(v.arrived_at)), h('span.muted', [v.place_name, v.status === 'suggested' ? 'suggested' : null, v.corrected ? 'picked by you' : null].filter(Boolean).join(' · '))))))
      : h('p.muted', 'No visits here any more.'),
    h('p.muted.small', `From ${row.source === 'nh_granit' ? 'NH GRANIT' : 'MassGIS'} parcels. Counts come from your visits; declined visits don't count.`));
}

export async function visitParcelBlock(row, nav, redraw) {
  const box = h('section.block.vp');
  if (row.lat == null || row.lon == null) return null;
  const draw = async () => {
    let data;
    try { ({ data } = await select('v_visit_parcels', { select: 'parcel_id,corrected', visit_id: `eq.${row.id}`, limit: 1 })); }
    catch { box.hidden = true; return; }   // before the parcels migration: no Parcel section at all
    box.hidden = false;
    const vp = data?.[0];
    if (!vp) return clear(box, h('h3', 'Parcel'), h('p.muted', row.status === 'declined' ? 'Declined visits aren’t on the parcels layer.' : 'Not on the parcels layer.'));
    let parcel = null;
    if (vp.parcel_id) ({ data: [parcel] = [] } = await select('parcels', { select: 'id,address,town,state,source,source_id', id: `eq.${vp.parcel_id}`, limit: 1 }).catch(() => ({ data: [] })));
    clear(box, h('h3', 'Parcel'),
      parcel ? h('p', h('a', { href: routeFor('parcel', parcel.id) || '#', onClick: e => { e.preventDefault(); nav(routeFor('parcel', parcel.id)); } }, parcel.address || parcel.source_id),
        parcel.town ? h('span.muted', ` · ${parcel.town}`) : null, vp.corrected ? h('span.badge', 'Picked by you') : null)
        : h('p.muted', 'Not looked up yet: turn on Parcels I visit on the map.'),
      h('div.row-actions',
        h('button.btn.ghost.sm', { type: 'button', onClick: wrong }, 'Wrong parcel?'),
        vp.corrected ? h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
          try { const P = await import('../parcels.js'); await P.setVisitParcel(row.id, null); toast('Back to the parcel its spot falls in'); draw(); redraw?.(); }
          catch (e) { toast(e.message, { error: true }); } } }, 'Back to automatic') : null));
  };
  const wrong = async () => {
    const list = h('ul.vp-pick', { 'aria-label': 'Parcels near this visit' }, h('li.muted', 'Asking the parcel service for the parcels around here…'));
    box.append(list);
    try {
      const P = await import('../parcels.js');
      const near = await P.parcelsNear(row);
      clear(list, near.length ? near.map(({ row: p }) => h('li', h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
        try { await P.setVisitParcel(row.id, p); toast(`This visit is now at ${p.address || p.source_id}`); list.remove(); draw(); redraw?.(); }
        catch (e) { toast(`Not saved: ${e.message}`, { error: true }); } } }, icon('map', 14), p.address || p.source_id, p.town ? ` · ${p.town}` : '')))
        : h('li.muted', 'No parcels found around here.'));
    } catch (e) { clear(list, h('li.muted', `Couldn't reach the parcel service: ${e.message}`)); }
  };
  await draw();
  return box;
}
