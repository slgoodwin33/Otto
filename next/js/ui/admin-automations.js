// Admin › Automations (split out of admin.js on Dec 31, TD-00198).
import { h, clear, dateTime, toast, icon } from '../util.js';
import { select, insert, update, rpc } from '../api.js';
import { SOURCES } from '../sources.js';
import { routeFor } from '../modules.js';
import { conditionEditor } from './layerpanel.js';
import * as M from '../map.js';
import { field, slug } from './admin.js';

// ───────────── Automations (OpenGov-style) ─────────────
export const OP_WORDS = { eq: 'is', neq: 'is not', contains: 'contains', gt: '>', lt: '<', empty: 'is empty', filled: 'is filled in' };
export function describe(a, classes, acts) {
  const cls = classes.find(c => c.id === a.asset_class_id)?.name;
  const conds = (a.conditions || []).map(c => `${c.field} ${OP_WORDS[c.op] || c.op} ${c.value ?? ''}`.trim());
  return {
    trigger: a.kind === 'schedule' ? (a.trigger?.every_months ? `Every ${a.trigger.every_months} months` : 'No schedule yet') : 'When an asset is saved',
    applies: [cls ? `${cls} assets` : 'All assets', ...conds].join(' · '),
    makes: a.kind === 'schedule' ? `Task: ${a.action?.title || a.name}${a.action?.activity_id ? ` (${acts.find(x => x.id === Number(a.action.activity_id))?.name || 'activity'})` : ''}`
      : `Sets ${a.action?.set || '?'} = ${a.action?.formula || '?'}`
  };
}

export function automationsPage(nav) {
  const body = h('div', h('p.muted', 'Loading…'));
  let autos = [], classes = [], acts = [], adding = false, openHist = null;
  const load = async () => {
    try {
      [{ data: autos }, { data: classes }, { data: acts }] = await Promise.all([
        select('automations', { select: '*', order: 'created_at.asc' }),
        select('asset_classes', { select: 'id,name', order: 'sort.asc,name.asc' }),
        select('activities', { select: 'id,name,default_every_months', order: 'name.asc' })]);
      draw();
    } catch (e) { clear(body, h('p.error', 'Could not load automations.'), h('p.muted', e.message)); }
  };
  const runs = async (a, box) => {
    try {
      const { data } = await select('automation_runs', { select: 'id,ran_at,status,made_table,made_id,note', automation_id: `eq.${a.id}`, order: 'ran_at.desc', limit: 50 });
      const ENT = { todos: 'task', assets: 'asset' };
      clear(box, data.length ? h('ul.linked', data.map(r => h('li', h('span.muted', `${dateTime(r.ran_at)} · `),
        r.made_id && ENT[r.made_table] ? h('a', { href: routeFor(ENT[r.made_table], r.made_id) }, r.note || `${r.made_table} #${r.made_id}`) : (r.note || r.status))))
        : h('p.muted', 'No runs yet.'));
    } catch (e) { clear(box, h('p.muted', e.message)); }
  };
  const draw = () => clear(body,
    h('div.row-actions', h('button.btn.sm', { type: 'button', 'aria-expanded': String(adding), onClick: () => { adding = !adding; draw(); } }, icon('plus', 14), 'New automation')),
    adding ? newForm() : null,
    autos.length ? h('div.table-wrap', h('table.data.dense', { 'aria-label': 'Automations' },
      h('thead', h('tr', ['On', 'Automation', 'Trigger', 'Applies to', 'What it makes', 'Last run', 'Next run', ''].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', autos.flatMap(a => {
        const d = describe(a, classes, acts);
        const hist = h('div.auto-hist');
        const tr = h('tr',
          h('td', h('input', { type: 'checkbox', checked: a.enabled, 'aria-label': `${a.name} on`,
            onChange: async e => { try { await update('automations', a.id, { enabled: e.target.checked }); load(); } catch (err) { toast(err.message, { error: true }); } } })),
          h('td', h('strong', a.name), h('div.muted.small', a.code)), h('td', d.trigger), h('td', d.applies), h('td', d.makes),
          h('td.nowrap', a.last_run_at ? dateTime(a.last_run_at) : '—'), h('td.nowrap', a.kind === 'schedule' && a.enabled ? (a.next_run_at ? dateTime(a.next_run_at) : 'Tonight') : '—'),
          h('td.nowrap',
            a.kind === 'schedule' ? h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
              try { const n = await rpc('run_automation_now', { p_id: a.id }); toast(n ? `Made ${n} ${n === 1 ? 'task' : 'tasks'}` : 'Nothing due: no new tasks'); load(); }
              catch (e) { toast(e.message, { error: true }); }
            } }, 'Run now') : null,
            h('button.btn.ghost.sm', { type: 'button', 'aria-expanded': String(openHist === a.id), onClick: () => { openHist = openHist === a.id ? null : a.id; draw(); } }, 'History')));
        if (openHist === a.id) runs(a, hist);
        return [tr, openHist === a.id ? h('tr.sub', h('td', { colspan: 8 }, hist)) : null];
      })))) : h('p.empty-note', 'No automations yet. Two kinds: a schedule (an oil change every 5 months makes a task on each car) and a field calculation (sets one of the asset\'s fields from a formula over its other fields).'));

  function newForm() {
    const st = { kind: 'schedule', name: '', classId: '', conditions: [], months: '', title: '', activity: '', set: '', formula: '', test: '' };
    const box = h('form.add-form', { onSubmit: async e => {
      e.preventDefault();
      if (!st.name.trim()) return toast('Name the automation', { error: true });
      if (st.kind === 'schedule' && !Number(st.months)) return toast('Say how often, in months', { error: true });
      if (st.kind === 'field_calc' && (!st.set.trim() || !st.formula.trim())) return toast('Say which field to set and the formula', { error: true });
      try {
        await insert('automations', { name: st.name.trim(), kind: st.kind, enabled: true, asset_class_id: st.classId ? Number(st.classId) : null,
          conditions: st.conditions.filter(c => c.field && (['empty', 'filled'].includes(c.op) || String(c.value ?? '') !== '')),
          trigger: st.kind === 'schedule' ? { every_months: Number(st.months) } : { on: 'save' },
          action: st.kind === 'schedule' ? { make: 'task', title: st.title.trim() || st.name.trim(), activity_id: st.activity ? Number(st.activity) : null }
            : { set: slug(st.set), formula: st.formula.trim() } });
        adding = false; toast(`Added ${st.name.trim()}`); load();
      } catch (err) { toast(`Could not add: ${err.message}`, { error: true }); }
    } });
    const fill = () => clear(box,
      h('fieldset.kind-pick', h('legend.form-label', 'Kind'),
        [['schedule', 'Scheduled: makes a task on a schedule'], ['field_calc', 'Field calculation: sets a field from a formula']].map(([k, l]) =>
          h('label.radio', h('input', { type: 'radio', name: 'akind', value: k, checked: st.kind === k, onChange: () => { st.kind = k; fill(); } }), l))),
      h('div.form-grid',
        field('Name', h('input', { value: st.name, onInput: e => { st.name = e.target.value; } })),
        field('Feature class', h('select', { onChange: e => { st.classId = e.target.value; } }, h('option', { value: '' }, 'All classes'),
          classes.map(c => h('option', { value: c.id, selected: String(c.id) === st.classId }, c.name))))),
      h('p.form-label', 'Only assets where'), conditionEditor(SOURCES.assets, st.conditions, w => { st.conditions = w; }),
      st.kind === 'schedule' ? h('div.form-grid',
        field('Every (months)', h('input', { type: 'number', min: 1, value: st.months, onInput: e => { st.months = e.target.value; } }), 'Mileage schedules come later.'),
        field('Task title', h('input', { value: st.title, placeholder: 'Oil change', onInput: e => { st.title = e.target.value; } })),
        field('Activity', h('select', { onChange: e => { st.activity = e.target.value; const a = acts.find(x => String(x.id) === e.target.value); if (a?.default_every_months && !st.months) { st.months = String(a.default_every_months); fill(); } } },
          h('option', { value: '' }, 'None'), acts.map(a => h('option', { value: a.id, selected: String(a.id) === st.activity }, a.name)))))
      : [h('div.form-grid',
          field('Field to set', h('input', { value: st.set, placeholder: 'replacement_cost', onInput: e => { st.set = e.target.value; } })),
          field('Formula', h('input', { value: st.formula, placeholder: 'price * quantity', onInput: e => { st.formula = e.target.value; } }),
            'Use the asset\'s field keys, numbers, + − × ÷ ^ ( ) and sqrt, abs, round, power. Example: price * quantity.')),
        h('div.form-row.inline',
          h('label.sr-only', { for: 'fxTest' }, 'Test values as JSON'),
          h('input#fxTest', { value: st.test, placeholder: '{"price": 20, "quantity": 3}', onInput: e => { st.test = e.target.value; } }),
          h('button.btn.ghost.sm', { type: 'button', onClick: async e => {
            let vals; try { vals = JSON.parse(st.test || '{}'); } catch { return toast('Test values must be JSON, e.g. {"price": 20}', { error: true }); }
            try { const v = await rpc('eval_formula', { formula: st.formula, vals }); toast(v == null ? 'The formula did not give a number (check the keys and symbols)' : `= ${Number(v).toLocaleString()}`); }
            catch (err) { toast(err.message, { error: true }); }
          } }, 'Test formula'))],
      h('div.row-actions', h('button.btn.primary.sm', { type: 'submit' }, 'Add automation'),
        h('button.btn.ghost.sm', { type: 'button', onClick: () => { adding = false; draw(); } }, 'Cancel')));
    fill();
    return box;
  }
  load();
  return h('div.page', h('h2.page-title', 'Automations'),
    h('p.muted', 'Each automation has a trigger, conditions and an action. Scheduled ones run every morning (and on "Run now"); field calculations run when an asset is saved.'), body);
}
