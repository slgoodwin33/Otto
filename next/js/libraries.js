// Libraries (domains, B1, Dec 28; after ArcGIS coded-value domains): managed lists of code + label shared by fields and layers.
// A record stores the code; the label is shown (renaming a label renames it everywhere). Values are retired, never deleted.
//   feature_classes: what every asset and layer is (the asset classes, plus Land › Parcels, Landmarks…)
//   place_types:     what a place in My places is (Landmarks are places of some of these)
import { select } from './api.js';

let snap = { libs: [], values: [] }, loading = null;
export function loadLibraries(force = false) {
  if (!loading || force) loading = Promise.all([
    select('libraries', { select: 'id,key,name,kind,min_value,max_value,description,sort', order: 'sort.asc,id.asc' }),
    select('library_values', { select: 'id,library_id,code,label,sort,active,color,icon,parent_id,asset_class_id', order: 'sort.asc,id.asc', limit: 5000 })])
    .then(([{ data: libs }, { data: values }]) => (snap = { libs: libs || [], values: values || [] }))
    .catch(e => { console.warn('libraries', e.message); loading = null; return snap; });
  return loading;
}
export const libraries = () => snap;
export const libraryOf = ref => snap.libs.find(l => l.id === ref || l.key === ref) || null;
// a library's values, in order; active only unless asked (a retired value still shows its label on old records)
export function valuesOf(ref, { all = false } = {}) {
  const l = libraryOf(ref);
  return l ? snap.values.filter(v => v.library_id === l.id && (all || v.active)) : [];
}
export function labelOf(ref, code) {
  if (code == null || code === '') return null;
  const v = valuesOf(ref, { all: true }).find(x => x.code === String(code));
  return v ? v.label : String(code);
}
// "Land › Parcels" for a child value
export function pathLabel(ref, code) {
  const vals = valuesOf(ref, { all: true }), v = vals.find(x => x.code === code);
  if (!v) return code ? String(code) : null;
  const p = v.parent_id && vals.find(x => x.id === v.parent_id);
  return p ? `${p.label} › ${v.label}` : v.label;
}
// The Layers panel group of a feature class (B3): its top value's label (Land for Land › Parcels); "imported" keeps the folder
export function groupOfClass(code) {
  if (!code || code === 'imported') return null;
  const vals = valuesOf('feature_classes', { all: true }), v = vals.find(x => x.code === code);
  if (!v) return null;
  const p = v.parent_id && vals.find(x => x.id === v.parent_id);
  return (p || v).label;
}
export const codeFor = s => String(s ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'value';
