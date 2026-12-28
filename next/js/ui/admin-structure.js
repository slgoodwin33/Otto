// Admin › Structure (Samuel, Dec 26: "structure manager"): what Otto's records are made of, and every field in one place.
// Pick a scope (every asset, every task, an asset class and its types, an activity); its fields are listed with their type.
// Tap a field to change its label, type, unit, choices or help, or hide it. Add a field: it gets a key from where it is
// stored (the class's side table, the asset's own attributes, or the task's details). Nothing is ever deleted: a field with
// data says how many records hold a value, and hiding is how a field goes away (the values stay).
import { h, clear, toast, icon, humanize } from '../util.js';
import { select, insert, update, countRows } from '../api.js';
import { TYPES, SIDE, TABLES } from '../layouts.js';
import { loadFieldDefs, LINKABLE } from './layout-view.js';
import { ENTITIES } from '../modules.js';
import { compile, CALC_FUNCTIONS } from '../calc.js';
import { typesSection } from './admin-types.js';
import { loadLibraries, libraries, codeFor } from '../libraries.js';

// Field types like ArcGIS Pro / OpenGov (Samuel, Dec 26; B2, Dec 28): Lookup is tied to a library (Admin › Libraries)
export const TYPE_LABEL = { text: 'Text', note: 'Long text', int: 'Whole number', num: 'Decimal', year: 'Year', date: 'Date', datetime: 'Date and time', bool: 'Yes / no',
  lookup: 'Lookup (library)', choice: 'Choice (its own list)', usd: 'Money (dollars)', cents: 'Money (cents)', url: 'Web address', email: 'Email', phone: 'Phone',
  list: 'List', records: 'Rows', photo: 'Photo', location: 'Location (on the map)', record: 'Linked record', calc: 'Calculated' };
const TYPE_ORDER = ['text', 'note', 'int', 'num', 'usd', 'cents', 'date', 'datetime', 'year', 'bool', 'lookup', 'record', 'calc', 'photo', 'location', 'list', 'records', 'choice', 'url', 'email', 'phone'];
const typeOptions = cur => [...TYPE_ORDER, ...TYPES.filter(t => !TYPE_ORDER.includes(t))].filter(t => TYPES.includes(t)).map(t => h('option', { value: t, selected: t === cur }, TYPE_LABEL[t] || t));
export const slug = s => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s]/g, '').trim().replace(/\s+/g, '_').replace(/^(\d)/, '_$1').slice(0, 48);

// Where a new field of this scope stores its value
export function keyFor(scope, label) {
  const k = slug(label);
  if (!k) return null;
  if (scope.kind === 'activity') return `task.details.${k}`;
  if (scope.kind === 'record') return `${scope.entity}.${k}`;            // a column: only for fields that already exist
  if (scope.kind === 'asset_class' && scope.side) return `${SIDE[scope.side]}.specs.${k}`.replace(/^(instrument|clothing)\.specs\./, 'asset.attributes.');
  return `asset.attributes.${k}`;
}
// How many records hold a value for a field (PostgREST JSON path filters: specs->engine->>horsepower)
export function countFilter(key) {
  const [src, col, ...rest] = key.split('.');
  const table = TABLES[src];
  if (!table || !col) return null;
  const path = rest.length ? `${col}${rest.slice(0, -1).map(p => `->${p}`).join('')}->>${rest.at(-1)}` : col;
  return { table, filter: { [path]: 'not.is.null' } };
}

export function structurePage() {
  const body = h('div', h('p.muted', 'Loading…'));
  let fields = [], classes = [], groups = [], types = [], acts = [], scopes = [], current = null;
  const load = async () => {
    try {
      [{ data: fields }, { data: classes }, { data: groups }, { data: types }, { data: acts }] = await Promise.all([
        select('fields', { select: '*', order: 'sort.asc,id.asc' }),
        select('asset_classes', { select: 'id,name,side_table', order: 'sort.asc,name.asc' }),
        select('asset_groups', { select: 'id,name,class_id', order: 'sort.asc,name.asc' }),
        select('asset_types', { select: 'id,name,group_id', order: 'name.asc' }),
        select('activities', { select: 'id,name', order: 'sort.asc,name.asc' })]);
      scopes = [
        { id: 'record:asset', kind: 'record', entity: 'asset', name: 'Every asset', group: 'Records', match: f => f.scope === 'record' && f.entity === 'asset' },
        { id: 'record:task', kind: 'record', entity: 'task', name: 'Every task', group: 'Records', match: f => f.scope === 'record' && f.entity === 'task' },
        ...classes.flatMap(c => [
          { id: `class:${c.id}`, kind: 'asset_class', classId: c.id, side: c.side_table, name: c.name, group: 'Feature classes', match: f => f.scope === 'asset_class' && f.asset_class_id === c.id },
          ...groups.filter(g => g.class_id === c.id).flatMap(g => types.filter(t => t.group_id === g.id).map(t => ({
            id: `type:${t.id}`, kind: 'asset_type', typeId: t.id, name: `${c.name} › ${g.name} › ${t.name}`, group: 'Asset types', match: f => f.scope === 'asset_type' && f.asset_type_id === t.id })))]),
        ...acts.map(a => ({ id: `act:${a.id}`, kind: 'activity', actId: a.id, name: a.name, group: 'Activities', match: f => f.scope === 'activity' && f.activity_id === a.id }))];
      current = scopes.find(s => s.id === current?.id) || scopes.find(s => fields.some(s.match)) || scopes[0];
      draw();
    } catch (e) { clear(body, h('p.error', 'Could not load the fields.'), h('p.muted', e.message)); }
  };

  const fieldRow = f => {
    const li = h('li.st-field');
    const shut = () => clear(li, h('button.st-row', { type: 'button', 'aria-expanded': 'false', onClick: open },
      h('span.st-label', f.label, f.hidden ? h('span.badge', 'Hidden') : null),
      h('span.st-type', TYPE_LABEL[f.type] || f.type, f.unit ? ` · ${f.unit}` : ''), h('code.st-key', f.key)));
    const open = async () => {
      const id = `st-${f.id}`, msg = h('p.form-msg', { role: 'alert' }), used = h('p.muted.st-used', 'Counting records that hold a value…');
      const label = h('input', { id: `${id}-label`, value: f.label, required: true });
      const type = h('select', { id: `${id}-type` }, typeOptions(f.type));
      await loadLibraries();
      const library = h('select', { id: `${id}-library` }, h('option', { value: '' }, 'Choose a library…'),
        libraries().libs.filter(l => l.kind === 'coded').map(l => h('option', { value: String(l.id), selected: l.id === f.library_id }, l.name)));
      const libraryBox = h('div.form-field', h('label', { for: library.id }, 'Library'), library, h('span.form-hint', 'Its values are managed in Admin › Libraries.'));
      const unit = h('input', { id: `${id}-unit`, value: f.unit ?? '', placeholder: 'e.g. mi, hp, in' });
      const values = h('textarea', { id: `${id}-values`, rows: 4, placeholder: 'One choice per line' }, (f.options?.values || []).join('\n'));
      const help = h('input', { id: `${id}-help`, value: f.help ?? '', placeholder: 'A short hint shown with the field' });
      const hidden = h('input', { id: `${id}-hidden`, type: 'checkbox', checked: !!f.hidden });
      // a choice with its own values can become a library (ArcGIS: a domain): the values are copied, the field points at it
      const toLibrary = h('button.btn.ghost.sm', { type: 'button', hidden: f.type !== 'choice' || !(f.options?.values || []).length, onClick: async () => {
        if (!confirm(`Make a library "${f.label}" from its ${(f.options?.values || []).length} choices? The field becomes a lookup on it; records keep their values.`)) return;
        try {
          const taken = new Set(libraries().libs.map(l => l.key));
          let key = codeFor(f.label); for (let i = 2; taken.has(key); i++) key = `${codeFor(f.label)}_${i}`;
          const lib = await insert('libraries', { key, name: f.label, kind: 'coded', description: `Made from the field ${f.key}`, sort: 100 });
          const { insertMany } = await import('../api.js');
          await insertMany('library_values', (f.options.values || []).map((v, i) => ({ library_id: lib.id, code: String(v), label: humanize(String(v).replace(/_/g, ' ')), sort: i * 10, active: true })));
          const patch = { type: 'lookup', library_id: lib.id, updated_at: new Date().toISOString() };
          await update('fields', f.id, patch); Object.assign(f, patch);
          await loadFieldDefs(true); toast(`${f.label} is now a lookup on its own library`); shut();
        } catch (err) { msg.textContent = `Not made: ${err.message}`; }
      } }, 'Make this a library');
      const choiceBox = h('div.form-field', h('label', { for: values.id }, 'Choices'), values, toLibrary);
      // a linked record: which kind it links to; a calculated field: its formula, checked as it's typed
      const target = h('select', { id: `${id}-target` }, h('option', { value: '' }, 'Choose…'),
        LINKABLE.map(k => h('option', { value: k, selected: f.options?.target === k }, ENTITIES[k]?.label || humanize(k))));
      const targetBox = h('div.form-field', h('label', { for: target.id }, 'Links to'), target);
      const formula = h('input.code', { id: `${id}-formula`, value: f.options?.formula ?? '', spellcheck: false, placeholder: '{asset.estimated_value} - {asset.purchase_price}' });
      const fHint = h('span.form-hint', { id: `${id}-formula-hint` });
      const checkFormula = () => {
        if (!formula.value.trim()) { fHint.textContent = `Name fields by their key in braces. Functions: ${CALC_FUNCTIONS.join(', ')}.`; return null; }
        try { const c = compile(formula.value); const unknown = c.refs.filter(k => !fields.some(x => x.key === k) && !/^(asset|task|vehicle|electronics|instrument|clothing)\.[a-z_]+$/.test(k));
          fHint.textContent = unknown.length ? `Not a field in Structure: ${unknown.join(', ')} (it shows — until it is)` : `Uses ${c.refs.length ? c.refs.join(', ') : 'no fields'}. Never stored: worked out each time.`; return null; }
        catch (err) { fHint.textContent = err.message; return err.message; }
      };
      formula.setAttribute('aria-describedby', fHint.id);
      formula.addEventListener('input', checkFormula); checkFormula();
      const formulaBox = h('div.form-field.wide', h('label', { for: formula.id }, 'Formula'), formula, fHint);
      const sync = () => { libraryBox.hidden = type.value !== 'lookup'; choiceBox.hidden = type.value !== 'choice'; targetBox.hidden = type.value !== 'record'; formulaBox.hidden = type.value !== 'calc'; };
      type.addEventListener('change', sync); sync();
      let inUse = 0;
      const cf = countFilter(f.key);
      if (cf) countRows(cf.table, cf.filter).then(n => { inUse = n; used.textContent = n ? `${n} record${n === 1 ? '' : 's'} hold a value.` : 'No record holds a value yet.'; })
        .catch(() => { used.textContent = ''; });
      else used.textContent = '';
      clear(li, h('form.st-edit', { onSubmit: async e => {
        e.preventDefault();
        const patch = { label: label.value.trim(), type: type.value, unit: unit.value.trim() || null, help: help.value.trim() || null, hidden: hidden.checked,
          options: { ...(f.options || {}), values: type.value === 'choice' ? values.value.split('\n').map(s => s.trim()).filter(Boolean) : undefined } };
        if (!patch.label) { msg.textContent = 'A field needs a label.'; return label.focus(); }
        if (patch.type === 'choice' && !patch.options.values.length) { msg.textContent = 'A choice needs at least one value.'; return values.focus(); }
        if (patch.options.values === undefined) delete patch.options.values;
        delete patch.options.target; delete patch.options.formula;
        patch.library_id = patch.type === 'lookup' ? Number(library.value) || null : f.library_id ?? null;
        if (patch.type === 'lookup' && !patch.library_id) { msg.textContent = 'Choose the library this lookup uses.'; return library.focus(); }
        if (patch.type === 'record') { if (!target.value) { msg.textContent = 'Choose what kind of record it links to.'; return target.focus(); } patch.options.target = target.value; }
        if (patch.type === 'calc') { const bad = formula.value.trim() ? checkFormula() : 'A calculated field needs a formula.'; if (bad) { msg.textContent = bad; return formula.focus(); } patch.options.formula = formula.value.trim(); }
        if (patch.type !== f.type && inUse && !confirm(`${inUse} record${inUse === 1 ? '' : 's'} already hold a value for ${f.label}. Changing its type from ${TYPE_LABEL[f.type]} to ${TYPE_LABEL[patch.type]} doesn't convert them. Change it?`)) return;
        try {
          await update('fields', f.id, { ...patch, updated_at: new Date().toISOString() });
          Object.assign(f, patch); await loadFieldDefs(true); toast(`${f.label} saved`); shut();
        } catch (err) { msg.textContent = `Not saved: ${err.message}`; }
      } },
        h('div.st-edit-head', h('code.st-key', f.key), h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close without saving', onClick: shut }, icon('close', 16))),
        h('div.form-field', h('label', { for: label.id }, 'Label'), label),
        h('div.form-grid', h('div.form-field', h('label', { for: type.id }, 'Type'), type), h('div.form-field', h('label', { for: unit.id }, 'Unit'), unit)),
        libraryBox, choiceBox, targetBox, formulaBox,
        h('div.form-field', h('label', { for: help.id }, 'Help'), help),
        h('label.check', hidden, ' Hidden (its values stay; it stops showing in panels)'),
        used, msg,
        h('div.row-actions', h('button.btn.primary', { type: 'submit' }, 'Save'), h('button.btn.ghost', { type: 'button', onClick: shut }, 'Cancel'))));
      label.focus();
    };
    shut();
    return li;
  };

  const addForm = () => {
    if (current.kind === 'record') return h('p.muted', 'Every asset and every task have the columns their tables have. Add a field to a feature class, a type or an activity.');
    const msg = h('p.form-msg', { role: 'alert' });
    const label = h('input', { id: 'st-new-label', placeholder: 'e.g. Tire brand', required: true });
    const type = h('select', { id: 'st-new-type' }, typeOptions('text'));
    const where = h('p.muted.st-where');
    const show = () => { const k = keyFor(current, label.value); where.textContent = k ? `Stored as ${k}` : ''; };
    label.addEventListener('input', show);
    return h('form.st-add', { onSubmit: async e => {
      e.preventDefault();
      const key = keyFor(current, label.value);
      if (!key) { msg.textContent = 'Give the field a label.'; return label.focus(); }
      if (fields.some(f => f.key === key)) { msg.textContent = `There is already a field stored as ${key}.`; return; }
      const row = { key, label: label.value.trim(), type: type.value, scope: current.kind, options: type.value === 'choice' ? { values: [] } : {},
        asset_class_id: current.classId ?? null, asset_type_id: current.typeId ?? null, activity_id: current.actId ?? null, sort: fields.length + 1 };
      if (row.type === 'choice' || row.type === 'lookup') row.type = 'text';   // a choice gets its values / a lookup its library next; text until then
      try { await insert('fields', row); await loadFieldDefs(true); toast(`${row.label} added. Add it to a layout to show it in panels.`); await load(); }
      catch (err) { msg.textContent = `Not added: ${err.message}`; }
    } }, h('h3', 'Add a field'),
      h('div.form-grid', h('div.form-field', h('label', { for: label.id }, 'Label'), label), h('div.form-field', h('label', { for: type.id }, 'Type'), type)),
      where, msg, h('button.btn.sm', { type: 'submit' }, icon('plus', 14), 'Add field'));
  };

  const draw = () => {
    const pick = h('select#structure-pick', { 'aria-label': 'Which records', onChange: e => { current = scopes.find(s => s.id === e.target.value); draw(); } },
      [...new Set(scopes.map(s => s.group))].map(g => h('optgroup', { label: g },
        scopes.filter(s => s.group === g).map(s => h('option', { value: s.id, selected: s === current }, `${s.name} (${fields.filter(s.match).length})`)))));
    const mine = fields.filter(current.match);
    clear(body, h('div.form-field', h('label', { for: 'structure-pick' }, 'Fields of'), pick),
      mine.length ? h('ul.st-list', { 'aria-label': `Fields of ${current.name}` }, mine.map(fieldRow))
        : h('p.empty-note', `${current.name} has no fields of its own yet.`),
      addForm());
  };
  load();
  return h('div.page', h('h2.page-title', 'Structure'),
    h('p.muted', 'Every field, defined once: its label, type, unit and choices. Layouts place fields; panels, tables and imports read them from here. Nothing is deleted: hide a field to stop showing it.'), body, typesSection());
}
