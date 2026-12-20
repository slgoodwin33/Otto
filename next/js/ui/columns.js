// All fields + column picker, shared by the module table pages and the map's attribute table (Samuel, Dec 20:
// "every table view shows all fields from the database, with a column picker that remembers which columns are on").
// A table asks for every column (select=*, plus the embeds it declares); the columns it declares are the ones on by
// default; every other field the rows carry can be turned on from the Columns menu. The choice is kept per table.
import { h, humanize } from '../util.js';

// Database internals that are not readable values (a full-text index, raw PostGIS geometry; zones keep a GeoJSON copy).
const SKIP = new Set(['search', 'geom']);

// Top-level parts of a PostgREST select ("a,b,cat:categories(name,kind)" → ['a', 'b', 'cat:categories(name,kind)']).
export function splitSelect(sel) {
  const out = []; let depth = 0, cur = '';
  for (const ch of String(sel || '')) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const embedsOf = sel => splitSelect(sel).filter(p => p.includes('('));
// The names embeds arrive under ("category:transaction_categories(name)" → category; "asset:assets!inner(item)" → asset).
const embedNames = sel => embedsOf(sel).map(p => (p.includes(':') && p.indexOf(':') < p.indexOf('(') ? p.split(':')[0] : p.split(/[!(]/)[0]).trim());

// Every column of the table plus the declared embeds. A source can name its own list (to leave out big text, e.g. OCR).
export const allSelect = (sel, own) => own || ['*', ...embedsOf(sel)].join(',');

// Column type from the field name and a value (same column types as modules.js).
export function guessType(key, v) {
  if (key === 'id' || key.endsWith('_id')) return 'text';
  if (key.endsWith('_cents')) return 'money';
  if (/^(estimated_value|purchase_price)$/.test(key)) return 'dollars';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return 'num';
  if (v && typeof v === 'object') return 'json';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return 'date';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v)) return 'datetime';
  return 'text';
}

export const labelOf = k => (k === 'id' ? 'ID' : k.endsWith('_id') ? `${humanize(k)} ID` : humanize(k));

// Fields in the rows that no declared column covers, in the order the database returns them.
export function extraColumns(rows, declared, sel) {
  const have = new Set(declared.map(c => c.key.split('.')[0]));
  for (const c of declared) if (c.fallback) have.add(c.fallback);
  const embeds = new Set(embedNames(sel));
  const out = new Map();
  for (const r of rows || []) for (const [k, v] of Object.entries(r)) {
    if (have.has(k) || embeds.has(k) || SKIP.has(k)) continue;
    const c = out.get(k);
    if (!c) out.set(k, { key: k, label: labelOf(k), type: guessType(k, v), auto: true });
    else if (c.type === 'text' && v != null && !(k === 'id' || k.endsWith('_id'))) c.type = guessType(k, v);
  }
  return [...out.values()];
}

// Short text for a json value (a list of words, or compact JSON).
export function jsonText(v) {
  if (v == null) return '';
  if (Array.isArray(v) && v.every(x => x == null || typeof x !== 'object')) return v.join(', ');
  const s = JSON.stringify(v);
  return s.length > 80 ? s.slice(0, 79) + '…' : s;
}

// Which columns are on, kept in this browser per table.
const LS = 'otto.next.colsOn.';
export function loadOn(key, defaults) {
  try { const v = JSON.parse(localStorage.getItem(LS + key) || 'null'); if (Array.isArray(v) && v.length) return v; } catch { /* ignore */ }
  return defaults;
}
export function saveOn(key, keys, defaults) {
  try {
    if (defaults && keys.length === defaults.length && keys.every((k, i) => k === defaults[i])) localStorage.removeItem(LS + key);
    else localStorage.setItem(LS + key, JSON.stringify(keys));
  } catch { /* ignore */ }
}

// The Columns menu: a disclosure with a tick per field, plus Show all and Defaults.
// opts: { columns: [{key,label}], on: string[], defaults: string[], onChange(keys), open, onToggle(open) }
let seq = 0;
export function columnPicker({ columns, on, defaults, onChange, open = false, onToggle }) {
  const id = `colpick${++seq}`;
  const set = new Set(on);
  const emit = () => onChange(columns.map(c => c.key).filter(k => set.has(k)));
  const box = h('details.colpick', { open },
    h('summary.btn.ghost.sm', { 'aria-label': `Columns: ${set.size} of ${columns.length} shown` }, 'Columns', h('span.colpick-n', `${set.size}/${columns.length}`)),
    h('div.colpick-menu', { id, role: 'group', 'aria-label': 'Columns to show' },
      h('div.colpick-actions',
        h('button.btn.sm.ghost', { type: 'button', onClick: () => { columns.forEach(c => set.add(c.key)); emit(); } }, 'Show all'),
        h('button.btn.sm.ghost', { type: 'button', onClick: () => { set.clear(); defaults.forEach(k => set.add(k)); emit(); } }, 'Defaults')),
      h('ul.colpick-list', columns.map(c => h('li', h('label',
        h('input', { type: 'checkbox', checked: set.has(c.key), 'aria-label': `Show column ${c.label}`,
          onChange: e => {
            if (e.target.checked) set.add(c.key); else if (set.size > 1) set.delete(c.key); else { e.target.checked = true; return; }   // keep at least one
            emit();
          } }),
        h('span', c.label)))))));
  const place = () => {   // open toward the side with room (the menu is 280px wide)
    const menu = box.querySelector('.colpick-menu'), r = box.getBoundingClientRect();
    const left = r.right < 292;
    menu.style.left = left ? '0' : ''; menu.style.right = left ? 'auto' : '';
  };
  box.addEventListener('toggle', () => { if (box.open) place(); onToggle?.(box.open); });
  if (open) requestAnimationFrame(place);
  box.addEventListener('keydown', e => { if (e.key === 'Escape' && box.open) { e.stopPropagation(); box.open = false; box.querySelector('summary').focus(); } });
  return box;
}
