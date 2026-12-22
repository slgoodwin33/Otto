// Page renderers for the page panel. Each returns a DOM node (and may load data into it).
import { h, clear, money, date, dateTime, get, debounce, icon, localToday, toast } from '../util.js';
import { select, countRows, currentUser, signOut } from '../api.js';
import { MODULES, ENTITIES } from '../modules.js';
import * as M from '../map.js';
import { APP_BUILD, SUPABASE_URL } from '../config.js';
import { openAttributeTable } from './attribute-table.js';
import { renderAdmin } from './admin.js';
import { renderDashboard, renderToday, renderAbove, hm, miles } from './dashboards.js';
import { layerPanel } from './layerpanel.js';
import { visible as visibleCols, moveKey, dragHeader, columnsButton } from './columns.js';
import { bankCard } from './banks.js';
import { renderVehicle } from './vehicle.js';
import { THEMES, ACCENTS, getTheme, getAccent, setTheme, setAccent, effectiveTheme } from '../theme.js';

export function renderPage(mod, page, nav) {
  switch (page.kind) {
    case 'overview': return overviewPage(mod, nav);
    case 'dashboard': return renderDashboard(page.dash, nav);
    case 'today': return renderToday();
    case 'accounts': return accountsPage(mod, page, nav);
    case 'table': return tablePage(mod, page, nav);
    case 'vehicle': return renderVehicle(mod, page, nav, tablePage);
    case 'layers': return h('div');   // the map: everything is in the Layers panel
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
    'Nothing in this module yet.');
  let total = 0, done = 0;
  for (const p of tables) {
    const n = h('span.tile-num', '–');
    tiles.append(h('button.tile', { type: 'button', onClick: () => nav(`#/${mod.key}/${p.key}`) },
      h('span.tile-label', p.label), n));
    countRows(p.table, p.filter || {}).then(c => { n.textContent = c.toLocaleString(); total += c; })
      .catch(() => { n.textContent = '—'; })
      .finally(() => { if (++done === tables.length) empty.hidden = total > 0; });
  }
  return h('div.page', h('h2.page-title', mod.label), tiles, empty);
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
    case 'dollars': return h('td.num', v == null ? '' : money(Math.round(Number(v) * 100)));
    case 'count': return h('td.num', Array.isArray(v) ? String(v.length) : '');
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
  // Columns: his order and the ones he hid (Columns menu, drag a header sideways; Samuel, Dec 21)
  const colId = `page.${mod.key}.${page.key}`;
  const allCols = page.columns.map((c, i) => ({ ...c, key: c.key, ckey: `${c.key}#${i}`, lock: i === 0 }));
  const keyed = allCols.map(c => ({ ...c, key: c.ckey }));
  let cols = [];
  const thead = h('thead');
  const drawHead = () => {
    cols = visibleCols(colId, keyed).map(c => ({ ...allCols.find(x => x.ckey === c.key) }));
    const cur = state.order.split(',')[0];
    clear(thead, h('tr', cols.map((col, i) => {
      const on = cur === `${col.key}.asc` || cur.startsWith(`${col.key}.desc`);
      const th = h('th', { scope: 'col', dataset: { col: col.ckey }, class: ['money', 'num'].includes(col.type) ? 'num' : '',
        'aria-sort': on ? (cur.includes('.asc') ? 'ascending' : 'descending') : 'none' },
        h('button.sort', { type: 'button', title: 'Sort. Drag sideways (or Alt + arrow keys) to move the column.', onClick: () => sortBy(col),
          onKeydown: e => { if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); const j = i + (e.key === 'ArrowLeft' ? -1 : 1); if (cols[j] && moveKey(colId, keyed, col.ckey, cols[j].ckey)) { redrawAll(); thead.querySelector(`th[data-col="${CSS.escape(col.ckey)}"] .sort`)?.focus(); } } } },
          col.label));
      dragHeader(th, col.ckey, () => [...thead.querySelectorAll('th[data-col]')], (from, to) => { if (moveKey(colId, keyed, from, to)) redrawAll(); });
      return th;
    })));
  };
  const redrawAll = () => { drawHead(); render(state.rows, false); };

  function sortBy(col) {
    if (col.type === 'ref') return;   // embedded columns can't be sorted server-side
    const cur = state.order.split(',')[0];
    state.order = cur === `${col.key}.asc` ? `${col.key}.desc.nullslast` : `${col.key}.asc.nullslast`;
    drawHead();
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
        cols.map((col, i) => {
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
      : h('p', `No ${page.label.toLowerCase()} yet.`));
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
        .then(({ data }) => data.forEach(r => filterSel.append(h('option', { value: r[page.filterBy.valueCol || 'id'] }, r[page.filterBy.title])))).catch(() => {});
    }
  }

  const layer = M.getCatalog().find(l => l.entity === page.entity && l.spatial);
  drawHead();
  load(false);
  const root = h('div.page.page-table',
    opts.noTitle || !page.above ? null : renderAbove(page.above),
    h('div.toolbar', search, filterSel, h('span.spacer'), countEl, columnsButton(colId, keyed, redrawAll),
      layer ? h('button.btn.ghost.sm', { type: 'button', title: `Show ${layer.title} on the map`,
        onClick: () => { M.ensureLayers([layer.key]); M.fitKeys([layer.key]); } }, icon('map', 16), 'Map') : null),
    h('div.table-wrap', h('table.data.dense', { 'aria-label': page.label }, thead, body)),
    emptyEl, more);
  root.setFixed = fixed => { state.fixed = fixed || {}; load(false); };
  root.reload = () => load(false);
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
  const loadCards = () => select('accounts', { select: 'id,code,name,institution,account_type,mask,current_balance_cents,balance_updated_at,status', order: 'status.asc,account_type.asc,name.asc' })
    .then(({ data }) => {
      if (!data.length) return clear(cards, h('p.muted', 'No accounts yet.'));
      clear(cards, data.map(a => {
        const btn = h('button.acct-card', { type: 'button', 'aria-pressed': 'false', class: a.status === 'closed' ? 'acct-card closed' : 'acct-card',
          onClick: () => pick(a, btn) },
          h('span.acct-name', a.name),
          h('span.acct-meta', [a.institution, a.account_type, a.mask ? `••${a.mask}` : null].filter(Boolean).join(' · ')),
          h('span.acct-bal', money(a.current_balance_cents)),
          h('span.acct-meta', a.status === 'closed' ? 'Closed' : a.balance_updated_at ? `Updated ${date(a.balance_updated_at, { month: 'short', day: 'numeric' })}` : ''));
        btn.addEventListener('dblclick', () => nav(`#/${mod.key}/${page.key}/account:${a.id}`));
        return btn;
      }));
    }).catch(e => clear(cards, h('p.error', 'Could not load accounts.'), h('p.muted', e.message)));
  loadCards();
  return h('div.page.page-accounts', h('h2.page-title', 'Accounts'), h('p.muted.dash-sub', 'Pick an account to see its transactions. Double-click one for its details.'),
    cards, bankCard(() => { loadCards(); tx.reload?.(); }), heading, tx);
}

// ───────────── Layers panel (button panel › Layers) ─────────────
// Map layers and work layers in one panel (Samuel, Dec 21), from public.map_sets.
export function renderLayersPanel(nav) {
  return layerPanel({ nav, title: 'Layers' });
}

// ───────────── Settings ─────────────
function settingsPage() {
  const u = currentUser();
  const host = new URL(SUPABASE_URL).host.split('.')[0];
  const look = h('section.block.appearance', { 'aria-labelledby': 'apHead' });
  const drawLook = () => clear(look, h('h3#apHead', 'Appearance'),
    h('p.form-label#apTheme', 'Theme'),
    h('div.swatches', { role: 'radiogroup', 'aria-labelledby': 'apTheme' }, THEMES.map(([k, l]) =>
      h('button.size-opt', { type: 'button', role: 'radio', 'aria-checked': String(getTheme() === k), onClick: () => { setTheme(k); drawLook(); } }, l))),
    h('p.form-label#apAccent', 'Accent colour'),
    h('div.swatches', { role: 'radiogroup', 'aria-labelledby': 'apAccent' }, ACCENTS.map(([k, l, lightHex, darkHex]) =>
      h('button.size-opt.accent-opt', { type: 'button', role: 'radio', 'aria-checked': String(getAccent() === k), onClick: () => { setAccent(k); drawLook(); } },
        h('span.accent-dot', { 'aria-hidden': 'true', style: { background: effectiveTheme() === 'dark' ? darkHex : lightHex } }), l))));
  drawLook();
  return h('div.page',
    h('h2.page-title', 'Settings'),
    look,
    h('dl.fields',
      h('dt', 'Signed in as'), h('dd', u?.email || '—'),
      h('dt', 'Database'), h('dd', `Personal Database (${host})`),
      h('dt', 'Build'), h('dd', APP_BUILD),
      h('dt', 'Modules'), h('dd', MODULES.map(m => m.label).join(' · ')),
      h('dt', 'Record types'), h('dd', String(Object.keys(ENTITIES).length))),
    h('button.btn', { type: 'button', onClick: () => { signOut(); toast('Signed out'); } }, 'Sign out'));
}
