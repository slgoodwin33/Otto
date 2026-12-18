// Map popup: tap a feature → a plain list of its fields and two buttons, "Open record" (the full
// record page) and "View 3D model" (only when the asset or place has one). Samuel, Dec 18: the record
// panel had too many buttons for a quick look.
import { h, clear } from '../util.js';
import { select } from '../api.js';
import { ENTITIES } from '../modules.js';
import { recordFields } from './record.js';
import { openViewer } from './viewer3d.js';

let popup = null;
const MAX_FIELDS = 12;

// Slide the map so the whole popup is in the open part of it: not under the tool rail, the docked page
// panel (desktop) or the bottom sheet (phone).
function keepInView(map, el) {
  if (!el) return;
  const r = el.getBoundingClientRect(), stage = map.getContainer().getBoundingClientRect();
  const rail = document.getElementById('toolRail')?.getBoundingClientRect();
  const panel = document.getElementById('pagePanel');
  const pr = panel && !panel.hidden ? panel.getBoundingClientRect() : null;
  const wide = window.matchMedia('(min-width: 900px)').matches;
  const left = (wide && pr?.width ? pr.right : stage.left) + 8;
  const right = (rail?.width ? rail.left : stage.right) - 8;
  const top = stage.top + 8;
  const bottom = (!wide && pr?.height ? Math.min(pr.top, stage.bottom) : stage.bottom) - 8;
  const dx = r.right > right ? r.right - right : r.left < left ? r.left - left : 0;
  const dy = r.top < top ? r.top - top : r.bottom > bottom ? r.bottom - bottom : 0;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) map.panBy([dx, dy], { duration: 250 });
}

export function closePopup() { if (popup) { popup.remove(); popup = null; } }

// props = the feature's own properties (title, code) so the popup shows something before the row loads.
export async function showPopup(map, { entity, id, lngLat, props = {} }, openRecord) {
  closePopup();
  const meta = ENTITIES[entity];
  const titleId = `pop-${entity}-${id}`;
  const list = h('dl.pop-fields', h('dt.sr-only', 'Status'), h('dd.muted', 'Loading…'));
  const actions = h('div.pop-actions',
    h('button.btn.primary.sm', { type: 'button', onClick: () => { closePopup(); openRecord(); } }, 'Open record'));
  const title = h('h2.pop-title', { id: titleId }, String(props.title || props.code || `#${id}`));
  const code = h('p.pop-code', props.code || '');
  const box = h('div.pop', { role: 'dialog', 'aria-labelledby': titleId }, title, code, list, actions);

  const p = new maplibregl.Popup({ className: 'feat-pop', maxWidth: 'min(320px, calc(100vw - 90px))', focusAfterOpen: false, closeButton: true, offset: 10 })
    .setLngLat(lngLat).setDOMContent(box).addTo(map);
  p.getElement()?.querySelector('.maplibregl-popup-close-button')?.setAttribute('aria-label', 'Close');
  popup = p;
  p.on('close', () => { if (popup === p) popup = null; });
  actions.querySelector('button').focus({ preventScroll: true });
  const fit = () => requestAnimationFrame(() => { if (popup === p) keepInView(map, p.getElement()); });
  setTimeout(fit, 320);   // after the phone sheet drops to its peek size
  if (!meta) { clear(list); return; }

  try {
    const { data } = await select(meta.table, { select: meta.select || '*', id: `eq.${id}`, limit: 1 });
    const row = data?.[0];
    if (popup !== p) return;
    if (!row) { clear(list, h('dt.sr-only', 'Status'), h('dd.muted', 'Not found.')); return; }
    title.textContent = String(meta.titleOf ? meta.titleOf(row) : row[meta.title] ?? props.title ?? `#${id}`).replace(/_/g, ' ');
    code.textContent = row.code || props.code || '';
    const fields = recordFields(entity, row);
    clear(list, fields.length
      ? fields.slice(0, MAX_FIELDS).flatMap(([k, v]) => [h('dt', k), h('dd', v)])
      : [h('dt.sr-only', 'Fields'), h('dd.muted', 'No fields filled in yet.')]);
    fit();
  } catch (e) {
    if (popup === p) clear(list, h('dt.sr-only', 'Status'), h('dd.muted', `Could not load: ${e.message}`));
  }

  if (entity !== 'thing' && entity !== 'place') return;
  try {
    const { data } = await select('models', { select: 'id,code,name,file_path,file_bytes', [`${entity}_id`]: `eq.${id}`, limit: 1 });
    if (popup === p && data?.[0]) actions.append(
      h('button.btn.ghost.sm', { type: 'button', onClick: () => openViewer(data[0]) }, 'View 3D model'));
    fit();
  } catch { /* no model button */ }
}
