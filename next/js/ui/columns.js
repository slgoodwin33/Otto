// Columns for every table (Samuel, Dec 21): drag a header sideways to move its column (no grip dots), Alt + ← / → on a
// header does the same, and "Columns" shows / hides and orders them. Remembered per table in this browser:
// otto.next.cols.<id> (order) and otto.next.colsHidden.<id> (hidden keys).
import { h, clear, icon } from '../util.js';

const LS_ORDER = 'otto.next.cols.', LS_HIDDEN = 'otto.next.colsHidden.';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

// all: [{ key, label, … , lock? }] → every column in his order, each with .hidden
export function arrange(id, all) {
  const order = read(LS_ORDER + id, []), hidden = new Set(read(LS_HIDDEN + id, []));
  const rank = k => { const i = order.indexOf(k); return i < 0 ? 1e3 + all.findIndex(c => c.key === k) : i; };
  return [...all].sort((a, b) => rank(a.key) - rank(b.key)).map(c => ({ ...c, hidden: !c.lock && hidden.has(c.key) }));
}
export const visible = (id, all) => arrange(id, all).filter(c => !c.hidden);
export function saveOrder(id, cols) { write(LS_ORDER + id, cols.map(c => c.key)); }
export function setHidden(id, keys) { write(LS_HIDDEN + id, [...keys]); }
export function reset(id) { try { localStorage.removeItem(LS_ORDER + id); localStorage.removeItem(LS_HIDDEN + id); } catch { /* ignore */ } }

// Move a column (by key) to sit where another one is; works on the full list so hidden ones keep their place.
export function moveKey(id, all, fromKey, toKey) {
  const cols = arrange(id, all), a = cols.findIndex(c => c.key === fromKey), b = cols.findIndex(c => c.key === toKey);
  if (a < 0 || b < 0 || a === b) return false;
  const [c] = cols.splice(a, 1); cols.splice(b, 0, c);
  saveOrder(id, cols);
  return true;
}

// Make a header cell draggable: press and move sideways past a few pixels to drag (a plain press still sorts).
// heads(): the header cells in order; onDrop(fromKey, toKey).
export function dragHeader(th, key, heads, onDrop) {
  th.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('input')) return;
    const x0 = e.clientX, y0 = e.clientY;
    let dragging = false, target = null;
    const move = ev => {
      if (!dragging) {
        if (Math.abs(ev.clientX - x0) < 8 || Math.abs(ev.clientX - x0) < Math.abs(ev.clientY - y0)) return;
        dragging = true; th.classList.add('col-dragging'); th.setPointerCapture?.(e.pointerId);
      }
      ev.preventDefault();
      const hs = heads();
      const hit = hs.find(x => { const r = x.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; })
        || (ev.clientX < hs[0].getBoundingClientRect().left ? hs[0] : hs[hs.length - 1]);
      target = hit?.dataset.col;
      hs.forEach(x => x.classList.toggle('col-drop', x.dataset.col === target && target !== key));
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      heads().forEach(x => x.classList.remove('col-drop', 'col-dragging'));
      if (dragging) {
        th.addEventListener('click', ev => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });   // not a sort
        if (target && target !== key) onDrop(key, target);
      }
    };
    addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
}

// The "Columns" button: a small menu with a tick per column (show / hide) and ↑ ↓ to order; Reset.
let openMenu = null;
export function columnsButton(id, all, onChange) {
  const wrap = h('div.menu-wrap.cols-wrap');
  if (openMenu?.id === id) { openMenu.wrap = wrap; queueMicrotask(() => btn.setAttribute('aria-expanded', 'true')); }   // redrawn table, same menu still open
  const btn = h('button.btn.sm.ghost', { type: 'button', dataset: { cols: id }, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onClick: () => (openMenu?.id === id ? close(true) : open()) },
    icon('columns', 14), 'Columns');
  const outside = e => { if (!wrap.contains(e.target) && !openMenu?.box.contains(e.target)) close(); };
  const close = focus => {
    if (!openMenu || (openMenu.wrap !== wrap && openMenu.id !== id)) return;
    openMenu.box.remove(); openMenu = null; btn.setAttribute('aria-expanded', 'false');
    document.querySelectorAll(`[data-cols="${CSS.escape(id)}"]`).forEach(b => b.setAttribute('aria-expanded', 'false'));
    document.removeEventListener('pointerdown', outside, true);
    if (focus) (btn.isConnected ? btn : document.querySelector(`[data-cols="${CSS.escape(id)}"]`))?.focus();
  };
  const open = () => {
    if (openMenu) openMenu.close();
    const box = h('div.cols-menu', { role: 'dialog', 'aria-label': 'Columns', onKeydown: e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); } } });
    const draw = (focusLabel) => {
      const cols = arrange(id, all);
      const hidden = new Set(cols.filter(c => c.hidden).map(c => c.key));
      const move = (i, d) => { const j = i + d; if (j < 0 || j >= cols.length) return; const [c] = cols.splice(i, 1); cols.splice(j, 0, c); saveOrder(id, cols); onChange(); draw(`${d < 0 ? 'Move up' : 'Move down'}: ${c.label}`); };
      clear(box, h('p.cols-title', 'Columns'),
        h('ul', cols.map((c, i) => h('li',
          h('label', h('input', { type: 'checkbox', checked: !c.hidden, disabled: !!c.lock, 'aria-label': `Show ${c.label}`,
            onChange: e => { if (e.target.checked) hidden.delete(c.key); else hidden.add(c.key); setHidden(id, hidden); onChange(); draw(`Show ${c.label}`); } }), h('span', c.label)),
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move up: ${c.label}`, disabled: i === 0, onClick: () => move(i, -1) }, icon('up', 14)),
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move down: ${c.label}`, disabled: i === cols.length - 1, onClick: () => move(i, 1) }, icon('down', 14))))),
        h('button.btn.ghost.sm', { type: 'button', onClick: () => { reset(id); onChange(); draw(); } }, 'Reset'));
      if (focusLabel) [...box.querySelectorAll('[aria-label]')].find(x => x.getAttribute('aria-label') === focusLabel && !x.disabled)?.focus();
    };
    draw();
    document.body.append(box); btn.setAttribute('aria-expanded', 'true');
    const r = btn.getBoundingClientRect(), up = r.top > window.innerHeight / 2;   // opens above the button near the bottom (map table)
    box.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
    if (up) box.style.bottom = `${Math.round(window.innerHeight - r.top + 6)}px`; else box.style.top = `${Math.round(r.bottom + 6)}px`;
    openMenu = { wrap, box, close, id };
    document.addEventListener('pointerdown', outside, true);
    box.querySelector('input:not([disabled])')?.focus();
  };
  wrap.append(btn);
  return wrap;
}
