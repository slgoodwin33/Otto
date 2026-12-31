// Admin › Import history (split out of admin.js on Dec 31, TD-00198).
import { h, clear, date, dateTime, toast } from '../util.js';
import { select, update, removeWhere } from '../api.js';
import * as M from '../map.js';
import { gisHistorySection } from './admin-gis.js';

// ───────────── Import history ─────────────
export function historyPage() {
  const body = h('div', h('p.muted', 'Loading…'));
  const load = async () => {
    try {
      const { data } = await select('import_batches', { select: 'id,code,kind,file_name,row_count,created_at,undone_at,asset_type:asset_types(name)', order: 'created_at.desc', limit: 200 });
      clear(body, data.length ? h('div.table-wrap', h('table.data.dense', { 'aria-label': 'Imports' },
        h('thead', h('tr', ['Import', 'File', 'Asset type', 'Rows', 'When', ''].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', data.map(i => h('tr', h('td', i.code), h('td', i.file_name || ''), h('td', i.asset_type?.name || ''), h('td.num', String(i.row_count)),
          h('td.nowrap', dateTime(i.created_at)),
          h('td', i.undone_at ? h('span.muted', `Undone ${date(i.undone_at)}`) : h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
            if (!confirm(`Undo ${i.code}? This removes the ${i.row_count} assets it added. Assets you added any other way stay.`)) return;
            try {
              await removeWhere('assets', { import_batch_id: `eq.${i.id}` });
              await update('import_batches', i.id, { undone_at: new Date().toISOString() });
              toast(`Undid ${i.code}`); M.refresh(); load();
            } catch (e) { toast(e.message, { error: true }); }
          } }, 'Undo')))))))
        : h('p.muted', 'No imports yet.'));
    } catch (e) { clear(body, h('p.error', 'Could not load imports.'), h('p.muted', e.message)); }
  };
  load();
  return h('div.page', h('h2.page-title', 'Import history'), h('h3', 'Assets'), body, gisHistorySection());
}
