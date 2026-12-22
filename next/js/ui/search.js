// Search: records (a few record types searched by their title column) and addresses (Nominatim geocoder).
// Two copies (Samuel, Dec 21): the header search in every module except the map, and a search box floating on the map,
// which first lists what is on the map (features of the layers that are on), then records and addresses.
// Keyboard: "/" focuses the one on screen, arrows move, Enter opens, Escape closes.
import { h, clear, debounce, humanize, icon } from '../util.js';
import { select, signedIn } from '../api.js';
import { SOURCES, titleOf, valueOf } from '../sources.js';
import { routeFor } from '../modules.js';
import * as M from '../map.js';

let addressMarker = null;

// Record search: the title column (and a second one) of each main record type, case-insensitive.
const SEARCH = [['assets', ['item', 'brand']], ['tasks', ['title', 'code']], ['places', ['name', 'address']], ['people', ['name']],
  ['transactions', ['merchant', 'description']], ['projects', ['title', 'code']], ['documents', ['name', 'issuer']], ['apartments', ['title', 'address']]];
async function searchRecords(q) {
  const term = q.replace(/[(),*]/g, ' ').trim();
  if (!term) return [];
  const per = await Promise.all(SEARCH.map(async ([key, cols]) => {
    const src = SOURCES[key];
    try {
      const { data } = await select(src.table, { select: src.select, or: `(${cols.map(c => `${c}.ilike.*${term}*`).join(',')})`, limit: 4, ...(src.fixed || {}) });
      return data.map(r => {
        const lat = src.lat ? Number(valueOf(r, src.lat)) : NaN, lng = src.lng ? Number(valueOf(r, src.lng)) : NaN;
        return { entity: src.entity, id: r.id, code: r.code, title: titleOf(src, r), subtitle: src.sub ? src.sub(r) : src.label,
          lat: Number.isFinite(lat) && lat ? lat : null, lng: Number.isFinite(lng) && lng ? lng : null };
      });
    } catch { return []; }
  }));
  return per.flat().slice(0, 14);
}

// Features of the layers that are on whose title matches (the map search)
function searchMap(q) {
  const t = q.toLowerCase(), out = [], seen = new Set();
  for (const l of M.getCatalog()) {
    if (!M.isEnabled(l.key) || !l.spatial) continue;
    for (const f of M.featuresOf(l.key) || []) {
      const title = String(f.properties?.title || '');
      if (!title.toLowerCase().includes(t)) continue;
      const tag = `${l.entity}:${f.id ?? f.properties?.id}`;
      if (seen.has(tag)) continue;
      seen.add(tag);
      out.push({ entity: l.entity, id: f.id ?? f.properties?.id, title, subtitle: l.title, geometry: f.geometry });
      if (out.length >= 8) return out;
    }
  }
  return out;
}

export function mountSearch(host, nav, { id = 'globalSearch', onMap = false } = {}) {
  const input = h(`input#${id}`, { type: 'search', placeholder: onMap ? 'Search the map, records, addresses' : 'Search records and addresses', autocomplete: 'off',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': `${id}Results`, 'aria-label': onMap ? 'Search the map' : 'Search Otto' });
  const list = h(`ul#${id}Results`, { role: 'listbox', hidden: true });
  let items = [], active = -1, seq = 0;

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const choose = it => { close(); input.blur(); it.go(); };
  const paint = () => {
    [...list.querySelectorAll('[role=option]')].forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
    const el = list.querySelector('[aria-selected=true]');
    if (el) { input.setAttribute('aria-activedescendant', el.id); el.scrollIntoView({ block: 'nearest' }); }
  };
  const show = (records, places, q, mapHits = []) => {
    items = [];
    const opt = (label, sub, go, kind) => {
      const it = { go }; items.push(it);
      const li = h('li', { role: 'option', id: `${id}-sr-${items.length}`, onMousedown: e => { e.preventDefault(); choose(it); } },
        h('span.sr-kind', kind), h('span.sr-title', label), sub ? h('span.sr-sub', sub) : null);
      return li;
    };
    const onMapTags = new Set(mapHits.map(m => `${m.entity}:${m.id}`));
    records = records.filter(r => !onMapTags.has(`${r.entity}:${r.id}`));
    clear(list,
      mapHits.length ? h('li.sr-group', { role: 'presentation' }, 'On the map') : null,
      mapHits.map(r => opt(r.title, r.subtitle, () => {
        M.fitGeometry(r.geometry); M.highlight(r.geometry);
        const route = routeFor(r.entity, r.id);
        if (route) nav(route);
      }, humanize(r.entity))),
      records.length ? h('li.sr-group', { role: 'presentation' }, 'Records') : null,
      records.map(r => opt(r.title || r.code, [r.code, r.subtitle].filter(Boolean).join(' · '), () => {
        const route = routeFor(r.entity, r.id);
        if (r.lat != null && r.lng != null) M.flyTo(r.lng, r.lat);
        if (route) nav(route);
      }, humanize(r.entity))),
      places.length ? h('li.sr-group', { role: 'presentation' }, 'Addresses') : null,
      places.map(p => opt(p.display_name.split(',').slice(0, 2).join(','), p.display_name.split(',').slice(2, 4).join(',').trim(), () => {
        const lng = Number(p.lon), lat = Number(p.lat);
        if (!addressMarker) {
          addressMarker = new maplibregl.Marker({ color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2563EB' });
          const el = addressMarker.getElement();   // not clickable: don't announce it as a button
          el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'Searched address'); el.removeAttribute('tabindex');
        }
        addressMarker.setLngLat([lng, lat]).addTo(M.getMap());
        M.flyTo(lng, lat, 17);
      }, 'Address')),
      !records.length && !places.length && !mapHits.length ? h('li.sr-empty', `No results for “${q}”`) : null);
    list.hidden = false; input.setAttribute('aria-expanded', 'true'); active = -1;
  };

  const run = debounce(async () => {
    const q = input.value.trim();
    const my = ++seq;
    if (q.length < 2) { close(); return; }
    const recP = signedIn() ? searchRecords(q) : Promise.resolve([]);
    const c = M.getMap()?.getCenter();
    const addrP = q.length >= 4
      ? fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=us&q=${encodeURIComponent(q)}${c ? `&viewbox=${c.lng - 1},${c.lat + 1},${c.lng + 1},${c.lat - 1}` : ''}`,
          { headers: { Accept: 'application/json' } }).then(r => (r.ok ? r.json() : [])).catch(() => [])
      : Promise.resolve([]);
    const [records, places] = await Promise.all([recP, addrP]);
    if (my === seq) show(records || [], places || [], q, onMap ? searchMap(q) : []);
  }, 250);

  input.addEventListener('input', run);
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { close(); input.blur(); }
    else if (e.key === 'ArrowDown' && items.length) { active = Math.min(items.length - 1, active + 1); paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp' && items.length) { active = Math.max(0, active - 1); paint(); e.preventDefault(); }
    else if (e.key === 'Enter' && items.length) { choose(items[Math.max(active, 0)]); e.preventDefault(); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && input.offsetParent && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) { e.preventDefault(); input.focus(); }
  });
  host.append(h('div.search', onMap ? icon('search', 18) : null, input, list));
  return input;
}
