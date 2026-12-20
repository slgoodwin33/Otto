// Global search in the header: records (a few record types searched by their title column) and addresses (Nominatim geocoder).
// Keyboard: "/" focuses, arrows move, Enter opens, Escape closes.
import { h, clear, debounce, humanize } from '../util.js';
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

export function mountSearch(host, nav) {
  const input = h('input#globalSearch', { type: 'search', placeholder: 'Search records and addresses', autocomplete: 'off',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'searchResults', 'aria-label': 'Search Otto' });
  const list = h('ul#searchResults', { role: 'listbox', hidden: true });
  let items = [], active = -1, seq = 0;

  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const choose = it => { close(); input.blur(); it.go(); };
  const paint = () => {
    [...list.querySelectorAll('[role=option]')].forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
    const el = list.querySelector('[aria-selected=true]');
    if (el) { input.setAttribute('aria-activedescendant', el.id); el.scrollIntoView({ block: 'nearest' }); }
  };
  const show = (records, places, q) => {
    items = [];
    const opt = (label, sub, go, kind) => {
      const it = { go }; items.push(it);
      const li = h('li', { role: 'option', id: `sr-${items.length}`, onMousedown: e => { e.preventDefault(); choose(it); } },
        h('span.sr-kind', kind), h('span.sr-title', label), sub ? h('span.sr-sub', sub) : null);
      return li;
    };
    clear(list,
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
      !records.length && !places.length ? h('li.sr-empty', `No results for “${q}”`) : null);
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
    if (my === seq) show(records || [], places || [], q);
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
    if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) { e.preventDefault(); input.focus(); }
  });
  host.append(h('div.search', input, list));
  return input;
}
