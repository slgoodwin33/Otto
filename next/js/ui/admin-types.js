// Admin › Structure › Classes, groups and types (Samuel, Dec 26: "structure manager"; "managing asset types").
// A tree: class › group › type, with how many assets each holds. Groups and types can be renamed, reordered, added, and a
// type moved to another group of the same class. Nothing is deleted. Classes are shown, not renamed: 7 saved map layers
// and parts of Otto (Vehicle, the car on the map, layouts) find a class by its name. A type isn't moved to another class
// either: its assets would change class and layout without anyone deciding it.
import { h, clear, toast, icon } from '../util.js';
import { select, insert, update } from '../api.js';

export function typesSection() {
  const box = h('section.block.types-admin');
  let classes = [], groups = [], types = [], counts = new Map(), openId = null;
  const load = async () => {
    try {
      const [c, g, t, inv] = await Promise.all([
        select('asset_classes', { select: 'id,code,name,sort', order: 'sort.asc,name.asc' }),
        select('asset_groups', { select: 'id,code,name,class_id,sort', order: 'sort.asc,name.asc' }),
        select('asset_types', { select: 'id,code,name,group_id,sort', order: 'sort.asc,name.asc' }),
        select('v_asset_inventory', { select: 'asset_type_id', limit: 20000 }).catch(() => ({ data: [] }))]);
      classes = c.data || []; groups = g.data || []; types = t.data || [];
      counts = new Map(); for (const r of inv.data || []) counts.set(r.asset_type_id, (counts.get(r.asset_type_id) || 0) + 1);
      draw();
    } catch (e) { clear(box, h('h3', 'Classes, groups and types'), h('p.error', `Could not load them: ${e.message}`)); }
  };
  const n = list => list.reduce((s, t) => s + (counts.get(t.id) || 0), 0);
  const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;

  // swap with the neighbour and renumber 10, 20… so the order stays distinct
  const reorder = async (table, list, i, d) => {
    const j = i + d; if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    try { await Promise.all(list.map((r, k) => r.sort === (k + 1) * 10 ? null : update(table, r.id, { sort: (k + 1) * 10 }).then(() => { r.sort = (k + 1) * 10; }))); draw(); }
    catch (e) { toast(e.message, { error: true }); load(); }
  };
  const rename = async (table, r, name, what) => {
    const v = name.trim();
    if (!v || v === r.name) return true;
    try { await update(table, r.id, { name: v }); toast(`${what} renamed to ${v}`); r.name = v; return true; }
    catch (e) { toast(`Not saved: ${e.message}`, { error: true }); return false; }
  };

  const typeRow = (t, i, list, g, cls) => {
    const li = h('li.ty-type');
    const label = `${t.name}`;
    if (openId === `t${t.id}`) {
      const name = h('input', { value: t.name, 'aria-label': `Name of the type ${t.name}` });
      const to = h('select', { 'aria-label': `Group of ${t.name}` }, groups.filter(x => x.class_id === cls.id).map(x => h('option', { value: x.id, selected: x.id === t.group_id }, x.name)));
      return clear(li, h('form.ty-edit', { onSubmit: async e => {
        e.preventDefault();
        if (!name.value.trim()) return name.focus();
        if (!(await rename('asset_types', t, name.value, 'Type'))) return;
        const gid = Number(to.value);
        if (gid !== t.group_id) { try { await update('asset_types', t.id, { group_id: gid }); t.group_id = gid; toast(`${t.name} moved to ${groups.find(x => x.id === gid)?.name}`); } catch (err) { toast(err.message, { error: true }); } }
        openId = null; draw();
      } }, name, to, h('button.btn.primary.sm', { type: 'submit' }, 'Save'), h('button.btn.ghost.sm', { type: 'button', onClick: () => { openId = null; draw(); } }, 'Cancel')));
    }
    return clear(li,
      h('button.ty-name', { type: 'button', 'aria-label': `Edit the type ${label}`, onClick: () => { openId = `t${t.id}`; draw(); box.querySelector('.ty-edit input')?.focus(); } },
        h('span', label), h('span.st-key', `${t.code || ''} · ${plural(counts.get(t.id) || 0, 'asset')}`)),
      h('span.ty-order',
        h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move ${label} up`, disabled: i === 0, onClick: () => reorder('asset_types', list, i, -1) }, icon('up', 14)),
        h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move ${label} down`, disabled: i === list.length - 1, onClick: () => reorder('asset_types', list, i, 1) }, icon('down', 14))));
  };
  const addInline = (what, onAdd) => {
    const input = h('input', { 'aria-label': `New ${what} name`, placeholder: `New ${what}` });
    return h('form.ty-add', { onSubmit: async e => { e.preventDefault(); const v = input.value.trim(); if (!v) return input.focus(); await onAdd(v); } },
      input, h('button.btn.ghost.sm', { type: 'submit' }, icon('plus', 14), `Add ${what}`));
  };
  const groupBlock = (g, i, list, cls) => {
    const ts = types.filter(t => t.group_id === g.id);
    const head = openId === `g${g.id}`
      ? (() => { const name = h('input', { value: g.name, 'aria-label': `Name of the group ${g.name}` });
          return h('form.ty-edit', { onSubmit: async e => { e.preventDefault(); if (!name.value.trim()) return name.focus(); if (await rename('asset_groups', g, name.value, 'Group')) { openId = null; draw(); } } },
            name, h('button.btn.primary.sm', { type: 'submit' }, 'Save'), h('button.btn.ghost.sm', { type: 'button', onClick: () => { openId = null; draw(); } }, 'Cancel')); })()
      : h('div.ty-group-head',
          h('button.ty-name', { type: 'button', 'aria-label': `Rename the group ${g.name}`, onClick: () => { openId = `g${g.id}`; draw(); box.querySelector('.ty-edit input')?.focus(); } },
            h('strong', g.name), h('span.st-key', `${plural(ts.length, 'type')} · ${plural(n(ts), 'asset')}`)),
          h('span.ty-order',
            h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move group ${g.name} up`, disabled: i === 0, onClick: () => reorder('asset_groups', list, i, -1) }, icon('up', 14)),
            h('button.icon-btn.sm', { type: 'button', 'aria-label': `Move group ${g.name} down`, disabled: i === list.length - 1, onClick: () => reorder('asset_groups', list, i, 1) }, icon('down', 14))));
    return h('li.ty-group', head,
      h('ul.ty-types', { 'aria-label': `Types in ${g.name}` }, ts.map((t, k) => typeRow(t, k, ts, g, cls))),
      addInline('type', async v => {
        try { const row = await insert('asset_types', { name: v, group_id: g.id, sort: ((ts.at(-1)?.sort) ?? 0) + 10 }); types.push({ ...(Array.isArray(row) ? row[0] : row), name: v, group_id: g.id }); toast(`${v} added to ${g.name}`); load(); }
        catch (e) { toast(`Not added: ${e.message}`, { error: true }); }
      }));
  };
  const draw = () => {
    const open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.cls));
    clear(box, h('h3', 'Classes, groups and types'),
      h('p.muted', 'Rename, reorder or add groups and types, or move a type to another group of its class. Nothing is deleted. Class names stay as they are: saved map layers and parts of Otto find a class by its name.'),
      classes.map(c => {
        const gs = groups.filter(g => g.class_id === c.id), all = types.filter(t => gs.some(g => g.id === t.group_id));
        return h('details.ty-class', { dataset: { cls: c.id }, open: open.has(String(c.id)) || openId != null && (gs.some(g => openId === `g${g.id}`) || all.some(t => openId === `t${t.id}`)) },
          h('summary', h('strong', c.name), h('span.st-key', `${plural(gs.length, 'group')} · ${plural(all.length, 'type')} · ${plural(n(all), 'asset')}`)),
          h('ul.ty-groups', gs.map((g, i) => groupBlock(g, i, gs, c))),
          addInline('group', async v => {
            try { await insert('asset_groups', { name: v, class_id: c.id, sort: ((gs.at(-1)?.sort) ?? 0) + 10 }); toast(`${v} added to ${c.name}`); load(); }
            catch (e) { toast(`Not added: ${e.message}`, { error: true }); }
          }));
      }));
  };
  clear(box, h('h3', 'Classes, groups and types'), h('p.muted', 'Loading…'));
  load();
  return box;
}
