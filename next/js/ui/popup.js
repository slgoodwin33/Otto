// Map popup: tap a feature → a quick look (its fields) and "Open record" (the record panel), plus
// "View 3D model" when the asset has one. Stacked points: arrows in the bottom corner page through them.
import { editShape, canEdit, SHAPES } from './edit-shape.js';
import { h, clear, icon } from '../util.js';
import { select } from '../api.js';
import { ENTITIES } from '../modules.js';
import { recordFields, titleFor } from './record.js';
import { openViewer } from './viewer3d.js';
import { focusHit, focusFeature } from '../map.js';

let popup = null;
const MAX_FIELDS = 12;

// Slide the map so the whole popup is in the open part of it: right of the button panel (and the side panel it
// rides on), left of the record panel, above a bottom sheet or the attribute table.
function keepInView(map, el) {
  if (!el) return;
  const r = el.getBoundingClientRect(), stage = map.getContainer().getBoundingClientRect();
  const rail = document.getElementById('sideRail')?.getBoundingClientRect();
  const wideNow = window.matchMedia('(min-width: 900px)').matches;
  const sheet = [...document.querySelectorAll(wideNow ? '#attrTable' : '#pagePanel, #layersPanel, #attrTable')].filter(p => !p.hidden).map(p => p.getBoundingClientRect());
  const rec = document.getElementById('recordPanel');
  const rr = rec && !rec.hidden ? rec.getBoundingClientRect() : null;
  const left = (rail?.width ? rail.right : stage.left) + 8;   // the button panel sits on the open side panel's right edge
  const right = (rr?.width && rr.left > stage.left + 100 ? rr.left : stage.right) - 8;
  const top = stage.top + 8;
  const bottoms = sheet.filter(r => r.height).map(r => r.top);   // bottom sheets (phone) / the attribute table
  const bottom = Math.min(stage.bottom, ...bottoms) - 8;
  const dx = r.right > right ? r.right - right : r.left < left ? r.left - left : 0;
  const dy = r.top < top ? r.top - top : r.bottom > bottom ? r.bottom - bottom : 0;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) map.panBy([dx, dy], { duration: 250 });
}

export function closePopup() { if (popup) { popup.remove(); popup = null; } }

// hits = every feature under the tap [{ entity, id, layerTitle, props }]: stacked points page with the arrows in the
// bottom corner (Samuel's spec). openRecord(hit) opens the record panel for the one shown.
export function showPopup(map, hits, lngLat, openRecord) {
  closePopup();
  const list = Array.isArray(hits) ? hits : [hits];
  let i = 0;
  const box = h('div.pop', { role: 'dialog' });
  const p = new maplibregl.Popup({ className: 'feat-pop', maxWidth: 'min(320px, calc(100vw - 90px))', focusAfterOpen: false, closeButton: true, offset: 10 })
    .setLngLat(lngLat).setDOMContent(box).addTo(map);
  p.getElement()?.querySelector('.maplibregl-popup-close-button')?.setAttribute('aria-label', 'Close');
  popup = p;
  p.on('close', () => { if (popup === p) { popup = null; focusFeature(null); } });   // the highlight fades out with the popup
  const fit = () => requestAnimationFrame(() => { if (popup === p) keepInView(map, p.getElement()); });
  setTimeout(fit, 320);   // after the phone sheet drops to its peek size
  let seq = 0;
  const show = async (focusSel) => {
    const mine = ++seq;
    const hit = list[i];
    focusHit(hit);   // the tapped feature in the accent colour; paging changes the symbol to this one's
    const meta = ENTITIES[hit.entity];
    const titleId = `pop-${hit.entity}-${hit.id}`.replace(/[^\w-]/g, '_');
    const fieldsEl = h('dl.pop-fields', h('dt.sr-only', 'Status'), h('dd.muted', 'Loading…'));
    const title = h('h2.pop-title', { id: titleId }, String(hit.props.title || hit.props.code || `#${hit.id}`));
    const code = h('p.pop-code', [hit.layerTitle, hit.props.code].filter(Boolean).join(' · '));
    const remote = hit.entity === 'remote';   // an outside service's feature: its own fields, no record in OTTO
    const actions = h('div.pop-actions', remote ? null :
      h('button.btn.primary.sm', { type: 'button', onClick: () => { closePopup(); openRecord(hit); } }, 'Open record'),
      // B7: change where it is or its outline, right on the map
      !remote && canEdit(hit.entity) ? (SHAPES[hit.entity].point
        ? [h('button.btn.ghost.sm', { type: 'button', onClick: () => { closePopup(); editShape(hit.entity, hit.id, { mode: 'point', title: title.textContent }); } }, 'Move'),
          SHAPES[hit.entity].footprint ? h('button.btn.ghost.sm', { type: 'button', onClick: () => { closePopup(); editShape(hit.entity, hit.id, { mode: 'footprint', title: title.textContent }); } }, 'Outline') : null]
        : h('button.btn.ghost.sm', { type: 'button', onClick: () => { closePopup(); editShape(hit.entity, hit.id, { title: title.textContent }); } }, 'Edit vertices')) : null);
    const pager = list.length > 1 ? h('div.pop-pager', { role: 'group', 'aria-label': 'Features here' },
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Previous feature here', dataset: { dir: 'prev' }, onClick: () => { i = (i - 1 + list.length) % list.length; show('[data-dir=prev]'); } }, icon('left', 16)),
      h('span.pop-count', { 'aria-live': 'polite' }, `${i + 1} of ${list.length}`),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Next feature here', dataset: { dir: 'next' }, onClick: () => { i = (i + 1) % list.length; show('[data-dir=next]'); } }, icon('right', 16))) : null;
    box.setAttribute('aria-labelledby', titleId);
    clear(box, title, code, fieldsEl, h('div.pop-foot', actions, pager));
    (focusSel ? box.querySelector(focusSel) : actions.querySelector('button'))?.focus({ preventScroll: true });
    fit();
    if (hit.live) {   // a live layer (radar, warnings, snow depth: js/live.js): ask the service what is at this spot
      try {
        const r = hit.loaded || await (hit.pending ||= hit.load());
        if (popup !== p || mine !== seq) return;
        if (r.pages) {   // several warnings here: a page each
          list.splice(i, 1, ...r.pages.map(pg => ({ ...hit, loaded: pg, pending: null })));
          return show(focusSel);
        }
        hit.loaded = r;
        title.textContent = r.title || hit.layerTitle;
        const rows = (r.rows || []).filter(([, v]) => v != null && v !== '');
        clear(fieldsEl, rows.length ? rows.flatMap(([k, v]) => [h('dt', k), h('dd', String(v))]) : [h('dt.sr-only', 'Fields'), h('dd.muted', 'No values here.')]);
        if (r.text) fieldsEl.after(h('details.pop-text', { onToggle: fit }, h('summary', 'NWS text'), h('p', { tabindex: '0' }, r.text)));
        else if (r.textNote) fieldsEl.after(h('p.pop-code', r.textNote));
      } catch (e) {
        if (popup !== p || mine !== seq) return;
        hit.pending = null;
        clear(fieldsEl, h('dt.sr-only', 'Status'), h('dd.muted', `Could not read the service: ${e.message}`));
      }
      fit(); return;
    }
    if (remote) {
      const lab = hit.labels || {};
      const rows = Object.entries(hit.props).filter(([k, v]) => !['id', 'title'].includes(k) && v != null && v !== '' && !/^(shape|st_|objectid$|fid$|globalid$)/i.test(k));
      clear(fieldsEl, rows.length ? rows.slice(0, 12).flatMap(([k, v]) => [h('dt', lab[k] || k.replace(/_/g, ' ')), h('dd', String(v))]) : [h('dt.sr-only', 'Fields'), h('dd.muted', 'No fields.')]);
      fit(); return;
    }
    if (!meta) { clear(fieldsEl); return; }
    try {
      const { data } = await select(meta.table, { select: meta.select || '*', id: `eq.${hit.id}`, limit: 1 });
      const row = data?.[0];
      if (popup !== p || mine !== seq) return;
      if (!row) { clear(fieldsEl, h('dt.sr-only', 'Status'), h('dd.muted', 'Not found.')); return; }
      title.textContent = titleFor(hit.entity, row, hit.id);
      const fields = recordFields(hit.entity, row);
      clear(fieldsEl, fields.length
        ? fields.slice(0, MAX_FIELDS).flatMap(([k, v]) => [h('dt', k), h('dd', v)])
        : [h('dt.sr-only', 'Fields'), h('dd.muted', 'No fields filled in yet.')]);
      fit();
    } catch (e) {
      if (popup === p && mine === seq) clear(fieldsEl, h('dt.sr-only', 'Status'), h('dd.muted', `Could not load: ${e.message}`));
    }
    if (hit.entity !== 'asset') return;
    try {
      const { data } = await select('models', { select: 'id,code,name,file_path,file_bytes', asset_id: `eq.${hit.id}`, limit: 1 });
      if (popup === p && mine === seq && data?.[0]) actions.append(
        h('button.btn.ghost.sm', { type: 'button', onClick: () => openViewer(data[0]) }, 'View 3D model'));
      fit();
    } catch { /* no model button */ }
  };
  show();
}
