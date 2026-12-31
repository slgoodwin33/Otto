// Admin › Activities: activities down, asset classes across (split out of admin.js on Dec 31, TD-00198).
import { h, clear, toast, icon } from '../util.js';
import { select, insert, update, updateWhere, removeWhere } from '../api.js';
import { routeFor } from '../modules.js';
import * as M from '../map.js';

// ───────────── Activities: activities down, asset classes across ─────────────
export function activitiesPage() {
  const body = h('div', h('p.muted', 'Loading…'));
  let acts = [], classes = [], links = [];
  const load = async () => {
    try {
      [{ data: acts }, { data: classes }, { data: links }] = await Promise.all([
        select('activities', { select: 'id,code,name,default_every_months,active', order: 'sort.asc,name.asc' }),
        select('asset_classes', { select: 'id,name', order: 'sort.asc,name.asc' }),
        select('activity_asset_classes', { select: 'activity_id,asset_class_id,every_months' })]);
      draw();
    } catch (e) { clear(body, h('p.error', 'Could not load the activity library.'), h('p.muted', e.message)); }
  };
  const linkOf = (a, c) => links.find(l => l.activity_id === a.id && l.asset_class_id === c.id);
  const tick = async (a, c, on) => {
    try {
      if (on) { await insert('activity_asset_classes', { activity_id: a.id, asset_class_id: c.id, every_months: a.default_every_months || null }); }
      else await removeWhere('activity_asset_classes', { activity_id: `eq.${a.id}`, asset_class_id: `eq.${c.id}` });
      await load();
    } catch (e) { toast(e.message, { error: true }); load(); }
  };
  const nameIn = h('input', { placeholder: 'e.g. Oil change', 'aria-label': 'New activity name' });
  const monthsIn = h('input', { type: 'number', min: 1, placeholder: 'months', 'aria-label': 'Default schedule in months (optional)', class: 'short' });
  const draw = () => clear(body,
    h('form.form-row.inline', { onSubmit: async e => {
      e.preventDefault();
      const name = nameIn.value.trim(); if (!name) return nameIn.focus();
      try { await insert('activities', { name, default_every_months: monthsIn.value ? Number(monthsIn.value) : null, sort: acts.length }); nameIn.value = ''; monthsIn.value = ''; load(); }
      catch (err) { toast(err.message, { error: true }); }
    } }, nameIn, monthsIn, h('button.btn.sm', { type: 'submit' }, icon('plus', 14), 'Add activity')),
    acts.length ? h('div.table-wrap.matrix', h('table.data.dense', { 'aria-label': 'Activities by feature class' },
      h('thead', h('tr', h('th', { scope: 'col' }, 'Activity'), h('th', { scope: 'col' }, 'Every (months)'),
        classes.map(c => h('th.center', { scope: 'col' }, c.name)))),
      h('tbody', acts.map(a => h('tr',
        h('th', { scope: 'row' }, h('a', { href: routeFor('activity', a.id) }, a.name)),
        h('td', h('input.short', { type: 'number', min: 1, value: a.default_every_months ?? '', 'aria-label': `${a.name}: default schedule in months`,
          onChange: async e => { try { await update('activities', a.id, { default_every_months: e.target.value ? Number(e.target.value) : null }); load(); } catch (err) { toast(err.message, { error: true }); } } })),
        classes.map(c => {
          const l = linkOf(a, c);
          return h('td.center', h('input', { type: 'checkbox', checked: !!l, 'aria-label': `${a.name} for ${c.name}`, onChange: e => tick(a, c, e.target.checked) }),
            l ? h('input.tiny', { type: 'number', min: 1, value: l.every_months ?? '', placeholder: a.default_every_months ?? '–', title: 'Every N months for this class',
              'aria-label': `${a.name} for ${c.name}: every N months`,
              onChange: async e => { try { await updateWhereLink(a, c, e.target.value); load(); } catch (err) { toast(err.message, { error: true }); } } }) : null);
        })))))) : h('p.empty-note', 'No activities yet. Add the kinds of work you do (Oil change, Repair, Inspection), then tick the feature classes each applies to.'));
  load();
  return h('div.page', h('h2.page-title', 'Activities'),
    h('p.muted', 'Tick an activity for a feature class to say it applies there. The months are its default schedule; Automations use them.'), body);
}
export function updateWhereLink(a, c, months) {
  return updateWhere('activity_asset_classes', { activity_id: `eq.${a.id}`, asset_class_id: `eq.${c.id}` }, { every_months: months ? Number(months) : null });
}
