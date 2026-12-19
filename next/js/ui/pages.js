// Page renderers for the page panel. Each returns a DOM node (and may load data into it).
import { h, clear, money, date, dateTime, get, debounce, icon, localToday, toast } from '../util.js';
import { select, countRows, currentUser, signOut } from '../api.js';
import { MODULES, ENTITIES } from '../modules.js';
import * as M from '../map.js';
import { APP_BUILD, SUPABASE_URL } from '../config.js';
import { openAttributeTable } from './attribute-table.js';
import { renderAdmin } from './admin.js';
import { renderDashboard, renderToday, renderAbove, hm, miles } from './dashboards.js';

export function renderPage(mod, page, nav) {
  switch (page.kind) {
    case 'overview': return overviewPage(mod, nav);
    case 'dashboard': return renderDashboard(page.dash, nav);
    case 'today': return renderToday();
    case 'accounts': return accountsPage(mod, page, nav);
    case 'table': return tablePage(mod, page, nav);
    case 'layers': return launcherPage(nav);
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
    case 'time': return h('td.nowrap', v ? new Date(v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '');
    case 'minutes': return h('td.num', hm(v));
    case 'seconds': return h('td.num', v == null ? '' : hm(Number(v) / 60));
    case 'miles': return h('td.num', miles(v));
    case 'tel': return h('td.nowrap', v ? h('a', { href: `tel:${String(v).replace(/[^\d+]/g, '')}`, onClick: e => e.stopPropagation() }, v) : '');
    case 'email': return h('td', v ? h('a', { href: `mailto:${v}`, onClick: e => e.stopPropagation() }, v) : '');
    default: return h('td', v == null ? '' : String(v));
  }
}

// opts.fixed: extra PostgREST filters set by the page around the table (Accounts → its transactions).
function tablePage(mod, page, nav, opts = {}) {
  const state = { q: '', order: page.order, filterVal: '', rows: [], total: null, offset: 0, fixed: opts.fixed || {} };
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
    const query = { select: page.select, order: state.order, limit: PAGE_SIZE, offset: state.offset, ...(page.filter || {}), ...state.fixed };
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
        page.columns.map((col, i) => {
          const td = cell(row, col);
          if (i === 0 && page.avatar && row[page.avatar]) td.prepend(h('span.avatar', { 'aria-hidden': 'true' }, initials(row[page.avatar])));
          return td;
        }));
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
  if (page.filterBy && !opts.hideFilter) {
    filterSel = h('select.filter', { 'aria-label': `Filter by ${page.filterBy.label}`,
      onChange: e => { state.filterVal = e.target.value; load(false); } },
      h('option', { value: '' }, `All ${page.filterBy.plural || page.filterBy.label.toLowerCase() + 's'}`),
      (page.filterBy.values || []).map(v => h('option', { value: v }, v.replace(/_/g, ' '))));
    if (page.filterBy.table) {
      select(page.filterBy.table, { select: `id,${page.filterBy.title}`, order: `${page.filterBy.title}.asc` })
        .then(({ data }) => data.forEach(r => filterSel.append(h('option', { value: r.id }, r[page.filterBy.title])))).catch(() => {});
    }
  }

  const layer = M.getCatalog().find(l => l.entity === page.entity);
  load(false);
  const root = h('div.page.page-table',
    opts.noTitle || !page.above ? null : renderAbove(page.above),
    h('div.toolbar', search, filterSel, h('span.spacer'), countEl,
      layer ? h('button.btn.ghost.sm', { type: 'button', title: `Show ${layer.title} on the map`,
        onClick: () => { M.ensureLayers([layer.key]); M.fitAll(); } }, icon('map', 16), 'Map') : null),
    h('div.table-wrap', h('table.data.dense', { 'aria-label': page.label }, thead, body)),
    emptyEl, more);
  root.setFixed = fixed => { state.fixed = fixed || {}; load(false); };
  return root;
}

const initials = name => String(name).trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('');

// ───────────── Money › Accounts: account cards on top; one picks the transactions below ─────────────
function accountsPage(mod, page, nav) {
  const cards = h('div.acct-cards', { role: 'group', 'aria-label': 'Accounts' }, h('p.muted', 'Loading accounts…'));
  const heading = h('h3', 'All transactions');
  const tx = tablePage(mod, { ...page.tx, key: page.key }, nav, { hideFilter: true, noTitle: true });
  let picked = null;
  const pick = (a, btn) => {
    picked = picked === a?.id ? null : a?.id ?? null;
    cards.querySelectorAll('.acct-card').forEach(c => c.setAttribute('aria-pressed', String(c === btn && picked != null)));
    heading.textContent = picked == null ? 'All transactions' : `Transactions · ${a.name}`;
    tx.setFixed(picked == null ? {} : { account_id: `eq.${picked}` });
  };
  select('v_accounts', { select: 'id,code,name,institution,type,mask,balance_cents,balance_at,status', order: 'status.desc,type.asc,name.asc' })
    .then(({ data }) => {
      if (!data.length) return clear(cards, h('p.muted', 'No accounts yet.'));
      clear(cards, data.map(a => {
        const btn = h('button.acct-card', { type: 'button', 'aria-pressed': 'false', class: a.status === 'closed' ? 'acct-card closed' : 'acct-card',
          onClick: () => pick(a, btn) },
          h('span.acct-name', a.name),
          h('span.acct-meta', [a.institution, a.type, a.mask ? `••${a.mask}` : null].filter(Boolean).join(' · ')),
          h('span.acct-bal', money(a.balance_cents)),
          h('span.acct-meta', a.status === 'closed' ? 'Closed' : a.balance_at ? `Updated ${date(a.balance_at, { month: 'short', day: 'numeric' })}` : ''));
        btn.addEventListener('dblclick', () => nav(`#/${mod.key}/${page.key}/account:${a.id}`));
        return btn;
      }));
    }).catch(e => clear(cards, h('p.error', 'Could not load accounts.'), h('p.muted', e.message)));
  return h('div.page.page-accounts', h('h2.page-title', 'Accounts'), h('p.muted.dash-sub', 'Pick an account to see its transactions. Double-click one for its details.'),
    cards, heading, tx);
}

// ───────────── Work launcher (the Map module's page in the Work panel) ─────────────
function launcherPage(nav) {
  return h('div.page',
    h('h2.page-title', 'Work'),
    h('p.muted.dash-sub', 'Pick what to work on. The map stays where it is.'),
    h('div.tiles', MODULES.filter(m => m.key !== 'map').map(m =>
      h('button.tile', { type: 'button', onClick: () => nav(`#/${m.key}`) }, h('span.tile-label', m.label)))));
}

// ───────────── Layers panel (left rail › Layers) ─────────────
// Starting fresh (Dec 19): only layers added since then are listed; the earlier ones stay in the database, hidden
// (LAYERS_FRESH_START in config.js).
export function renderLayersPanel(nav) {
  const root = h('div.lp');   // not .page: the Work panel's page stays the only .page on screen
  const draw = () => {
    const groups = new Map();
    for (const l of M.getCatalog()) {
      if (l.hidden) continue;   // drawn through its asset-group layers
      if (!groups.has(l.group_name)) groups.set(l.group_name, []);
      groups.get(l.group_name).push(l);
    }
    const assetGroups = [...groups].filter(([, ls]) => ls[0].asset);
    const otherGroups = [...groups].filter(([, ls]) => !ls[0].asset);
    clear(root,
      h('h2.page-title', 'Layers'),
      M.getCatalog().length ? null : h('div.empty-note',
        h('p', 'No layers yet. The layer list is starting fresh: the earlier layers are hidden and their data is kept.'),
        h('button.btn', { type: 'button', onClick: () => nav('#/admin/import') }, 'Import a layer')),
      assetGroups.length ? h('h3.layer-head', 'Assets by class') : null,
      assetGroups.map(([g, layers]) => layerSection(g, layers, nav, true)),
      otherGroups.length ? h('h3.layer-head', 'Other layers') : null,
      otherGroups.map(([g, layers]) => layerSection(g, layers, nav, false))
    );
  };
  draw();
  M.onLayersChange(draw);
  return root;
}

function layerSection(g, layers, nav, isAsset) {
  const all = layers.every(l => M.isEnabled(l.key));
  const head = isAsset
    ? h('div.layer-class',
        h('input', { type: 'checkbox', id: `cls-${g}`, checked: all, 'aria-label': `All ${g} layers`,
          onChange: e => layers.forEach(l => M.setLayer(l.key, e.target.checked)) }),
        h('label', { for: `cls-${g}` }, g), h('span.layer-n', layers[0].portfolio || ''))
    : h('h4.layer-class-name', g);
  return h('section.layer-group', head,
    layers.map(l => {
      const n = M.featuresOf(l.key)?.length;
      const id = `lyr-${l.key}`;
      return h('div.layer-row', { class: isAsset ? 'layer-row child' : 'layer-row' },
        h('input', { type: 'checkbox', id, checked: M.isEnabled(l.key), onChange: e => M.setLayer(l.key, e.target.checked) }),
        h('label', { for: id }, h('span.swatch', { class: `swatch ${l.geometry_type}`, style: { '--c': l.style?.color || 'var(--accent)' } }), l.title),
        h('span.layer-n', M.isEnabled(l.key) && n != null ? String(n) : ''),
        h('button.icon-btn.sm', { type: 'button', title: `Open ${l.title} attribute table`, 'aria-label': `Open ${l.title} attribute table`,
          onClick: () => { M.ensureLayers([l.key]); openAttributeTable(l.key, nav); } }, icon('table', 16)));
    }));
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
