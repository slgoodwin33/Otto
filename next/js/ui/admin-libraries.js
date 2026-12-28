// Admin › Libraries (Samuel, Dec 27: "a library manager in administration where I manage libraries/domains for fields"; B1, Dec 28).
// Like ArcGIS Pro domains: each library is a list of values (code stored, label shown) that lookup fields and layers use.
// Add a value, rename its label (renames it everywhere), reorder, put it under another (Land › Parcels), or retire it:
// a retired value is never deleted, so records that hold it keep their label; it's just not offered any more.
import { h, clear, toast, icon } from '../util.js';
import { insert, update, select } from '../api.js';
import { loadLibraries, libraries, codeFor } from '../libraries.js';
import { loadFieldDefs } from './layout-view.js';

export function librariesPage() {
  const body = h('div', h('p.muted', 'Loading…'));
  let cur = null, usedBy = [];
  const load = async (keep) => {
    try {
      await loadLibraries(true);
      const { data: f } = await select('fields', { select: 'id,label,library_id', 'library_id': 'not.is.null' }).catch(() => ({ data: [] }));
      usedBy = f || [];
      const { libs } = libraries();
      cur = libs.find(l => l.id === (keep ?? cur?.id)) || libs[0] || null;
      draw();
    } catch (e) { clear(body, h('p.error', 'Could not load the libraries.'), h('p.muted', e.message)); }
  };
  const save = async (table, id, patch, what) => {
    try { await update(table, id, { ...patch, updated_at: new Date().toISOString() }); toast(what); await load(); loadFieldDefs(true); return true; }
    catch (e) { toast(`Not saved: ${e.message}`, { error: true }); return false; }
  };
  const valueRow = (v, i, vals) => {
    const li = h('li.st-field.lib-value', { dataset: { value: v.code } });
    const parent = v.parent_id && vals.find(x => x.id === v.parent_id);
    const move = async d => {
      const j = i + d; if (j < 0 || j >= vals.length) return;
      const a = vals[i], b = vals[j];
      try { await Promise.all([update('library_values', a.id, { sort: b.sort === a.sort ? b.sort + d : b.sort }), update('library_values', b.id, { sort: a.sort })]); await load(); body.querySelector(`[data-value="${a.code}"] .st-row`)?.focus(); }
      catch (e) { toast(e.message, { error: true }); }
    };
    const shut = () => clear(li, h('div.ls-line',
      h('button.st-row', { type: 'button', 'aria-expanded': 'false', onClick: open },
        h('span.st-label', parent ? h('span.muted', `${parent.label} › `) : null, v.label, v.active ? null : h('span.badge', 'Retired')),
        h('code.st-key', v.code)),
      h('div.ls-order',
        h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move ${v.label} up`, disabled: i === 0, onClick: () => move(-1) }, icon('up', 16)),
        h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move ${v.label} down`, disabled: i === vals.length - 1, onClick: () => move(1) }, icon('down', 16)))));
    const open = () => {
      const id = `lv-${v.id}`, msg = h('p.form-msg', { role: 'alert' });
      const label = h('input', { id: `${id}-label`, value: v.label, required: true });
      const under = h('select', { id: `${id}-parent` }, h('option', { value: '' }, '(top level)'),
        vals.filter(x => x.id !== v.id && !x.parent_id).map(x => h('option', { value: String(x.id), selected: x.id === v.parent_id }, x.label)));
      clear(li, h('form.st-edit', { onSubmit: async e => {
        e.preventDefault();
        if (!label.value.trim()) { msg.textContent = 'A value needs a label.'; return label.focus(); }
        await save('library_values', v.id, { label: label.value.trim(), parent_id: Number(under.value) || null }, `${label.value.trim()} saved`);
      } },
        h('div.st-edit-head', h('code.st-key', `Stored as ${v.code}`), h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close without saving', onClick: shut }, icon('close', 16))),
        h('div.form-grid', h('div.form-field', h('label', { for: label.id }, 'Label'), label, h('span.form-hint', 'Renaming it renames it everywhere; records keep the code.')),
          h('div.form-field', h('label', { for: under.id }, 'Under'), under)),
        msg, h('div.row-actions', h('button.btn.primary', { type: 'submit' }, 'Save'),
          h('button.btn.ghost', { type: 'button', onClick: () => save('library_values', v.id, { active: !v.active }, v.active ? `${v.label} retired: no longer offered` : `${v.label} offered again`) },
            v.active ? 'Retire' : 'Offer again'),
          h('button.btn.ghost', { type: 'button', onClick: shut }, 'Cancel'))));
      label.focus();
    };
    shut();
    return li;
  };
  const addValue = vals => {
    const msg = h('p.form-msg', { role: 'alert' });
    const label = h('input#lib-new-label', { placeholder: 'e.g. Zoning', required: true });
    const under = h('select#lib-new-parent', h('option', { value: '' }, '(top level)'), vals.filter(x => !x.parent_id).map(x => h('option', { value: String(x.id) }, x.label)));
    return h('form.st-add', { onSubmit: async e => {
      e.preventDefault();
      const l = label.value.trim(); if (!l) { msg.textContent = 'Give the value a label.'; return label.focus(); }
      const twin = vals.find(x => x.label.trim().toLowerCase() === l.toLowerCase() && (x.parent_id || null) === (Number(under.value) || null));
      if (twin) { msg.textContent = `“${twin.label}” is already in this library${twin.active ? '' : ' (retired: offer it again instead)'}.`; return label.focus(); }
      let code = codeFor(l); for (let i = 2; vals.some(x => x.code === code); i++) code = `${codeFor(l)}_${i}`;
      try { await insert('library_values', { library_id: cur.id, code, label: l, active: true, parent_id: Number(under.value) || null, sort: (Math.max(0, ...vals.map(x => x.sort)) + 10) });
        toast(`${l} added to ${cur.name}`); await load(); loadFieldDefs(true); }
      catch (err) { msg.textContent = `Not added: ${err.message}`; }
    } }, h('h3', 'Add a value'),
      h('div.form-grid', h('div.form-field', h('label', { for: label.id }, 'Label'), label), h('div.form-field', h('label', { for: under.id }, 'Under'), under)),
      msg, h('button.btn.sm', { type: 'submit' }, icon('plus', 14), 'Add value'));
  };
  const addLibrary = () => {
    const msg = h('p.form-msg', { role: 'alert' });
    const name = h('input#lib-new-name', { placeholder: 'e.g. Condition', required: true });
    const kind = h('select#lib-new-kind', h('option', { value: 'coded' }, 'A list of values'), h('option', { value: 'range' }, 'A range (min to max)'));
    const min = h('input#lib-new-min', { type: 'number', step: 'any', placeholder: 'min' }), max = h('input#lib-new-max', { type: 'number', step: 'any', placeholder: 'max' });
    const range = h('div.form-grid', { hidden: true }, h('div.form-field', h('label', { for: min.id }, 'Smallest'), min), h('div.form-field', h('label', { for: max.id }, 'Largest'), max));
    kind.addEventListener('change', () => { range.hidden = kind.value !== 'range'; });
    return h('details.ol-add', h('summary', icon('plus', 14), 'New library'),
      h('form.ol-form', { onSubmit: async e => {
        e.preventDefault();
        const n = name.value.trim(); if (!n) { msg.textContent = 'Give the library a name.'; return name.focus(); }
        if (kind.value === 'range' && min.value === '' && max.value === '') { msg.textContent = 'A range needs a smallest or largest value.'; return min.focus(); }
        let key = codeFor(n); for (let i = 2; libraries().libs.some(l => l.key === key); i++) key = `${codeFor(n)}_${i}`;
        try { const lib = await insert('libraries', { key, name: n, kind: kind.value, min_value: min.value === '' ? null : Number(min.value), max_value: max.value === '' ? null : Number(max.value), sort: libraries().libs.length * 10 });
          toast(`${n} made`); await load(lib.id); }
        catch (err) { msg.textContent = `Not made: ${err.message}`; }
      } }, h('div.form-grid', h('div.form-field', h('label', { for: name.id }, 'Name'), name), h('div.form-field', h('label', { for: kind.id }, 'Kind'), kind)),
        range, msg, h('button.btn.primary', { type: 'submit' }, 'Make the library')));
  };
  const draw = () => {
    const { libs, values } = libraries();
    if (!libs.length) return clear(body, addLibrary(), h('p.empty-note', 'No libraries yet.'));
    const pick = h('select#library-pick', { 'aria-label': 'Library', onChange: e => { cur = libs.find(l => String(l.id) === e.target.value); draw(); } },
      libs.map(l => h('option', { value: String(l.id), selected: l.id === cur?.id }, l.name)));
    const vals = values.filter(v => v.library_id === cur.id);
    // children right under their parent
    const ordered = vals.filter(v => !v.parent_id).flatMap(p => [p, ...vals.filter(c => c.parent_id === p.id)]).concat(vals.filter(v => v.parent_id && !vals.some(p => p.id === v.parent_id)));
    const uses = usedBy.filter(f => f.library_id === cur.id).map(f => f.label);
    clear(body, h('div.form-field', h('label', { for: 'library-pick' }, 'Library'), pick),
      h('p.muted', cur.description || '', cur.kind === 'range' ? ` From ${cur.min_value ?? '…'} to ${cur.max_value ?? '…'}.` : '',
        uses.length ? ` Used by: ${uses.join(', ')}.` : cur.key === 'feature_classes' ? ' Used by every layer (Admin › Layers) and the Layers panel.' : cur.key === 'place_types' ? ' Used by My places (Landmarks).' : ''),
      cur.kind === 'coded' ? [h('ul.st-list', { 'aria-label': `${cur.name} values` }, ordered.map((v, i) => valueRow(v, i, ordered))), addValue(vals)] : null,
      addLibrary());
  };
  load();
  return h('div.page', h('h2.page-title', 'Libraries'),
    h('p.muted', 'Managed lists that fields and layers use, like domains in ArcGIS Pro. A record stores the code, so renaming a label renames it everywhere. Values are retired, never deleted.'), body);
}
