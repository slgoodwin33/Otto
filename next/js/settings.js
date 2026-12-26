// Settings that follow Samuel between devices (table app_settings, Dec 26; owner-only). Read once, cached.
// First one: google_maps_key, a browser key limited to Otto's web address (docs/proposals/admin-fields-layers-3d.md, step 5).
// It is typed in Admin › Settings and never written into the repo.
import { select, insert, update } from './api.js';

let cache = null;
export function loadSettings(force = false) {
  if (!cache || force) cache = select('app_settings', { select: 'id,key,value' })
    .then(({ data }) => new Map((data || []).map(r => [r.key, r])))
    .catch(e => { console.warn('app_settings', e.message); cache = null; return new Map(); });
  return cache;
}
export async function getSetting(key) { return (await loadSettings()).get(key)?.value ?? null; }
// Upsert by key: an existing row is updated (clearing sets its value to null; rows are never deleted)
export async function setSetting(key, value) {
  const all = await loadSettings(), row = all.get(key);
  if (row) await update('app_settings', row.id, { value, updated_at: new Date().toISOString() });
  else await insert('app_settings', { key, value });
  await loadSettings(true);
}
