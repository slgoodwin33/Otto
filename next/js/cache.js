// A small IndexedDB store for big imported GIS layers (a town of parcels is ~10,000 polygons, several MB): read once, kept on
// the phone, read again only when the layer changes (its row count or highest id differ). Nothing here is the source of
// truth: losing it only means downloading again.
const DB = 'otto-cache', STORE = 'layers';
let opening = null;
function db() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('no IndexedDB'));
  if (!opening) opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode), req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
};
export const cacheGet = key => tx('readonly', s => s.get(key)).catch(() => null);
export const cachePut = (key, value) => tx('readwrite', s => s.put(value, key)).catch(e => console.warn('cache', e?.message));
export const cacheDrop = key => tx('readwrite', s => s.delete(key)).catch(() => {});
