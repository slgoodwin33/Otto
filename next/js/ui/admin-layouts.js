// Admin › Layouts (Samuel, Dec 26: "layout manager"): arrange what each kind of record shows in its side panel.
// Pick an asset class, an asset type (its additions) or an activity. Left: its sections and fields, dragged by the grip (or moved
// with the arrow buttons), moved between sections, captioned, taken out, or added from Structure. Right: a live preview on a
// real record of that kind (read-only). "Edit as JSON" stays for typing. Saving keeps one place per field: the layout stores
// paths (and a caption where it differs); a field typed in full in JSON that isn't in Structure yet is added there.
import { h, clear, toast, icon } from '../util.js';
import { select, insertMany, update } from '../api.js';
import { CLASS_LAYOUTS, ACTIVITIES, SIDE, layoutProblem, slimLayout, pointAtFields, storedFieldDef, fieldDef, mergeLayouts } from '../layouts.js';
import { loadFieldDefs, layoutView } from './layout-view.js';

// A field typed in full in a layout that isn't in `fields` yet: the row to add (scope from where its value is stored)
export function newFieldRow(f, owner, sort) {
  const src = f.path.split('.')[0];
  const where = /^asset\.attributes\./.test(f.path) ? (owner.table === 'asset_types' ? 'asset_type' : 'asset_class')
    : src === 'asset' || (src === 'task' && !/^task\.details\./.test(f.path)) ? 'record'
    : src === 'task' ? 'activity' : owner.table === 'asset_types' ? 'asset_type' : owner.table === 'asset_classes' ? 'asset_class' : 'record';
  return { key: f.path, label: f.label, type: f.type || 'text', unit: f.unit ?? null, digits: f.digits ?? null,
    options: Object.fromEntries([['values', f.values], ['cols', f.cols]].filter(([, v]) => v !== undefined)), scope: where,
    entity: where === 'record' ? src : null, asset_class_id: where === 'asset_class' ? owner.id : null,
    asset_type_id: where === 'asset_type' ? owner.id : null, activity_id: where === 'activity' ? owner.id : null, sort };
}

// Drag to reorder: the grip (.le-grip) of a direct child of `list`; pointer events, so it works with a finger on iPhone
export function sortable(list, onDrop) {
  list.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.le-grip');
    const item = grip?.parentElement?.closest('li');
    if (!grip || !item || item.parentElement !== list) return;
    e.preventDefault(); e.stopPropagation();
    grip.setPointerCapture?.(e.pointerId);
    const from = [...list.children].indexOf(item);
    item.classList.add('dragging');
    const move = ev => {
      const after = [...list.children].filter(x => x !== item).find(s => { const r = s.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      list.insertBefore(item, after || null);
    };
    const up = () => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      item.classList.remove('dragging');
      const to = [...list.children].indexOf(item);
      if (to !== from) onDrop(from, to);
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  });
}
const moveIn = (arr, from, to) => { const [x] = arr.splice(from, 1); arr.splice(to, 0, x); };
const clone = v => JSON.parse(JSON.stringify(v));

export function layoutsPage() {
  const body = h('div', h('p.muted', 'Loading…'));
  const ed = h('div.layout-editor');
  let items = [], classes = [], allFields = [], relabel = () => {};
  const load = async () => {
    try {
      const [cls, types, acts] = await Promise.all([
        select('asset_classes', { select: 'id,name,side_table,layout', order: 'name.asc' }),
        select('asset_types', { select: 'id,name,layout,group:asset_groups(class_id)', order: 'name.asc' }),
        select('activities', { select: 'id,name,layout', order: 'sort.asc,name.asc' }), loadFieldDefs()]);
      classes = cls.data || [];
      ({ data: allFields } = await select('fields', { select: 'key,label,scope,entity,asset_class_id,asset_type_id,activity_id,hidden', order: 'sort.asc' }).catch(() => ({ data: [] })));
      allFields ||= [];
      items = [
        ...classes.map(r => ({ ...r, table: 'asset_classes', group: 'Feature classes', starter: CLASS_LAYOUTS[r.name] })),
        ...(types.data || []).map(r => ({ ...r, table: 'asset_types', group: 'Asset types (adds to its class)', starter: null, classId: r.group?.class_id })),
        ...(acts.data || []).map(r => ({ ...r, table: 'activities', group: 'Activities', starter: ACTIVITIES.find(a => a.name === r.name)?.layout }))];
      relabel = () => [...pick.options].forEach(o => { const x = items[Number(o.value)]; o.textContent = `${x.name}${x.layout ? '' : ' (starter)'}`; });
      const pick = h('select#layout-pick', { onChange: e => open(items[Number(e.target.value)]) },
        [...new Set(items.map(i => i.group))].map(g => h('optgroup', { label: g },
          items.map((it, i) => it.group === g ? h('option', { value: i }, `${it.name}${it.layout ? '' : ' (starter)'}`) : null))));
      clear(body, h('div.form-field', h('label', { for: 'layout-pick' }, 'Layout of'), pick), ed);
      open(items[0]);
    } catch (e) { clear(body, h('p.error', 'Could not load the layouts.'), h('p.muted', e.message)); }
  };

  // the fields a layout of this kind can place: its own scope's first, then the record's, then the rest it can read
  const candidates = it => {
    const cls = it.table === 'asset_classes' ? it : classes.find(c => c.id === it.classId);
    const side = cls?.side_table ? SIDE[cls.side_table] : null;
    const srcs = it.table === 'activities' ? ['task', 'asset', 'vehicle'] : ['asset', side].filter(Boolean);
    const rank = f => it.table === 'activities' ? (f.activity_id === it.id ? 0 : f.entity === 'task' ? 1 : 2)
      : (f.asset_type_id === it.id || f.asset_class_id === cls?.id ? 0 : f.scope === 'record' ? 1 : 2);
    return allFields.filter(f => !f.hidden && srcs.includes(f.key.split('.')[0]) && (it.table === 'activities' || f.scope !== 'activity')
      && (f.scope !== 'asset_class' || f.asset_class_id === cls?.id || it.table === 'activities') && (f.scope !== 'asset_type' || f.asset_type_id === it.id))
      .sort((a, b) => rank(a) - rank(b));
  };

  // a real record of this kind for the preview: { ctx, note }
  const sample = async it => {
    try {
      if (it.table === 'activities') {
        const { data: [t] = [] } = await select('todos', { select: 'id,title,details,asset_id', activity_id: `eq.${it.id}`, limit: 1 });
        if (!t) return { ctx: { task: { id: 0, details: {} } }, note: `No task uses ${it.name} yet: the preview is empty.` };
        return { ctx: { task: t }, note: `Shown on ${t.title}` };
      }
      const cls = it.table === 'asset_classes' ? it : classes.find(c => c.id === it.classId);
      const filter = it.table === 'asset_types' ? { asset_type_id: `eq.${it.id}` } : { asset_class: `eq.${cls?.name}` };
      const { data: [a] = [] } = await select('v_asset_inventory', { select: 'id,item', ...filter, limit: 1 });
      if (!a) return { ctx: { asset: {} }, note: `Nothing of this kind yet: the preview is empty.` };
      const { data: [asset] = [] } = await select('assets', { select: '*', id: `eq.${a.id}`, limit: 1 });
      const ctx = { asset: asset || { id: a.id } };
      if (cls?.side_table) { const { data: [side] = [] } = await select(cls.side_table, { select: '*', asset_id: `eq.${a.id}`, limit: 1 }).catch(() => ({ data: [] })); ctx[SIDE[cls.side_table]] = side || null; }
      return { ctx, note: `Shown on ${a.item}` };
    } catch (e) { return { ctx: {}, note: `No preview: ${e.message}` }; }
  };

  const open = async it => {
    if (!it) return clear(ed);
    let draft = clone(it.layout || (it.starter ? slimLayout(it.starter) : { title: it.name, sections: [] }));
    let dirty = false;
    const status = h('p.muted');
    const msg = h('p.form-msg', { role: 'alert' });
    const arrange = h('div.le-arrange', { 'aria-label': 'Arrange' });
    const preview = h('div.le-preview');
    const previewNote = h('p.muted.small');
    const smp = sample(it);
    const setStatus = () => { status.textContent = dirty ? 'Changed, not saved yet.' : it.layout ? 'Saved in the database.' : it.starter ? 'Not saved yet: this is the starter layout. Save to keep changes.' : 'Empty: it uses its class’s layout as is. Add a section to add to it.'; };
    const changed = () => { dirty = true; setStatus(); drawArrange(); drawPreview(); };

    const drawPreview = async () => {
      const { ctx, note } = await smp;
      previewNote.textContent = note;
      const base = it.table === 'asset_types' ? (classes.find(c => c.id === it.classId)?.layout || CLASS_LAYOUTS[classes.find(c => c.id === it.classId)?.name]) : null;
      const shown = base ? mergeLayouts(base, draft) : draft;
      clear(preview, shown?.sections?.length ? layoutView(shown, ctx, { preview: true }) : h('p.muted', 'Nothing to show yet.'));
    };

    const fieldItem = (sec, si, f, fi) => {
      const def = fieldDef(f.path);
      const name = f.label || def?.label || f.path;
      const caption = h('input', { 'aria-label': `Caption for ${name} here (empty: ${def?.label || 'its own'})`, value: f.label ?? '', placeholder: def?.label || 'Caption',
        onChange: e => { const v = e.target.value.trim(); if (v && v !== def?.label) f.label = v; else delete f.label; changed(); } });
      const capBox = h('div.le-caption', { hidden: true }, caption);
      return h('li.le-field',
        h('span.le-grip', { 'aria-hidden': 'true', title: 'Drag to move' }, icon('grip', 16)),
        h('div.le-name', h('span', name, def ? null : h('span.badge', 'Not in Structure')), h('code.st-key', f.path)),
        h('div.le-tools',
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Caption ${name} differently here`, title: 'Caption', onClick: () => { capBox.hidden = !capBox.hidden; if (!capBox.hidden) caption.focus(); } }, icon('edit', 14)),
          draft.sections.length > 1 ? h('select.le-to', { 'aria-label': `Move ${name} to section`, onChange: e => {
            const to = Number(e.target.value); sec.fields.splice(fi, 1); draft.sections[to].fields.push(f); changed(); } },
            draft.sections.map((s, k) => h('option', { value: k, selected: k === si }, s.title || 'Untitled'))) : null,
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move ${name} up`, disabled: fi === 0, onClick: () => { moveIn(sec.fields, fi, fi - 1); changed(); } }, icon('up', 14)),
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move ${name} down`, disabled: fi === sec.fields.length - 1, onClick: () => { moveIn(sec.fields, fi, fi + 1); changed(); } }, icon('down', 14)),
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Take ${name} out of this layout (it stays in Structure)`, title: 'Take out', onClick: () => { sec.fields.splice(fi, 1); changed(); } }, icon('close', 14))),
        capBox);
    };
    const sectionItem = (sec, si) => {
      const fl = h('ul.le-fields', { 'aria-label': `Fields in ${sec.title || 'this section'}` }, sec.fields.map((f, fi) => fieldItem(sec, si, f, fi)));
      sortable(fl, (from, to) => { moveIn(sec.fields, from, to); changed(); });
      const placed = new Set(draft.sections.flatMap(s => s.fields.map(f => f.path)));
      const add = h('select', { 'aria-label': `Add a field to ${sec.title || 'this section'}`, onChange: e => { if (!e.target.value) return; sec.fields.push({ path: e.target.value }); changed(); } },
        h('option', { value: '' }, '+ Add a field…'), candidates(it).filter(f => !placed.has(f.key)).map(f => h('option', { value: f.key }, `${f.label} (${f.key})`)));
      return h('li.le-section',
        h('div.le-sec-head',
          h('span.le-grip', { 'aria-hidden': 'true', title: 'Drag to move the section' }, icon('grip', 16)),
          h('input.le-title', { value: sec.title || '', 'aria-label': 'Section title', placeholder: 'Section title', onChange: e => { sec.title = e.target.value.trim(); changed(); } }),
          sec.readonly ? h('span.badge', 'Read-only') : null,
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move section ${sec.title} up`, disabled: si === 0, onClick: () => { moveIn(draft.sections, si, si - 1); changed(); } }, icon('up', 14)),
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move section ${sec.title} down`, disabled: si === draft.sections.length - 1, onClick: () => { moveIn(draft.sections, si, si + 1); changed(); } }, icon('down', 14)),
          h('button.icon-btn.sm', { type: 'button', 'aria-label': `Take section ${sec.title} out of this layout`, onClick: () => {
            if (sec.fields.length && !confirm(`Take the section ${sec.title} and its ${sec.fields.length} fields out of this layout? The fields and their values stay.`)) return;
            draft.sections.splice(si, 1); changed(); } }, icon('close', 14))),
        fl, add);
    };
    const drawArrange = () => {
      const sl = h('ul.le-sections', draft.sections.map(sectionItem));
      sortable(sl, (from, to) => { moveIn(draft.sections, from, to); changed(); });
      clear(arrange, sl, h('button.btn.ghost.sm', { type: 'button', onClick: () => {
        draft.sections.push({ title: 'New section', fields: [] }); changed(); arrange.querySelector('.le-section:last-child .le-title')?.select(); } }, icon('plus', 14), 'Add a section'));
    };

    let typed = false;   // what he typed is never replaced by the toggle filling the box in (it can fire late)
    const text = h('textarea#layout-json.code', { rows: 14, spellcheck: false, onInput: () => { typed = true; } });
    const jsonBox = h('details.le-json', { onToggle: e => { if (e.target.open && !typed) text.value = JSON.stringify(draft, null, 2); if (!e.target.open) typed = false; } },
      h('summary', 'Edit as JSON'), h('div.form-field', h('label', { for: 'layout-json' }, 'Layout (JSON)'), text),
      h('button.btn.ghost.sm', { type: 'button', onClick: () => {
        try { const l = JSON.parse(text.value); const bad = layoutProblem(l, it.table === 'activities' ? ['task', 'asset', 'vehicle'] : undefined); if (bad) { msg.textContent = bad; return; }
          draft = l; msg.textContent = ''; changed(); } catch (e) { msg.textContent = `Not valid JSON: ${e.message}`; } } }, 'Use this JSON'));

    const save = async () => {
      let l = draft.sections.length ? draft : null;
      if (jsonBox.open && text.value.trim() && text.value !== JSON.stringify(draft, null, 2)) {   // typed JSON not applied yet: it wins
        try { l = JSON.parse(text.value); } catch (e) { msg.textContent = `Not valid JSON: ${e.message}`; return; }
      }
      if (l) { const bad = layoutProblem(l, it.table === 'activities' ? ['task', 'asset', 'vehicle'] : undefined); if (bad) { msg.textContent = bad; return; } }
      try {
        // one place per field: a new field is added to `fields`, then the layout keeps only paths (and captions where they differ)
        if (l) {
          await loadFieldDefs();
          const fresh = l.sections.flatMap(s => s.fields).filter(f => !storedFieldDef(f.path) && f.label);
          const seen = new Set(), rows = fresh.filter(f => !seen.has(f.path) && seen.add(f.path)).map((f, i) => newFieldRow(f, it, 20000 + i));
          if (rows.length) { await insertMany('fields', rows); await loadFieldDefs(true); }
          l = pointAtFields(l);
        }
        await update(it.table, it.id, { layout: l }); it.layout = l; toast(`${it.name} layout saved`); relabel(); open(it);
      } catch (e) { msg.textContent = `Not saved: ${e.message}`; }
    };

    setStatus(); drawArrange(); drawPreview();
    clear(ed, status,
      h('div.le-panes', h('section.le-pane', h('h3', 'Arrange'), arrange), h('section.le-pane', h('h3', 'Preview'), previewNote, preview)),
      jsonBox, msg,
      h('div.row-actions',
        h('button.btn.primary', { type: 'button', onClick: save }, 'Save'),
        h('button.btn.ghost', { type: 'button', onClick: () => open(it) }, 'Discard changes'),
        it.starter ? h('button.btn.ghost', { type: 'button', onClick: () => { draft = clone(slimLayout(it.starter)); changed(); } }, 'Start from the starter') : null));
  };
  load();
  return h('div.page', h('h2.page-title', 'Layouts'),
    h('p.muted', 'Every record of a kind shows the same Details: an asset its class’s layout (and its type’s additions), a task its activity’s. Drag fields by the grip, or use the arrows. Fields come from Structure.'), body);
}
