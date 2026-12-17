// Page renderers for the page panel. Each returns a DOM node (and may load data into it).
import { h, clear, money, date, dateTime, get, debounce, icon, localToday, toast } from '../util.js';
import { select, countRows, currentUser, signOut } from '../api.js';
import { MODULES, ENTITIES } from '../modules.js';
import * as M from '../map.js';
import { APP_BUILD, SUPABASE_URL } from '../config.js';
import { openAttributeTable } from './attribute-table.js';
import { renderAdmin } from './admin.js';

export function renderPage(mod, page, nav) {
  switch (page.kind) {
    case 'overview': return overviewPage(mod, nav);
    case 'table': return tablePage(mod, page, nav);
    case 'layers': return layersPage(nav);
    case 'day': return dayPage();
    case 'settings': return settingsPage();
    case 'admin': return renderAdmin(mod, page, nav);
    default: return h('p.muted', 'Nothing here yet.');
  }
}

// ───────────── Overview ─────────────
function overviewPage(mod, nav) {
  const tables = mod.pages.filter(p => p.kind === 'table');
  const tiles = h('div.tiles');
  const empty = h('p.empty-note', { hidden: true },
    'Nothing in this module yet. This is the new database: the structure is ready, and your data moves over in the next step.');
  let total = 0, done = 0;
  for (const p of tables) {
    const n = h('span.tile-num', '–');
    tiles.append(h('button.tile', { type: 'button', onClick: () => nav(`#/${mod.key}/${p.key}`) },
      h('span.tile-label', p.label), n));
    countRows(p.table, p.filter || {}).then(c => { n.textContent = c.toLocaleString(); total += c; })
      .catch(() => { n.textContent = '—'; })
      .finally(() => { if (++done === tables.length) empty.hidden = total > 0; });
  }
  const layers = (mod.layers || []).map(k => M.getCatalog().find(l => l.key === k)).filter(Boolean);
  return h('div.page',
    h('h2.page-title', mod.label),
    tiles,
    empty,
    layers.length ? h('section.block',
      h('h3', 'On the map'),
      h('div.chips', layers.map(l => layerChip(l)))) : null
  );
}

function layerChip(l) {
  const btn = h('button.chip', { type: 'button', 'aria-pressed': String(M.isEnabled(l.key)),
    style: { '--dot': l.style?.color || 'var(--accent)' },
    onClick: () => { M.setLayer(l.key, !M.isEnabled(l.key)); btn.setAttribute('aria-pressed', String(M.isEnabled(l.key))); } },
    h('span.dot'), l.title);
  return btn;
}

// ───────────── Data table ─────────────
const PAGE_SIZE = 100;

function cell(row, col) {
  let v = get(row, col.key);
  if ((v == null || v === '') && col.fallback) {
    v = get(row, col.fallback);
    if (col.negateFallback && v != null) v = -v;   // a linked payment is stored negative (money out)
  }
  switch (col.type) {
    case 'money': return h('td.num', { class: Number(v) > 0 ? 'num pos' : 'num' }, money(v));
    case 'num': return h('td.num', v == null ? '' : Number(v).toLocaleString());
    case 'date': return h('td.nowrap', date(v));
    case 'datetime': return h('td.nowrap', dateTime(v));
    case 'bool': return h('td', v ? '✓' : '');
    case 'badge': return h('td', v == null ? '' : h('span.badge', String(v).replace(/_/g, ' ')));
    default: return h('td', v == null ? '' : String(v));
  }
}

function tablePage(mod, page, nav) {
  const state = { q: '', order: page.order, filterVal: '', rows: [], total: null, offset: 0 };
  const body = h('tbody');
  const countEl = h('span.count', { 'aria-live': 'polite' });
  const more = h('button.btn.ghost', { type: 'button', hidden: true, onClick: () => load(true) }, 'Load more');
  const emptyEl = h('div.empty', { hidden: true });
  const thead = h('thead', h('tr', page.columns.map(col => {
    const th = h('th', { scope: 'col', class: ['money', 'num'].includes(col.type) ? 'num' : '' },
      h('button.sort', { type: 'button', onClick: () => sortBy(col) }, col.label));
    return th;
  })));

  function sortBy(col) {
    if (col.type === 'ref') return;   // embedded columns can't be sorted server-side
    const cur = state.order.split(',')[0];
    state.order = cur === `${col.key}.asc` ? `${col.key}.desc.nullslast` : `${col.key}.asc.nullslast`;
    thead.querySelectorAll('th').forEach((th, i) => th.setAttribute('aria-sort',
      page.columns[i] === col ? (state.order.includes('.asc') ? 'ascending' : 'descending') : 'none'));
    load(false);
  }

  let ctl;
  async function load(append) {
    ctl?.abort(); ctl = new AbortController();
    if (!append) state.offset = 0;
    const query = { select: page.select, order: state.order, limit: PAGE_SIZE, offset: state.offset, ...(page.filter || {}) };
    if (state.q && page.search?.length) {
      const term = state.q.replace(/[(),*]/g, ' ').trim();
      if (term) query.or = `(${page.search.map(k => `${k}.ilike.*${term}*`).join(',')})`;
    }
    if (state.filterVal && page.filterBy) query[page.filterBy.key] = `eq.${state.filterVal}`;
    countEl.textContent = 'Loading…';
    try {
      const { data, total } = await select(page.table, query, { count: true, signal: ctl.signal });
      state.rows = append ? state.rows.concat(data) : data;
      state.total = total;
      state.offset = state.rows.length;
      render(append ? data : state.rows, append);
    } catch (e) {
      if (e.name === 'AbortError') return;
      countEl.textContent = '';
      clear(emptyEl, h('p', 'Could not load this table.'), h('p.muted', e.message)); emptyEl.hidden = false;
    }
  }

  function render(rows, append) {
    if (!append) body.replaceChildren();
    for (const row of rows) {
      const id = row[page.idKey || 'id'];
      const tr = h('tr', { tabindex: page.entity ? '0' : null, class: page.entity ? 'clickable' : '' },
        page.columns.map(col => cell(row, col)));
      if (page.entity && id != null) {
        const open = () => nav(`#/${mod.key}/${page.key}/${page.entity}:${id}`);
        tr.addEventListener('click', open);
        tr.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
        tr.dataset.id = id;
      }
      body.append(tr);
    }
    const n = state.total ?? state.rows.length;
    countEl.textContent = `${n.toLocaleString()} ${n === 1 ? 'row' : 'rows'}`;
    more.hidden = !(state.total != null && state.rows.length < state.total);
    emptyEl.hidden = state.rows.length > 0;
    if (!state.rows.length) clear(emptyEl, state.q || state.filterVal
      ? h('p', 'No rows match.')
      : [h('p', `No ${page.label.toLowerCase()} yet.`), h('p.muted', 'Rows appear here once data is in the new database.')]);
  }

  const search = page.search?.length
    ? h('input.search-field', { type: 'search', placeholder: `Search ${page.label.toLowerCase()}`, 'aria-label': `Search ${page.label}`,
        onInput: debounce(e => { state.q = e.target.value; load(false); }, 250) })
    : null;

  let filterSel = null;
  if (page.filterBy) {
    filterSel = h('select.filter', { 'aria-label': `Filter by ${page.filterBy.label}`,
      onChange: e => { state.filterVal = e.target.value; load(false); } },
      h('option', { value: '' }, `All ${page.filterBy.label.toLowerCase()}s`),
      (page.filterBy.values || []).map(v => h('option', { value: v }, v.replace(/_/g, ' '))));
    if (page.filterBy.table) {
      select(page.filterBy.table, { select: `id,${page.filterBy.title}`, order: `${page.filterBy.title}.asc` })
        .then(({ data }) => data.forEach(r => filterSel.append(h('option', { value: r.id }, r[page.filterBy.title])))).catch(() => {});
    }
  }

  const layer = M.getCatalog().find(l => l.entity === page.entity);
  load(false);
  return h('div.page.page-table',
    h('div.toolbar', search, filterSel, h('span.spacer'), countEl,
      layer ? h('button.btn.ghost.sm', { type: 'button', title: `Show ${layer.title} on the map`,
        onClick: () => { M.ensureLayers([layer.key]); M.fitAll(); } }, icon('map', 16), 'Map') : null),
    h('div.table-wrap', h('table.data', { 'aria-label': page.label }, thead, body)),
    emptyEl, more);
}

// ───────────── Layers (contents pane) ─────────────
function layersPage(nav) {
  const root = h('div.page');
  const draw = () => {
    const groups = new Map();
    for (const l of M.getCatalog()) {
      if (!groups.has(l.group_name)) groups.set(l.group_name, []);
      groups.get(l.group_name).push(l);
    }
    clear(root,
      h('h2.page-title', 'Layers'),
      h('div.seg', { role: 'group', 'aria-label': 'Basemap' }, ['dark', 'light', 'satellite'].map(b =>
        h('button', { type: 'button', 'aria-pressed': String(M.getBasemap() === b), onClick: () => M.setBasemap(b) }, b[0].toUpperCase() + b.slice(1)))),
      M.getDay() ? h('p.day-note', `Showing ${date(M.getDay(), { weekday: 'short', month: 'short', day: 'numeric' })} on time layers · `,
        h('button.link', { type: 'button', onClick: () => M.setDay(null) }, 'Show all time')) : null,
      M.getCatalog().length ? null : h('p.muted', 'Sign in to load the layer list.'),
      [...groups].map(([g, layers]) => h('section.layer-group',
        h('h3', g),
        layers.map(l => {
          const n = M.layerData(l.key)?.features?.length;
          const id = `lyr-${l.key}`;
          return h('div.layer-row',
            h('input', { type: 'checkbox', id, checked: M.isEnabled(l.key), onChange: e => M.setLayer(l.key, e.target.checked) }),
            h('label', { for: id }, h('span.swatch', { class: `swatch ${l.geometry_type}`, style: { '--c': l.style?.color || 'var(--accent)' } }), l.title),
            h('span.layer-n', M.isEnabled(l.key) && n != null ? String(n) : ''),
            h('button.icon-btn.sm', { type: 'button', title: `Open ${l.title} attribute table`, 'aria-label': `Open ${l.title} attribute table`,
              onClick: () => { M.ensureLayers([l.key]); openAttributeTable(l.key, nav); } }, icon('table', 16)));
        })))
    );
  };
  draw();
  const off = M.onLayersChange(draw);
  root.addEventListener('page:leave', off);
  return root;
}

// ───────────── Day (time filter for the map) ─────────────
function dayPage() {
  const root = h('div.page');
  const shift = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const draw = () => {
    const d = M.getDay();
    const timeLayers = M.getCatalog().filter(l => l.time_aware);
    clear(root,
      h('h2.page-title', 'Day'),
      h('p.muted', 'Pick a day to see only that day on time layers (route, stops, purchases, events, workouts, meals).'),
      h('div.day-picker',
        h('button.icon-btn', { type: 'button', 'aria-label': 'Previous day', onClick: () => M.setDay(shift(d || localToday(), -1)) }, '‹'),
        h('input', { type: 'date', value: d || '', 'aria-label': 'Day', onChange: e => M.setDay(e.target.value || null) }),
        h('button.icon-btn', { type: 'button', 'aria-label': 'Next day', onClick: () => M.setDay(shift(d || localToday(), 1)) }, '›'),
        h('button.btn.ghost.sm', { type: 'button', onClick: () => M.setDay(localToday()) }, 'Today'),
        h('button.btn.ghost.sm', { type: 'button', onClick: () => M.setDay(null), disabled: !d }, 'All time')),
      h('ul.day-list', timeLayers.map(l => h('li',
        h('span.swatch', { class: `swatch ${l.geometry_type}`, style: { '--c': l.style?.color } }),
        h('span', l.title),
        h('span.layer-n', M.isEnabled(l.key) ? String(M.layerData(l.key)?.features?.length ?? '…') : 'off'))))
    );
  };
  draw();
  const off = M.onLayersChange(draw);
  root.addEventListener('page:leave', off);
  return root;
}

// ───────────── Settings ─────────────
function settingsPage() {
  const u = currentUser();
  const host = new URL(SUPABASE_URL).host.split('.')[0];
  return h('div.page',
    h('h2.page-title', 'Settings'),
    h('dl.fields',
      h('dt', 'Signed in as'), h('dd', u?.email || '—'),
      h('dt', 'Database'), h('dd', `Supabase project ${host} (new)`),
      h('dt', 'Build'), h('dd', APP_BUILD),
      h('dt', 'Modules'), h('dd', MODULES.map(m => m.label).join(' · ')),
      h('dt', 'Record types'), h('dd', String(Object.keys(ENTITIES).length))),
    h('button.btn', { type: 'button', onClick: () => { signOut(); toast('Signed out'); } }, 'Sign out'));
}
