// Draws a record layout (js/layouts.js) as sections of label / value rows, each section with Edit.
// ctx = { asset, vehicle }: the rows the paths read from. save writes only what changed, to the row each field lives in.
import { h, clear, humanize, toast, icon } from '../util.js';
import { update } from '../api.js';

const dig = (o, parts) => parts.reduce((a, k) => (a == null ? a : a[k]), o);
const split = path => { const [src, col, ...rest] = path.split('.'); return { src, col, rest }; };
export const read = (ctx, path) => { const { src, col, rest } = split(path); return dig(ctx[src], [col, ...rest]); };
const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length);
const NUM = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function shown(f, v) {
  if (empty(v)) return h('span.lv-empty', '—');
  if (f.type === 'bool') return v ? 'Yes' : 'No';
  if (f.type === 'date') { const d = new Date(`${v}T12:00:00`); return isNaN(d) ? String(v) : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); }
  if (f.type === 'list') return h('ul.lv-list', v.map(x => h('li', String(x))));
  if (f.type === 'records') return h('ul.lv-records', v.map(r => h('li', (f.cols || []).map(([k, l], i) => r[k] == null ? null : h(i ? 'span.lv-sub' : 'strong', i ? `${l}: ${r[k]}` : String(r[k]))))));
  const n = (f.type === 'int' || f.type === 'num') && typeof v === 'number'
    ? (f.digits != null ? v.toLocaleString(undefined, { minimumFractionDigits: f.digits, maximumFractionDigits: Math.max(2, f.digits) }) : NUM.format(v)) : String(v);
  return f.unit ? `${n} ${f.unit}` : n;
}

// one input per field type; records and lists are edited one per line
const SEP = ' · ';
function input(f, v, id) {
  if (f.type === 'bool') return h('select', { id }, [['', '—'], ['true', 'Yes'], ['false', 'No']].map(([k, l]) => h('option', { value: k, selected: String(v ?? '') === k }, l)));
  if (f.type === 'list' || f.type === 'records') {
    const lines = (v || []).map(x => f.type === 'list' ? String(x) : (f.cols || []).map(([k]) => x[k] ?? '').join(SEP));
    return h('textarea', { id, rows: Math.max(3, lines.length + 1) }, lines.join('\n'));
  }
  const num = f.type === 'int' || f.type === 'num' || f.type === 'year';
  return h('input', { id, type: f.type === 'date' ? 'date' : num ? 'number' : 'text', step: f.type === 'num' ? 'any' : num ? '1' : null,
    inputmode: num ? 'decimal' : null, value: v ?? '', autocomplete: 'off' });
}
function parse(f, el, old) {
  const raw = el.value.trim();
  if (f.type === 'bool') return raw === '' ? null : raw === 'true';
  if (f.type === 'list') { const l = raw.split('\n').map(s => s.trim()).filter(Boolean); return l.length ? l : null; }
  if (f.type === 'records') {
    const l = raw.split('\n').map(s => s.trim()).filter(Boolean).map(line => {
      const parts = line.split(SEP.trim()).map(s => s.trim()), r = {};
      (f.cols || []).forEach(([k], i) => { if (parts[i]) r[k] = parts[i]; });
      return r;
    });
    return l.length ? l : null;
  }
  if (raw === '') return null;
  if (f.type === 'int' || f.type === 'num' || f.type === 'year') { const n = Number(raw); if (!Number.isFinite(n)) throw new Error(`${f.label} must be a number`); return n; }
  if (typeof old === 'number' && Number.isFinite(Number(raw))) return Number(raw);   // "Other specs": keep numbers numbers
  return raw;
}

// value changes → { asset: patch, vehicle: patch } (JSON columns are rewritten whole, with only the changed keys different)
function patches(ctx, changes) {
  const out = {};
  for (const [path, v] of changes) {
    const { src, col, rest } = split(path);
    const p = out[src] ||= {};
    if (!rest.length) { p[col] = v; continue; }
    const obj = p[col] ||= structuredClone(ctx[src]?.[col] || {});
    let o = obj;
    rest.slice(0, -1).forEach(k => { o = (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) ? o[k] : (o[k] = {}); });
    if (v == null) delete o[rest.at(-1)]; else o[rest.at(-1)] = v;
  }
  return out;
}

// stored JSON leaves no field names → the "Other specs" section
function others(ctx, layout, src, col) {
  const named = new Set(layout.sections.flatMap(s => s.fields.map(f => f.path)));
  const out = [];
  const walk = (o, path) => {
    for (const [k, v] of Object.entries(o || {})) {
      const p = `${path}.${k}`;
      if (named.has(p)) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, p);
      else out.push({ path: p, label: humanize(p.split('.').slice(2).join(' › ').replace(/_/g, ' ')), type: Array.isArray(v) ? 'list' : typeof v === 'boolean' ? 'bool' : 'text' });
    }
  };
  walk(ctx[src]?.[col], `${src}.${col}`);
  return out;
}

const TABLE = { asset: 'assets', vehicle: 'asset_vehicles' };
let seq = 0;
export function layoutView(layout, ctx, { onSaved } = {}) {
  const extra = ctx.vehicle ? others(ctx, layout, 'vehicle', 'specs') : [];
  const sections = [...layout.sections, ...(extra.length ? [{ title: 'Other specs', fields: extra }] : [])];
  const root = h('div.layout-view');
  const section = s => {
    const box = h('section.block.lv-section');
    const view = () => clear(box,
      h('div.lv-head', h('h3', s.title), h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Edit ${s.title}`, onClick: edit }, icon('edit', 14), 'Edit')),
      h('dl.fields', s.fields.flatMap(f => [h('dt', f.label), h('dd', shown(f, read(ctx, f.path)))])));
    const edit = () => {
      const n = ++seq, els = {}, msg = h('p.form-msg', { role: 'alert' });
      const missing = s.fields.some(f => !ctx[split(f.path).src]);
      const form = h('form.lv-form', { 'aria-label': `Edit ${s.title}`, onSubmit: async e => {
        e.preventDefault();
        try {
          const changes = [];
          for (const f of s.fields) { const old = read(ctx, f.path), v = parse(f, els[f.path], old); if (JSON.stringify(v ?? null) !== JSON.stringify(old ?? null)) changes.push([f.path, v]); }
          if (!changes.length) return view();
          const p = patches(ctx, changes);
          for (const [src, patch] of Object.entries(p)) {
            if (!ctx[src]?.id) throw new Error(`no ${TABLE[src]} row to save into`);
            const saved = await update(TABLE[src], ctx[src].id, patch);
            Object.assign(ctx[src], saved || patch);
          }
          toast(`${s.title} saved`); view(); onSaved?.(p);
        } catch (err) { msg.textContent = `Not saved: ${err.message}`; }
      } },
        h('div.lv-head', h('h3', s.title)),
        missing ? h('p.muted', 'This vehicle has no vehicle record yet, so these fields can’t be saved.') : null,
        h('div.form-grid', s.fields.map(f => {
          const id = `lv${n}-${f.path.replace(/\W/g, '-')}`;
          els[f.path] = input(f, read(ctx, f.path), id);
          const hint = f.type === 'records' ? `One per line: ${(f.cols || []).map(c => c[1]).join(SEP)}` : f.type === 'list' ? 'One per line' : f.unit ? `In ${f.unit}` : null;
          return h(`div.form-field${f.type === 'list' || f.type === 'records' ? '.wide' : ''}`, h('label.form-label', { for: id }, f.label), els[f.path], hint ? h('span.form-hint', hint) : null);
        })),
        msg, h('div.row-actions', h('button.btn.primary', { type: 'submit' }, 'Save'), h('button.btn.ghost', { type: 'button', onClick: view }, 'Cancel')));
      clear(box, form);
      form.querySelector('input, select, textarea')?.focus();
    };
    view();
    return box;
  };
  root.append(...sections.map(section));
  return root;
}
