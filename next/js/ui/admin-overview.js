// Admin › Overview (split out of admin.js on Dec 31, TD-00198).
import { h, clear, dateTime } from '../util.js';
import { select, countRows } from '../api.js';
import * as M from '../map.js';

// ───────────── Overview ─────────────
export function overview() {
  const tiles = h('div.tiles');
  const recent = h('div', h('p.muted', 'Loading…'));
  const safeN = p => p.catch(() => null);
  Promise.all([
    safeN(countRows('assets')), safeN(countRows('v_asset_inventory', { lat: 'is.null' })), safeN(countRows('asset_types')),
    safeN(countRows('todos', { status: 'eq.open', activity_id: 'is.null' })), safeN(countRows('automations', { enabled: 'is.true' })),
    safeN(countRows('map_sets', { kind: 'in.(layer,work_layer)' }))
  ]).then(([assets, noLoc, types, noAct, autos, layers]) => {
    const tile = (label, href, n) => h('a.tile', { href }, h('span.tile-label', label), h('span.tile-num', n == null ? '—' : n.toLocaleString()));
    clear(tiles, tile('Assets', '#/assets/all', assets), tile('Assets with no location', '#/assets/all', noLoc),
      tile('Asset types', '#/admin/asset-types', types), tile('Open tasks with no activity', '#/plan/tasks', noAct),
      tile('Automations on', '#/admin/automations', autos), tile('Map and work layers', '#/map/layers', layers));
  });
  select('import_batches', { select: 'id,code,file_name,row_count,created_at,undone_at', order: 'created_at.desc', limit: 5 })
    .then(({ data }) => clear(recent, data.length ? h('ul.linked', data.map(i => h('li', `${i.code} · ${i.file_name || 'file'} · ${i.row_count} rows · ${dateTime(i.created_at)}${i.undone_at ? ' · undone' : ''}`)))
      : h('p.muted', 'No imports yet.')))
    .catch(() => clear(recent, h('p.muted', 'Imports unavailable.')));
  return h('div.page', h('h2.page-title', 'Administration'),
    h('p.muted', 'Load and organize your data. Otto has one user, so there are no users or roles to manage.'),
    tiles, h('section.block', h('h3', 'Last imports'), recent));
}
