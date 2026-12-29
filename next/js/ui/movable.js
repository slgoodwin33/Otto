// Move and resize panels (Samuel, Dec 28: "The table and panels and everything should be dragable").
// The record panel has its own copy of this (panel.js, Dec 20); this one is for the Layers panel, Ask Otto, the legend and the
// basemap chooser. What it does:
// - iPad / desktop: drag the panel's header to move it anywhere over the map; drag the corner to resize it; a panel docked to an
//   edge (Layers on the left, Ask Otto on the right) can also be made wider or narrower by dragging its inner edge; a
//   double-click on the header puts it back where it started. The keyboard does the same on the corner grip (arrows move,
//   Shift + arrows resize, Enter puts it back) and on the edge (← →).
// - iPhone: a sheet from the bottom (Layers) is made taller or shorter by dragging its header; a small card (legend, basemaps)
//   is moved by its header.
// - Where each panel was left is remembered on this device (localStorage), and kept inside the screen when it changes size.
// - A drag on a panel never reaches the map: it can't pan or zoom it.
const wide = () => window.matchMedia('(min-width: 900px)').matches;
const MIN_W = 240, MIN_H = 160, GAP = 8;

// phone: 'sheet' (a bottom sheet: drag for height), 'move' (a card: drag to move) or 'none' (full screen there)
export function movable(el, { key, handle, name = 'panel', docked = null, widthVar = null, floatClass = null, phone = 'move', minW = MIN_W, minH = MIN_H } = {}) {
  const sheet = phone === 'sheet';
  const LS = `otto.next.place.${key}`;
  let st = (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } })();
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(st)); } catch { /* ignore */ } };
  const stage = () => (el.offsetParent || el.parentElement).getBoundingClientRect();

  // the corner grip and (for a docked panel) the inner edge; put back whenever the panel's contents are redrawn
  const grip = document.createElement('button');
  grip.type = 'button'; grip.className = 'mv-resize';
  grip.setAttribute('aria-label', `Move or resize the ${name}: arrow keys move, Shift and arrow keys resize, Enter puts it back`);
  grip.title = 'Drag to resize';
  const edge = docked ? document.createElement('span') : null;
  if (edge) {
    edge.className = `mv-edge mv-edge-${docked === 'left' ? 'right' : 'left'}`;
    Object.entries({ role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': `Width of the ${name}: drag, or use the arrow keys` })
      .forEach(([k, v]) => edge.setAttribute(k, v));
    edge.append(document.createElement('span'));
  }
  const ensure = () => { if (!el.contains(grip)) el.append(grip); if (edge && !el.contains(edge)) el.append(edge); };
  new MutationObserver(ensure).observe(el, { childList: true });
  ensure();

  function apply() {
    if (el.hidden) return;
    const s = stage();
    if (!wide()) {   // iPhone: sheets keep their place on the bottom edge; cards move
      if (phone === 'none') { el.style.left = el.style.top = el.style.width = el.style.height = el.style.right = el.style.bottom = ''; return; }
      el.classList.remove('is-floating'); if (floatClass) document.body.classList.remove(floatClass);
      el.style.left = el.style.top = el.style.width = el.style.right = el.style.bottom = '';
      if (sheet) el.style.height = st.sheetH ? `${Math.round(st.sheetH * 100)}%` : '';
      else if (st.px != null) {
        const r = el.getBoundingClientRect();
        Object.assign(el.style, { left: `${clamp(st.px, 0, s.width - r.width)}px`, top: `${clamp(st.py, 0, s.height - r.height)}px`, right: 'auto' });
      } else el.style.height = '';
      return;
    }
    if (docked && !st.floating) {
      el.classList.remove('is-floating'); if (floatClass) document.body.classList.remove(floatClass);
      el.style.left = el.style.top = el.style.height = el.style.right = el.style.bottom = '';
      if (st.dockW && widthVar) document.documentElement.style.setProperty(widthVar, `${clamp(st.dockW, minW, s.width - 160)}px`);
      else el.style.width = st.dockW ? `${clamp(st.dockW, minW, s.width - 160)}px` : '';
      edge?.setAttribute('aria-valuenow', String(Math.round(el.getBoundingClientRect().width)));
      return;
    }
    if (st.x == null && st.w == null) { el.style.left = el.style.top = el.style.width = el.style.height = ''; return; }   // a card never moved
    const r = el.getBoundingClientRect(), sized = docked || st.w != null;   // a card keeps its own size until it is resized
    const w = sized ? clamp(st.w ?? r.width, minW, s.width - GAP * 2) : r.width, hh = sized ? clamp(st.h ?? r.height, minH, s.height - GAP * 2) : r.height;
    Object.assign(el.style, { left: `${clamp(st.x ?? r.left - s.left, 0, s.width - w)}px`, top: `${clamp(st.y ?? r.top - s.top, 0, s.height - hh)}px`,
      right: 'auto', bottom: 'auto', ...(sized ? { width: `${w}px`, height: `${hh}px` } : {}) });
    el.classList.toggle('is-floating', !!docked);
    if (floatClass) document.body.classList.toggle(floatClass, !!docked);
  }
  function reset() {
    st = {};
    save();
    if (widthVar) document.documentElement.style.removeProperty(widthVar);
    el.style.cssText = el.style.cssText.replace(/(left|top|width|height|right|bottom):[^;]*;?/g, '');
    apply();
  }
  const own = e => { e.stopPropagation(); e.preventDefault(); };   // nothing reaches the map, no text selection
  const track = (e, target, move, done) => {
    target.setPointerCapture?.(e.pointerId);
    el.classList.add('dragging');
    const mv = ev => move(ev);
    const up = () => { target.removeEventListener('pointermove', mv); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); el.classList.remove('dragging'); done?.(); save(); };
    target.addEventListener('pointermove', mv); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
    own(e);
  };

  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const s = stage(), r = el.getBoundingClientRect();
    if (e.target.closest('.mv-resize')) {   // resize from the corner (a docked panel comes off its edge)
      if (!wide()) return;
      return track(e, grip, ev => { st = { ...st, floating: true, x: r.left - s.left, y: r.top - s.top, w: ev.clientX - r.left, h: ev.clientY - r.top }; apply(); });
    }
    if (edge && e.target.closest('.mv-edge')) {   // docked: make it wider or narrower
      if (!wide() || st.floating) return;
      return track(e, edge, ev => { st = { ...st, dockW: docked === 'left' ? ev.clientX - s.left : s.right - ev.clientX }; apply(); });
    }
    const head = e.target.closest(handle);
    if (!head || !el.contains(head) || e.target.closest('button:not(.mv-resize), a, input, select, textarea, label, [role=separator]')) return;
    if (!wide() && phone === 'none') return;
    if (!wide() && sheet) {   // iPhone sheet: taller or shorter
      return track(e, head, ev => { const hh = clamp(s.bottom - ev.clientY, 120, s.height); el.style.height = `${hh}px`; st.sheetH = hh / s.height; });
    }
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    let moved = false;
    track(e, head, ev => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;   // a tap is not a drag
      moved = true;
      if (!wide()) { st = { ...st, px: ev.clientX - s.left - dx, py: ev.clientY - s.top - dy }; apply(); return; }
      st = docked ? { ...st, floating: true, w: st.floating ? st.w ?? r.width : r.width, h: st.floating ? st.h ?? r.height : r.height, x: ev.clientX - s.left - dx, y: ev.clientY - s.top - dy }
        : { ...st, x: ev.clientX - s.left - dx, y: ev.clientY - s.top - dy };
      apply();
    });
  });
  el.addEventListener('dblclick', e => { if (e.target.closest(handle) && !e.target.closest('button, a, input, select')) reset(); });
  el.addEventListener('keydown', e => {
    if (e.target === edge && ['ArrowLeft', 'ArrowRight'].includes(e.key) && wide() && !st.floating) {
      const w = st.dockW || el.getBoundingClientRect().width;
      st = { ...st, dockW: w + ((e.key === 'ArrowRight') === (docked === 'left') ? 32 : -32) }; apply(); save(); own(e); return;
    }
    if (e.target !== grip) return;
    if (e.key === 'Enter' || e.key === ' ') { reset(); own(e); return; }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const s = stage(), r = el.getBoundingClientRect(), step = 24;
    if (!wide() && sheet) {
      const hh = clamp(r.height + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0), 120, s.height);
      el.style.height = `${hh}px`; st.sheetH = hh / s.height; save(); own(e); return;
    }
    if (!wide()) { st = { ...st, px: (st.px ?? r.left - s.left) + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0), py: (st.py ?? r.top - s.top) + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0) }; apply(); save(); own(e); return; }
    st = { ...st, floating: true, x: st.x ?? r.left - s.left, y: st.y ?? r.top - s.top, w: st.w ?? r.width, h: st.h ?? r.height };
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (e.shiftKey) { st.w += d[0]; st.h += d[1]; } else { st.x += d[0]; st.y += d[1]; }
    apply(); save(); own(e);
  });
  new MutationObserver(apply).observe(el, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('resize', apply);
  apply();
  return { apply, reset, state: () => ({ ...st }) };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));
