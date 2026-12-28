// A new feature class while importing (Samuel, Dec 28: "add a new feature class or asset class while importing").
// One small form, used by Admin › Layers › Upload (a feature class: a Feature classes library value, optionally under a parent
// such as Water) and by Admin › Import of assets (a class you own things in: an asset_classes row plus its Feature classes
// value, so the two lists stay in step). It warns when the name is close to a class that's already there.
import { h, toast } from '../util.js';
import { insert, select, update } from '../api.js';
import { loadLibraries, libraryOf, valuesOf, codeFor } from '../libraries.js';

export const NEW_CLASS = '__new__';

// how alike two names are: the same once case, spaces, punctuation and a plural s are ignored, one inside the other,
// or at most two letters apart
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/(es|s)$/, '');
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function closeTo(name, labels) {
  const n = norm(name);
  if (n.length < 2) return null;
  for (const l of labels) {
    const m = norm(l);
    if (!m) continue;
    if (m === n || (Math.min(m.length, n.length) >= 4 && (m.includes(n) || n.includes(m))) || (Math.min(m.length, n.length) >= 5 && distance(m, n) <= 2)) return l;
  }
  return null;
}

// the Feature classes value with this name under this parent (null: at the top), if there is one
export function sameClass(label, parentId = null) {
  const n = norm(label);
  return valuesOf('feature_classes', { all: true }).find(v => norm(v.label) === n && (v.parent_id || null) === (parentId || null)) || null;
}
// a code not used yet in the Feature classes library
function freeCode(label) {
  const used = new Set(valuesOf('feature_classes', { all: true }).map(v => v.code));
  let code = codeFor(label), n = 2;
  while (used.has(code)) code = `${codeFor(label)}_${n++}`;
  return code;
}

// Save a new feature class; returns its code. parentCode: a top class to put it under (Land, Water…), or none.
export async function saveFeatureClass(label, parentCode = null) {
  await loadLibraries(true);
  const lib = libraryOf('feature_classes');
  if (!lib) throw new Error('the Feature classes library is not there');
  const vals = valuesOf('feature_classes', { all: true });
  const parent = parentCode ? vals.find(v => v.code === parentCode) : null;
  const siblings = vals.filter(v => (v.parent_id || null) === (parent?.id || null));
  const sort = Math.max(0, ...siblings.map(v => Number(v.sort) || 0), Number(parent?.sort) || 0) + 1;
  const twin = sameClass(label, parent?.id);
  if (twin) throw new Error(`“${twin.label}” is already a feature class${parent ? ` under ${parent.label}` : ''}: pick it from the list`);
  const code = freeCode(label);
  await insert('library_values', { library_id: lib.id, code, label: label.trim(), sort, active: true, parent_id: parent?.id || null });
  await loadLibraries(true);
  return code;
}

// Save a new class to own things in (an asset class) and its Feature classes value; returns the new asset_classes row.
export async function saveAssetClass(name) {
  await loadLibraries(true);
  const { data: classes } = await select('asset_classes', { select: 'id,name,sort,portfolio_id', order: 'sort.asc' });
  if ((classes || []).some(c => norm(c.name) === norm(name))) throw new Error(`“${name.trim()}” is already a class: pick it from the list`);
  // a feature class of that name (top level) that nothing is owned in yet: that one becomes the class, no second value
  const twin = sameClass(name, null);
  if (twin?.asset_class_id) throw new Error(`“${twin.label}” is already a class: pick it from the list`);
  const portfolio = classes?.[0]?.portfolio_id;
  if (!portfolio) throw new Error('no portfolio to put it in');
  const sort = Math.max(0, ...(classes || []).map(c => Number(c.sort) || 0)) + 10;
  const row = await insert('asset_classes', { portfolio_id: portfolio, name: name.trim(), sort });
  try {
    await loadLibraries(true);
    const lib = libraryOf('feature_classes');
    if (twin) await update('library_values', twin.id, { asset_class_id: row.id });
    else if (lib) await insert('library_values', { library_id: lib.id, code: freeCode(name), label: name.trim(), sort, active: true, asset_class_id: row.id });
    await loadLibraries(true);
  } catch (e) { toast(`${name} was added, but not to the Feature classes list: ${e.message}`, { error: true }); }
  return row;
}

// The form. kind 'feature' (with an optional parent) or 'asset'. existing: the names already there (for the warning).
// onSaved(result) gets the new code ('feature') or the asset_classes row ('asset'); onCancel puts the dropdown back.
export function newClassForm({ kind = 'feature', id, existing = [], onSaved, onCancel }) {
  const name = h('input', { id: `${id}-newname`, autocomplete: 'off', 'aria-describedby': `${id}-newwarn` });
  const tops = kind === 'feature' ? valuesOf('feature_classes').filter(v => !v.parent_id) : [];
  const parent = kind === 'feature' ? h('select', { id: `${id}-newparent` }, h('option', { value: '' }, '— none (a top class) —'),
    tops.map(t => h('option', { value: t.code }, t.label))) : null;
  const warn = h('p.form-hint', { id: `${id}-newwarn`, 'aria-live': 'polite' });
  const save = h('button.btn.primary.sm', { type: 'button' }, 'Add class');
  const cancel = h('button.btn.ghost.sm', { type: 'button', onClick: () => onCancel?.() }, 'Cancel');
  const names = () => [...new Set([...existing, ...valuesOf('feature_classes', { all: true }).map(v => v.label)])];
  loadLibraries();
  const check = () => {
    const near = closeTo(name.value, names());
    warn.textContent = near ? `Close to “${near}”, which is already a class. Pick that one instead unless this is different.` : '';
    warn.classList.toggle('form-msg', !!near);
  };
  name.addEventListener('input', check);
  name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } else if (e.key === 'Escape') { e.preventDefault(); onCancel?.(); } });
  save.addEventListener('click', async () => {
    const label = name.value.trim();
    if (!label) { warn.textContent = 'Give the class a name.'; warn.classList.add('form-msg'); name.focus(); return; }
    // the save refuses a name that's already a class (sameClass / asset_classes), with the reason shown here
    save.disabled = true; save.textContent = 'Adding…';
    try {
      const out = kind === 'feature' ? await saveFeatureClass(label, parent.value || null) : await saveAssetClass(label);
      toast(`New class: ${label}`);
      onSaved?.(out);
    } catch (e) { save.disabled = false; save.textContent = 'Add class'; warn.textContent = `Not added: ${e.message}`; warn.classList.add('form-msg'); }
  });
  const box = h('div.new-class', { role: 'group', 'aria-label': 'New class' },
    h('div.form-grid',
      h('div.form-field', h('label', { for: name.id }, 'New class name'), name),
      parent ? h('div.form-field', h('label', { for: parent.id }, 'Under (optional)'), parent) : null),
    warn, h('div.row-actions', save, cancel));
  queueMicrotask(() => name.focus());
  return box;
}
