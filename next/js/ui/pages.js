// Page renderers for the page panel. Each returns a DOM node (and may load data into it).
import { h, clear, money, date, dateTime, get, debounce, icon, localToday, toast } from '../util.js';
import { select, countRows, currentUser, signOut } from '../api.js';
import { MODULES, ENTITIES } from '../modules.js';
import * as M from '../map.js';
import { APP_BUILD, SUPABASE_URL } from '../config.js';
import { openAttributeTable } from './attribute-table.js';
import { renderAdmin } from './admin.js';
import { renderDashboard, renderToday, hm, miles } from './dashboards.js';
import { layerPanel } from './layerpanel.js';
import { visible as visibleCols, moveKey, dragHeader, columnsButton } from './columns.js';
import { onSynced } from './banks.js';
import { moneyDash, accountsPage, takePreset } from './money.js';
import { cardsPage, creditPage } from './cards.js';
import { amountClass } from './amount.js';
import { renderVehicle } from './vehicle.js';
import { renderBody, sleepAbove } from './body.js';
import { renderHome } from './home.js';
import { renderCalendar } from './calendar.js';
import { getSetting, setSetting } from '../settings.js';
import { THEMES, ACCENTS, getTheme, getAccent, setTheme, setAccent, effectiveTheme } from '../theme.js';

export function renderPage(mod, page, nav) {
  switch (page.kind) {
    case 'home': return renderHome(nav);
    case 'overview': return overviewPage(mod, nav);
    case 'dashboard': return page.dash === 'money' ? moneyDash(nav) : renderDashboard(page.dash, nav);
    case 'today': return renderToday();
    case 'accounts': return accountsPage(mod, page, nav, tablePage);
    case 'cards': return cardsPage(nav);
    case 'credit': return creditPage();
    case 'table': return tablePage(mod, page, nav, { preset: page.entity === 'transaction' ? takePreset() : null });
    case 'vehicle': return renderVehicle(mod, page, nav, tablePage);
    case 'body': return renderBody();
    case 'calendar': return renderCalendar(nav);   // Day, Week, Month, List (js/ui/calendar.js)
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
    case 'charge': return h('td.num', { class: `num ${amountClass(v)}` }, money(v));   // a transaction: red by size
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
// opts.hide: filters (by key) the page around it already sets. opts.preset: { filter key: value } to start with.
// page.filterBy: one filter or a list. type 'month' filters a date column to one month; nullLabel adds a "none" choice.
function tablePage(mod, page, nav, opts = {}) {
  const state = { q: '', order: page.order, filters: { ...(opts.preset || {}) }, rows: [], total: null, offset: 0, fixed: opts.fixed || {} };
  const filters = [page.filterBy || []].flat().filter(f => !opts.hide?.includes(f.key));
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
      const th = h('th', { scope: 'col', dataset: { col: col.ckey }, class: ['money', 'num', 'charge'].includes(col.type) ? 'num' : '',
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

  // Everything the table is narrowed by right now: the page's own filter, the page around it, search and the pickers.
  function conditions() {
    const query = { ...(page.filter || {}), ...state.fixed };
    const term = page.search?.length ? state.q.replace(/[(),*]/g, ' ').trim() : '';
    if (term) query.or = `(${page.search.map(k => `${k}.ilike.*${term}*`).join(',')})`;
    for (const f of filters) {
      const v = state.filters[f.key];
      if (!v) continue;
      if (f.type === 'month') { const [y, m] = v.split('-').map(Number); query.and = `(${f.key}.gte.${v}-01,${f.key}.lte.${v}-${new Date(y, m, 0).getDate()})`; }
      else query[f.key] = v === 'null' ? 'is.null' : `eq.${v}`;
    }
    return query;
  }
  const searched = () => !!(state.q.trim() || Object.values(state.filters).some(Boolean));   // narrowed by him: search or a picker
  const narrowed = () => searched() || !!Object.keys(state.fixed).length;   // or by the page around it (one account, one car)

  let ctl;
  async function load(append) {
    ctl?.abort(); ctl = new AbortController();
    if (!append) state.offset = 0;
    const query = { select: page.select, order: state.order, limit: PAGE_SIZE, offset: state.offset, ...conditions() };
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
    if (!state.rows.length) clear(emptyEl, searched()
      ? h('p', 'No rows match.')
      : h('p', `No ${page.label.toLowerCase()} yet.`));
  }

  const search = page.search?.length
    ? h('input.search-field', { type: 'search', placeholder: `Search ${page.label.toLowerCase()}`, 'aria-label': `Search ${page.label}`,
        onInput: debounce(e => { state.q = e.target.value; load(false); }, 250) })
    : null;

  const pickers = filters.map(f => {
    const sel = h('select.filter', { 'aria-label': `Filter by ${f.label}`, onChange: e => { state.filters[f.key] = e.target.value; load(false); } },
      h('option', { value: '' }, `All ${f.plural || f.label.toLowerCase() + 's'}`),
      f.nullLabel ? h('option', { value: 'null' }, f.nullLabel) : null,
      f.type === 'month' ? lastMonths(12).map(([v, l]) => h('option', { value: v }, l)) : (f.values || []).map(v => h('option', { value: v }, v.replace(/_/g, ' '))));
    const settle = () => { if (state.filters[f.key]) sel.value = state.filters[f.key]; };
    settle();
    if (f.table) {
      select(f.table, { select: `id,${f.title}`, order: `${f.title}.asc` })
        .then(({ data }) => { data.forEach(r => sel.append(h('option', { value: r[f.valueCol || 'id'] }, r[f.title]))); settle(); }).catch(() => {});
    }
    return sel;
  });

  // The layer for these records with the fewest conditions of its own, so it holds the most of them.
  const layer = M.getCatalog().filter(l => l.entity === page.entity && l.spatial).sort((a, b) => a.where.length - b.where.length)[0];
  drawHead();
  load(false);
  const root = h('div.page.page-table', { dataset: { entity: page.entity || '' } },
    opts.noTitle || page.above !== 'sleep' ? null : sleepAbove(),
    h('div.toolbar', search, pickers, h('span.spacer'), countEl, columnsButton(colId, keyed, redrawAll),
      layer ? h('button.btn.ghost.sm', { type: 'button', title: `Show ${layer.title} on the map`,
        onClick: e => showOnMap(e.currentTarget) }, icon('map', 16), 'Map') : null),
    h('div.table-wrap', h('table.data.dense', { 'aria-label': page.label }, thead, body)),
    emptyEl, more);
  root.setFixed = fixed => { state.fixed = fixed || {}; load(false); };
  root.reload = () => load(false);
  if (page.entity === 'transaction') onSynced(root, r => { if (r.changed) load(false); });

  // Go to the map with the layer on. A narrowed table (search, picker, one account) shows just its rows, in yellow.
  async function showOnMap(btn) {
    btn.disabled = true;
    try {
      if (!M.featuresOf(layer.key)?.length) await M.loadLayer(layer.key);
      let feats = M.featuresOf(layer.key) || [];
      const some = narrowed();
      if (some) {
        const ids = new Set();
        for (let offset = 0; ; offset += 1000) {
          const { data } = await select(page.table, { select: 'id', order: 'id.asc', limit: 1000, offset, ...conditions() });
          data.forEach(r => ids.add(String(r.id)));
          if (data.length < 1000) break;
        }
        feats = feats.filter(f => ids.has(String(f.id)));
      }
      if (!feats.length) { toast(some ? 'None of these have a location to show' : `Nothing in ${layer.title} has a location yet`); return; }
      M.ensureLayers([layer.key]);
      nav('#/map/layers');
      setTimeout(() => {   // after the page has switched to the map
        const shapes = feats.map(f => f.geometry);
        M.getMap()?.resize();
        if (some) M.highlight(shapes);
        M.fitGeometries(shapes);
      }, 120);
      toast(`${layer.title}: ${feats.length.toLocaleString()} ${some ? 'of these ' : ''}on the map`);
    } catch (e) { toast(`Could not open the map: ${e.message}`, { error: true }); }
    finally { btn.disabled = false; }
  }
  return root;
}

const lastMonths = n => Array.from({ length: n }, (_, i) => {
  const [y, m] = localToday().split('-').map(Number), d = new Date(y, m - 1 - i, 15);
  return [d.toLocaleDateString('en-CA').slice(0, 7), d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })];
});
const initials = name => String(name).trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('');

// ───────────── Layers panel (button panel › Layers) ─────────────
// Map layers and work layers in one panel (Samuel, Dec 21), from public.map_sets.
export function renderLayersPanel(nav) {
  return layerPanel({ nav, title: 'Layers' });
}

// ───────────── Settings ─────────────
// The Google Maps key (for the photorealistic 3D trial): typed here, kept in app_settings (owner-only), never in the repo or a chat
function mapKeySection() {
  const box = h('section.block', { 'aria-labelledby': 'gmHead' });
  const draw = async () => {
    const key = await getSetting('google_maps_key');
    const input = h('input#gm-key', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: key ? 'Paste a new key to replace it' : 'Paste the key from Google Cloud' });
    const msg = h('p.form-msg', { role: 'alert' });
    clear(box, h('h3#gmHead', 'Google Maps key'),
      h('p.muted', 'For the photorealistic 3D map (a trial). Use a browser key that Google limits to Otto\'s web address and the Map Tiles API. It stays in your database, never in the app\'s code.'),
      h('p', key ? `Saved: ends in ${String(key).slice(-4)}` : 'Not set.'),
      h('form.form-row.inline', { onSubmit: async e => {
        e.preventDefault();
        const v = input.value.trim();
        if (!/^AIza[\w-]{30,}$/.test(v)) { msg.textContent = 'That doesn\'t look like a Google API key (they start with AIza).'; return input.focus(); }
        try { await setSetting('google_maps_key', v); toast('Google Maps key saved'); draw(); } catch (err) { msg.textContent = `Not saved: ${err.message}`; }
      } }, h('label.sr-only', { for: 'gm-key' }, 'Google Maps key'), input, h('button.btn.sm', { type: 'submit' }, 'Save')),
      key ? h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
        if (!confirm('Clear the saved Google Maps key? The 3D trial stops working until a key is saved again.')) return;
        try { await setSetting('google_maps_key', null); toast('Key cleared'); draw(); } catch (err) { toast(err.message, { error: true }); }
      } }, 'Clear the key') : null, msg);
  };
  draw();
  return box;
}

function settingsPage() {
  const u = currentUser();
  const host = new URL(SUPABASE_URL).host.split('.')[0];
  const look = h('section.block.appearance', { 'aria-labelledby': 'apHead' });
  const drawLook = () => clear(look, h('h3#apHead', 'Appearance'),
    h('p.form-label#apTheme', 'Theme'),
    h('div.swatches', { role: 'radiogroup', 'aria-labelledby': 'apTheme' }, THEMES.map(([k, l]) =>
      h('button.size-opt', { type: 'button', role: 'radio', 'aria-checked': String(getTheme() === k), onClick: () => { setTheme(k); drawLook(); } }, l))),
    h('p.form-label#apAccent', 'Accent colour'),
    h('div.swatches', { role: 'radiogroup', 'aria-labelledby': 'apAccent' }, ACCENTS.map(([k, l]) =>
      h('button.size-opt.accent-opt', { type: 'button', role: 'radio', 'aria-checked': String(getAccent() === k), onClick: () => { setAccent(k); drawLook(); } },
        h('span.accent-dot', { 'aria-hidden': 'true', 'data-accent': k }), l))));
  drawLook();
  return h('div.page',
    h('h2.page-title', 'Settings'),
    look,
    mapKeySection(),
    h('dl.fields',
      h('dt', 'Signed in as'), h('dd', u?.email || '—'),
      h('dt', 'Database'), h('dd', `Personal Database (${host})`),
      h('dt', 'Build'), h('dd', APP_BUILD),
      h('dt', 'Modules'), h('dd', MODULES.filter(m => m.menu !== false).map(m => m.label).join(' · ')),
      h('dt', 'Record types'), h('dd', String(Object.keys(ENTITIES).length))),
    h('button.btn', { type: 'button', onClick: () => { signOut(); toast('Signed out'); } }, 'Sign out'));
}
