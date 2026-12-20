// Otto (new) — app shell + router.
// Layout: global header (brand · module tabs · search · Ask Otto · account), page tabs for the
// current module, and the stage: the map fills it; the page panel docks left (iPad/desktop) or
// rises as a sheet (iPhone); records open in a side panel on the right; attribute table below.
// Routes: #/<module>/<page>[/<entity>:<id>]
import { h, clear, icon, toast } from './util.js';
import { signedIn, onAuth, currentUser, takeRecoveryFromHash } from './api.js';
import { MODULES, findModule, findPage } from './modules.js';
import * as M from './map.js';
import { applyTheme } from './theme.js';
import { renderPage, renderLayersPanel } from './ui/pages.js';
import { openRecord, closeRecord } from './ui/record.js';
import { showPopup, closePopup } from './ui/popup.js';
import { mountSearch } from './ui/search.js';
import { showSignIn, hideSignIn } from './ui/signin.js';
import { resumeBankLink } from './ui/banks.js';
import { openAttributeTable, closeAttributeTable } from './ui/attribute-table.js';

applyTheme();
import { makeMovable } from './ui/panel.js';
import { BASEMAP_LIST } from './config.js';

const $ = sel => document.querySelector(sel);
const els = {
  modtabs: $('#modtabs'), pagetabs: $('#pagetabs'), panel: $('#pagePanel'), panelBody: $('#pageBody'),
  record: $('#recordPanel'), signin: $('#signin'), rail: $('#toolRail'), headRight: $('#headRight'), headSearch: $('#headSearch'),
  handle: $('#sheetHandle'), basemaps: $('#basemapPanel'),
  side: $('#sideRail'), layers: $('#layersPanel'), layersBody: $('#layersBody')
};

let current = { mod: null, page: null, rec: null };
let pageRoot = null;

export function nav(hash) {
  if (location.hash === hash) route(); else location.hash = hash;
}

function parse() {
  const [modKey, pageKey, rec] = location.hash.replace(/^#\/?/, '').split('/');
  const mod = findModule(modKey);
  const page = findPage(mod, pageKey);
  let record = null;
  if (rec && rec.includes(':')) { const [entity, id] = rec.split(':'); record = { entity, id }; }
  return { mod, page, record };
}

// ───────────── header ─────────────
function buildHeader() {
  clear(els.modtabs, MODULES.map(m => h('a.modtab', { href: `#/${m.key}`, dataset: { mod: m.key } }, m.label)));
  mountSearch(els.headSearch, nav);
  els.headRight.append(
    h('button.ask', { type: 'button', 'aria-label': 'Ask Otto', onClick: openAsk }, icon('sparkle', 18), h('span', 'Ask Otto')),
    h('a.icon-btn.account', { href: '#/admin/settings', 'aria-label': 'Account and settings', title: 'Account' }, icon('user', 20)));
}

function setTabs(mod, page) {
  els.modtabs.querySelectorAll('.modtab').forEach(a => {
    const on = a.dataset.mod === mod.key;
    if (on) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    else a.removeAttribute('aria-current');
  });
  clear(els.pagetabs, mod.pages.map(p => {
    const a = h('a.pagetab', { href: `#/${mod.key}/${p.key}` }, p.label);
    if (p.key === page.key) a.setAttribute('aria-current', 'page');
    return a;
  }));
}

// ───────────── route ─────────────
function route() {
  const { mod, page, record } = parse();
  const pageChanged = current.mod !== mod.key || current.page !== page.key;
  // going to a page opens its panel: the Map module's page is Layers, every other page is Work
  if (pageChanged && current.mod !== null) setSide(page.kind === 'layers' ? 'layers' : 'work');
  if (pageChanged) {
    setTabs(mod, page);
    pageRoot?.dispatchEvent(new Event('page:leave'));
    pageRoot = renderPage(mod, page, nav);
    clear(els.panelBody, pageRoot);
    els.panel.dataset.kind = page.kind;
    document.body.dataset.pageKind = page.kind;
    els.panel.setAttribute('aria-label', `${mod.label}: ${page.label}`);
    if (window.matchMedia('(max-width: 899px)').matches) setSheet(FULL_KINDS.has(page.kind) ? 'full' : 'half');
    document.title = `${page.label === 'Overview' ? mod.label : page.label} · Otto`;
  }
  const recKey = record ? `${record.entity}:${record.id}` : null;
  if (recKey !== current.rec) {
    if (record) openRecord(els.record, record.entity, record.id, nav, `#/${mod.key}/${page.key}`);
    else closeRecord(els.record);
  }
  current = { mod: mod.key, page: page.key, rec: recKey };
}

// Pages that are mostly a table or a dashboard open full height on iPhone and wide on iPad/desktop.
const FULL_KINDS = new Set(['table', 'admin', 'dashboard', 'accounts', 'today']);

// ───────────── iPhone sheet ─────────────
const SIZES = ['peek', 'half', 'full'];
function setSheet(size) {
  els.panel.dataset.size = size; document.body.dataset.sheet = size;
  els.handle.setAttribute('aria-label', size === 'full' ? 'Show more map' : 'Show more of the page');
}
function cycleSheet() {
  const i = SIZES.indexOf(els.panel.dataset.size || 'half');
  setSheet(i >= 2 ? 'peek' : SIZES[i + 1]);
}

// ───────────── left rail: Layers and Work, each its own left panel, one open at a time ─────────────
const LS_SIDE = 'otto.next.side';
function setSide(which) {   // 'layers' | 'work' | null
  els.layers.hidden = which !== 'layers';
  els.panel.hidden = which !== 'work';
  document.body.dataset.side = which || 'none';
  els.side.querySelectorAll('[data-side]').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.side === which)));
  try { localStorage.setItem(LS_SIDE, which || 'none'); } catch { /* ignore */ }
}
function buildSideRail() {
  const btn = (key, name, label, panelId) => h('button.rail-btn', { type: 'button', dataset: { side: key }, 'aria-expanded': 'false', 'aria-controls': panelId,
    onClick: () => setSide(document.body.dataset.side === key ? null : key) }, icon(name, 20), h('span.rail-label', label));
  clear(els.side, btn('layers', 'layers', 'Layers', 'layersPanel'), btn('work', 'work', 'Work', 'pagePanel'));
  clear(els.layersBody, renderLayersPanel(nav));
}

// ───────────── map tools: one panel, each button with a small label ─────────────
function buildRail() {
  const btn = (name, label, fn, extra = {}) => h('button.rail-btn', { type: 'button', onClick: fn, ...extra },
    icon(name, 20), h('span.rail-label', label));
  const pitch = btn('pitch', '3D', () => pitch.setAttribute('aria-pressed', String(M.togglePitch())), { 'aria-pressed': 'false', 'aria-label': '3D view' });
  const bm = btn('globe', 'Basemaps', () => toggleBasemaps(bm), { 'aria-expanded': 'false', 'aria-controls': 'basemapPanel' });
  clear(els.rail,
    bm,
    btn('locate', 'Locate', () => M.locate().catch(e => toast(e.message, { error: true })), { 'aria-label': 'Show my location' }),
    btn('fit', 'Fit all', () => M.fitAll(), { 'aria-label': 'Fit map to visible layers' }),
    pitch,
    btn('table', 'Table', () => {
      if (!$('#attrTable').hidden) return closeAttributeTable();
      const key = M.getCatalog().find(l => M.isEnabled(l.key))?.key || M.getCatalog()[0]?.key;
      if (key) openAttributeTable(key, nav); else toast('No layers yet: add one from Layers');
    }, { 'aria-label': 'Attribute table' }));
}

// The Basemaps chooser (opens next to the tools panel)
function toggleBasemaps(btn, force) {
  const open = force ?? els.basemaps.hidden;
  btn.setAttribute('aria-expanded', String(open));
  if (!open) { els.basemaps.hidden = true; return; }
  const draw = () => clear(els.basemaps,
    h('div.bm-head', h('h2#basemapTitle', 'Basemaps'),
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close basemaps', onClick: () => { toggleBasemaps(btn, false); btn.focus(); } }, icon('close', 16))),
    h('div.bm-list', { role: 'radiogroup', 'aria-labelledby': 'basemapTitle' }, BASEMAP_LIST.map(b => {
      const on = M.getBasemap() === b.key;
      return h('button.bm-opt', { type: 'button', role: 'radio', 'aria-checked': String(on), onClick: () => { M.setBasemap(b.key); draw(); } },
        h('span.bm-thumb', { class: `bm-thumb ${b.key}`, 'aria-hidden': 'true' }), h('span.bm-name', b.label), h('span.bm-sub', b.sub));
    })));
  draw();
  els.basemaps.hidden = false;
  els.basemaps.querySelector('[aria-checked=true]')?.focus();
}

// ───────────── Ask Otto (placeholder until the assistant is wired to the new database) ─────────────
function openAsk() {
  let dlg = $('#askDialog');
  if (!dlg) {
    dlg = h('dialog#askDialog', { 'aria-labelledby': 'askTitle' },
      h('h2#askTitle', 'Ask Otto'),
      h('p', 'Ask Otto is in the old Otto for now (same database). It comes to the new app next.'),
      h('form.row-actions', { method: 'dialog' },
        h('a.btn.ghost', { href: '../old/' }, 'Open old Otto'),
        h('button.btn.primary', 'OK')));
    document.body.append(dlg);
  }
  dlg.showModal();
}

// ───────────── boot ─────────────
async function boot() {
  buildHeader();
  buildRail();
  buildSideRail();
  let side = null; try { side = localStorage.getItem(LS_SIDE); } catch { /* ignore */ }
  setSide(side === 'none' ? null : ['layers', 'work'].includes(side) ? side : (parse().page.kind === 'layers' ? 'layers' : 'work'));
  els.handle.addEventListener('click', cycleSheet);
  setSheet('half');
  const movable = makeMovable(els.record);
  els.record.addEventListener('panel:dock', () => movable.dock());
  document.addEventListener('pointerdown', e => {
    if (!els.basemaps.hidden && !e.target.closest('#basemapPanel, .rail-btn[aria-controls=basemapPanel]')) toggleBasemaps(els.rail.querySelector('[aria-controls=basemapPanel]'), false);
  });
  M.onFeatureClick((hits, lngLat) => {
    const { mod, page } = parse();
    const open = hit => nav(`#/${mod.key}/${page.key}/${hit.entity}:${hit.id}`);
    // the record panel stays open and swaps to the dot he tapped (Samuel's spec)
    if (current.rec) open(hits[0]);
    if (window.matchMedia('(max-width: 899px)').matches) {   // make room for the popup on iPhone
      if (document.body.dataset.side === 'layers' || document.body.dataset.side === 'work') {
        if (els.panel.hidden) setSide(null); else if (els.panel.dataset.size !== 'peek') setSheet('peek');
      }
    }
    showPopup(M.getMap(), hits, lngLat, open);
  });
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !els.basemaps.hidden) { const b = els.rail.querySelector('[aria-controls=basemapPanel]'); toggleBasemaps(b, false); b.focus(); return; }
    if (e.key === 'Escape' && document.querySelector('.feat-pop') && !document.querySelector('dialog[open]')) { closePopup(); return; }
    if (e.key === 'Escape' && current.rec && !document.querySelector('dialog[open]') && document.activeElement?.id !== 'globalSearch') {
      const { mod, page } = parse(); nav(`#/${mod.key}/${page.key}`);
    }
  });

  let recovering = takeRecoveryFromHash();   // came back from a "reset your password" email
  if (!location.hash) history.replaceState(null, '', '#/map/layers');
  const gate = () => {
    if (recovering) { showSignIn(els.signin, { recovering: true, onPasswordSet: () => { recovering = false; gate(); toast('New password saved'); } }); document.body.classList.add('signed-out'); }
    else if (signedIn()) { hideSignIn(els.signin); document.body.classList.remove('signed-out'); }
    else { showSignIn(els.signin); document.body.classList.add('signed-out'); }
  };
  gate();
  let wasIn = signedIn();
  onAuth(async () => {
    gate();
    const isIn = signedIn();
    if (isIn !== wasIn) {
      wasIn = isIn;
      if (isIn) { await M.loadCatalog(); toast(`Signed in as ${currentUser()?.email || 'you'}`); }
      else M.clearData();
      current = { mod: null, page: null, rec: null };
      route();
    }
  });

  try {
    if (typeof maplibregl === 'undefined') throw new Error('Map library did not load');
    await M.initMap('map');
  } catch (e) {
    clear($('#map'), h('p.map-error', `The map could not start: ${e.message}`));
  }
  route();
  if (signedIn()) resumeBankLink(() => route());   // back from a bank's own sign-in page (Plaid OAuth)
}

boot();
