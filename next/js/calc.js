// Calculated fields (Samuel, Dec 26: "I should have field types"): a field whose value is worked out from other fields when it
// is shown, never stored. The formula is kept in fields.options.formula, e.g.
//   {asset.purchase_price} - {asset.estimated_value}        years_since({vehicle.purchased_on})        round({vehicle.mileage} / 12, 0)
// Fields are named by their key in braces. Numbers, + - * / ^, brackets, and the functions below. No eval: a small parser.
// A missing value makes the result empty ("—"), never 0.

const FNS = {
  round: (x, n = 0) => { const k = 10 ** n; return Math.round(x * k) / k; },
  abs: Math.abs, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt,
  min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
  days_since: d => (Date.now() - d) / 864e5,
  years_since: d => (Date.now() - d) / (365.25 * 864e5),
  days_between: (a, b) => (b - a) / 864e5
};
const DATE_FNS = new Set(['days_since', 'years_since', 'days_between']);
export const CALC_FUNCTIONS = Object.keys(FNS);

function tokens(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '{') { const j = src.indexOf('}', i); if (j < 0) throw new Error('A { has no matching }'); out.push({ t: 'ref', v: src.slice(i + 1, j).trim() }); i = j + 1; continue; }
    const num = src.slice(i).match(/^\d+(\.\d+)?|^\.\d+/);
    if (num) { out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    const id = src.slice(i).match(/^[a-z_][a-z_0-9]*/i);
    if (id) { out.push({ t: 'fn', v: id[0].toLowerCase() }); i += id[0].length; continue; }
    if ('+-*/^(),'.includes(c)) { out.push({ t: c }); i++; continue; }
    throw new Error(`"${c}" can't be used in a formula`);
  }
  return out;
}

// formula → { run(get) → number | null, refs: [keys] }; throws a plain-language error when it can't be read
export function compile(formula) {
  const ts = tokens(String(formula || '')), refs = new Set();
  if (!ts.length) throw new Error('The formula is empty');
  let p = 0;
  const peek = () => ts[p], take = t => { if (ts[p]?.t !== t) throw new Error(t === ')' ? 'A bracket isn\'t closed' : `Expected ${t}`); return ts[p++]; };
  // each node: get → number | Date-ms | null
  const expr = () => { let a = term(); while (peek()?.t === '+' || peek()?.t === '-') { const op = ts[p++].t, l = a, r = term(); a = g => { const x = l(g), y = r(g); return x == null || y == null ? null : op === '+' ? x + y : x - y; }; } return a; };
  const term = () => { let a = power(); while (peek()?.t === '*' || peek()?.t === '/') { const op = ts[p++].t, l = a, r = power(); a = g => { const x = l(g), y = r(g); return x == null || y == null ? null : op === '*' ? x * y : y === 0 ? null : x / y; }; } return a; };
  const power = () => { const b = unary(); if (peek()?.t === '^') { p++; const e = power(); return g => { const x = b(g), y = e(g); return x == null || y == null ? null : x ** y; }; } return b; };
  const unary = () => { if (peek()?.t === '-') { p++; const u = unary(); return g => { const x = u(g); return x == null ? null : -x; }; } return atom(); };
  const atom = () => {
    const t = ts[p++];
    if (!t) throw new Error('The formula ends too soon');
    if (t.t === 'num') return () => t.v;
    if (t.t === 'ref') { if (!t.v) throw new Error('{ } needs a field key inside'); refs.add(t.v); return g => g(t.v); }
    if (t.t === '(') { const e = expr(); take(')'); return e; }
    if (t.t === 'fn') {
      const f = FNS[t.v]; if (!f) throw new Error(`Unknown function ${t.v} (use ${CALC_FUNCTIONS.join(', ')})`);
      take('('); const args = [];
      if (peek()?.t !== ')') { args.push(expr()); while (peek()?.t === ',') { p++; args.push(expr()); } }
      take(')');
      const dates = DATE_FNS.has(t.v);
      return g => { const v = args.map(a => a(g, dates)); return v.some(x => x == null || Number.isNaN(x)) ? null : f(...v); };
    }
    throw new Error(`"${t.t}" is out of place`);
  };
  const root = expr();
  if (p < ts.length) throw new Error(`"${ts[p].t === 'ref' ? `{${ts[p].v}}` : ts[p].v ?? ts[p].t}" is out of place`);
  return { refs: [...refs], run: get => { const v = root(get); return v == null || !Number.isFinite(v) ? null : v; } };
}

// A value read for a formula: numbers stay numbers, a date string becomes its time (for the date functions), "$1,200" a number
export function numeric(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const s = String(v).trim();
  if (/^\d{4}-\d\d-\d\d/.test(s)) { const t = Date.parse(s.length === 10 ? `${s}T12:00:00` : s); return Number.isNaN(t) ? null : t; }
  const n = Number(s.replace(/[$,]/g, ''));
  return Number.isFinite(n) ? n : null;
}

// Evaluate a formula against a record context, reading fields with read(path); null when it can't be worked out
const cache = new Map();
export function evaluate(formula, read) {
  try {
    if (!cache.has(formula)) cache.set(formula, compile(formula));
    return cache.get(formula).run(k => numeric(read(k)));
  } catch { return null; }
}
