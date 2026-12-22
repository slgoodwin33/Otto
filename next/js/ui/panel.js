// The record side panel starts docked: flush to the right edge, full height, sliding in from the right (Samuel, Dec 20:
// "attached to the right like the layer panel is to the left"); drag its left edge to change its width. It can also be
// moved off the edge (drag its header, or the grip with arrow keys) and resized (the corner grip, or Shift + arrow keys
// on the grip) on iPad and desktop; "Dock" (or a double-click on the header) puts it back. Size and place are remembered.
// On iPhone it is a sheet from the bottom: drag its top bar to change the height (Samuel, Dec 21: "resizable like the table").
const LS = 'otto.next.recordPanel';
const MIN_W = 320, MIN_H = 260;
const wide = () => window.matchMedia('(min-width: 900px)').matches;

export function makeMovable(panel) {
  const stage = panel.parentElement;
  let st = (() => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } })();
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(st)); } catch { /* ignore */ } };

  function bounds() { return { W: stage.clientWidth, H: stage.clientHeight, gap: 12 }; }
  function apply() {
    if (!wide() || panel.hidden) {
      panel.style.cssText = ''; document.body.classList.remove('record-floating');
      if (!wide() && !panel.hidden && st.sheetH) panel.style.height = `${Math.round(st.sheetH * 100)}%`;
      return;
    }
    const { W, H, gap } = bounds();
    const w = Math.min(Math.max(st.w || 400, MIN_W), W - gap * 2);
    const hgt = st.floating ? Math.min(Math.max(st.h || H - gap * 2, MIN_H), H - gap * 2) : H;
    const left = st.floating ? Math.min(Math.max(st.left ?? W - w - gap, 0), W - w) : W - w;
    const top = st.floating ? Math.min(Math.max(st.top ?? gap, 0), H - hgt) : 0;
    Object.assign(panel.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${hgt}px`, right: 'auto', bottom: 'auto' });
    document.documentElement.style.setProperty('--record-w', `${w}px`);
    panel.querySelector('.rp-edge')?.setAttribute('aria-valuenow', String(Math.round(w)));
    document.body.classList.toggle('record-floating', !!st.floating);
  }
  function dock() { st = { w: st.w }; save(); apply(); }

  // drag by the header
  panel.addEventListener('pointerdown', e => {
    const head = e.target.closest('.record-head');
    if (!head || !wide() || e.button !== 0 || e.target.closest('button:not(.rp-grip), a, input, select')) return;
    const r = panel.getBoundingClientRect(), s = stage.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    panel.classList.add('dragging');
    const move = ev => {
      st = { ...st, floating: true, w: r.width, h: r.height, left: ev.clientX - s.left - dx, top: ev.clientY - s.top - dy };
      apply();
    };
    const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); panel.classList.remove('dragging'); save(); };
    head.addEventListener('pointermove', move); head.addEventListener('pointerup', up);
    e.preventDefault();
  });
  panel.addEventListener('dblclick', e => { if (e.target.closest('.record-head') && !e.target.closest('button')) dock(); });

  // docked: drag the left edge to change the width
  panel.addEventListener('pointerdown', e => {
    const edge = e.target.closest('.rp-edge');
    if (!edge || !wide() || st.floating) return;
    const s = stage.getBoundingClientRect();
    edge.setPointerCapture(e.pointerId);
    panel.classList.add('dragging');
    const move = ev => { st = { ...st, w: Math.max(MIN_W, s.right - ev.clientX) }; apply(); };
    const up = () => { edge.removeEventListener('pointermove', move); edge.removeEventListener('pointerup', up); panel.classList.remove('dragging'); save(); };
    edge.addEventListener('pointermove', move); edge.addEventListener('pointerup', up);
    e.preventDefault();
  });

  // the edge with the keyboard: ← wider, → narrower
  panel.addEventListener('keydown', e => {
    if (!e.target.closest('.rp-edge') || !wide() || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); st = { ...st, w: Math.max(MIN_W, (st.w || panel.getBoundingClientRect().width) + (e.key === 'ArrowLeft' ? 32 : -32)) }; apply(); save();
  });
  // iPhone: the panel is a sheet from the bottom; drag its top bar to make it taller or shorter
  panel.addEventListener('pointerdown', e => {
    const bar = e.target.closest('.rp-sheet-bar');
    if (!bar || wide()) return;
    const s = stage.getBoundingClientRect();
    bar.setPointerCapture(e.pointerId);
    const move = ev => { const hh = Math.max(160, Math.min(s.height, s.bottom - ev.clientY)); panel.style.height = `${hh}px`; st.sheetH = hh / s.height; };
    const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); save(); };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up);
    e.preventDefault();
  });

  // resize by the corner grip
  panel.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.rp-resize');
    if (!grip || !wide()) return;
    const r = panel.getBoundingClientRect(), s = stage.getBoundingClientRect();
    grip.setPointerCapture(e.pointerId);
    const move = ev => {
      st = { ...st, floating: true, left: r.left - s.left, top: r.top - s.top,
        w: Math.max(MIN_W, ev.clientX - r.left), h: Math.max(MIN_H, ev.clientY - r.top) };
      apply();
    };
    const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); save(); };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
    e.preventDefault(); e.stopPropagation();
  });

  // keyboard: arrows move, Shift + arrows resize (on the grip)
  panel.addEventListener('keydown', e => {
    if (!e.target.closest('.rp-grip') || !wide()) return;
    const step = 24, k = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return;
    const r = panel.getBoundingClientRect(), s = stage.getBoundingClientRect();
    st = { ...st, floating: true, left: st.left ?? r.left - s.left, top: st.top ?? r.top - s.top, w: st.w ?? r.width, h: st.h ?? r.height };
    if (e.shiftKey) {
      if (k === 'ArrowLeft') st.w -= step; if (k === 'ArrowRight') st.w += step;
      if (k === 'ArrowUp') st.h -= step; if (k === 'ArrowDown') st.h += step;
    } else {
      if (k === 'ArrowLeft') st.left -= step; if (k === 'ArrowRight') st.left += step;
      if (k === 'ArrowUp') st.top -= step; if (k === 'ArrowDown') st.top += step;
    }
    e.preventDefault(); apply(); save();
  });

  new MutationObserver(apply).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('resize', apply);
  return { apply, dock };
}
