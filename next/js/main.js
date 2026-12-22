// Otto — app shell + router (layout per Samuel, Dec 20).
// Header: the OTTO wordmark opens the list of modules; next to it, the current module's pages; search, Ask Otto, account.
// Stage: the map fills it. One button panel (Layers, Work, then the map tools) floats on the map, just right of the open
// side panel (iPad/desktop) or at the top left (iPhone, where Layers and Work rise from the bottom).
// Every panel is flush with the edge it opens from: side panels left, record right, attribute table bottom.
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
import { resumeBankLink, autoSync } from './ui/banks.js';
import { openAttributeTable, closeAttributeTable } from './ui/attribute-table.js';

applyTheme();
import { makeMovable } from './ui/panel.js';
import { BASEMAP_LIST } from './config.js';

const $ = sel => document.querySelector(sel);
const els = {
  menuBtn: $('#ottoMenuBtn'), menu: $('#modMenu'), pagetabs: $('#pagetabs'), panel: $('#pagePanel'), panelBody: $('#pageBody'),
  record: $('#recordPanel'), signin: $('#signin'), headRight: $('#headRight'), headSearch: $('#headSearch'),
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
// The OTTO wordmark (the first O an accent ring, then TTO) is the module menu: press it for every module.
const wordmark = () => h('span.wordmark', { 'aria-hidden': 'true' }, h('span.wm-o'), h('span.wm-t', 'TTO'));
function toggleMenu(open = els.menu.hidden, focusBtn = false) {
  els.menu.hidden = !open;
  els.menuBtn.setAttribute('aria-expanded', String(open));
  if (open) (els.menu.querySelector('[aria-current=page]') || els.menu.querySelector('a'))?.focus();
  else if (focusBtn) els.menuBtn.focus();
}
function buildHeader() {
  clear(els.menuBtn, wordmark(), h('span.crumb'), icon('down', 16));
  els.menuBtn.addEventListener('click', () => toggleMenu());
  clear(els.menu, h('ul', MODULES.map(m => h('li', h('a.modtab', { href: `#/${m.key}`, dataset: { mod: m.key }, onClick: () => toggleMenu(false) }, m.label)))));
  els.menu.addEventListener('keydown', e => {
    const links = [...els.menu.querySelectorAll('a')], i = links.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); toggleMenu(false, true); }
    else if (e.key === 'Tab') toggleMenu(false);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); links[(i + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length].focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); links[e.key === 'Home' ? 0 : links.length - 1].focus(); }
  });
  document.addEventListener('pointerdown', e => { if (!els.menu.hidden && !e.target.closest('.brand-wrap')) toggleMenu(false); });
  // No close-on-focusout: iPad Safari does not focus a link when it is tapped, so focus leaves the menu before the tap's
  // click arrives, and closing then swallowed every module choice (Dec 20). Tab out closes it instead.
  mountSearch(els.headSearch, nav);
  els.headRight.append(
    h('button.ask', { type: 'button', 'aria-label': 'Ask Otto', onClick: openAsk }, icon('sparkle', 18), h('span', 'Ask Otto')),
    h('a.icon-btn.account', { href: '#/admin/settings', 'aria-label': 'Account and settings', title: 'Account' }, icon('user', 20)));
}

function setTabs(mod, page) {
  els.menu.querySelectorAll('.modtab').forEach(a => { if (a.dataset.mod === mod.key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  els.menuBtn.querySelector('.crumb').textContent = mod.label;
  els.menuBtn.setAttribute('aria-label', `Otto: ${mod.label}. Show all modules`);
  els.pagetabs.setAttribute('aria-label', `${mod.label} pages`);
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
  const isMap = mod.key === 'map';
  document.body.dataset.view = isMap ? 'map' : 'page';   // other modules get the whole page (Samuel, Dec 20)
  document.body.dataset.mod = mod.key;
  if (pageChanged) {
    setTabs(mod, page);
    pageRoot?.dispatchEvent(new Event('page:leave'));
    pageRoot = renderPage(mod, page, nav);
    clear(els.panelBody, pageRoot);
    els.panel.dataset.kind = page.kind;
    document.body.dataset.pageKind = page.kind;
    els.panel.setAttribute('aria-label', `${mod.label}: ${page.label}`);
    document.title = `${page.label === 'Overview' ? mod.label : page.label} · Otto`;
    if (isMap) {
      if (current.mod !== 'map') setSide(savedSide());   // back on the map: the panel he had open
      if (window.matchMedia('(max-width: 899px)').matches) setSheet('half');
      M.getMap()?.resize();
    } else { closePopup(); els.panel.hidden = false; els.layers.hidden = true; els.panel.dataset.size = 'full'; }
  }
  const recKey = record ? `${record.entity}:${record.id}` : null;
  if (recKey !== current.rec) {
    if (record) openRecord(els.record, record.entity, record.id, nav, `#/${mod.key}/${page.key}`);
    else closeRecord(els.record);
  }
  current = { mod: mod.key, page: page.key, rec: recKey };
}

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

// ───────────── the button panel (left): Layers and Work, each its own left panel, one open at a time; then the map tools ─────────────
const LS_SIDE = 'otto.next.side';
const savedSide = () => { let v = null; try { v = localStorage.getItem(LS_SIDE); } catch { /* ignore */ } return v === 'none' ? null : ['layers', 'work'].includes(v) ? v : 'layers'; };
function setSide(which) {   // 'layers' | 'work' | null
  els.layers.hidden = which !== 'layers';
  els.panel.hidden = which !== 'work';
  document.body.dataset.side = which || 'none';
  els.side.querySelectorAll('[data-side]').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.side === which)));
  try { localStorage.setItem(LS_SIDE, which || 'none'); } catch { /* ignore */ }
}
function buildSideRail() {
  const btn = (name, label, fn, extra = {}) => h('button.rail-btn', { type: 'button', onClick: fn, ...extra }, icon(name, 20), h('span.rail-label', label));
  const side = (key, name, label, panelId) => btn(name, label, () => setSide(document.body.dataset.side === key ? null : key),
    { dataset: { side: key }, 'aria-expanded': 'false', 'aria-controls': panelId });
  const pitch = btn('pitch', '3D', () => pitch.setAttribute('aria-pressed', String(M.togglePitch())), { 'aria-pressed': 'false', 'aria-label': '3D view' });
  const bm = btn('globe', 'Basemaps', () => toggleBasemaps(bm), { 'aria-expanded': 'false', 'aria-controls': 'basemapPanel' });
  clear(els.side,
    side('layers', 'layers', 'Layers', 'layersPanel'), side('work', 'work', 'Work', 'pagePanel'),
    h('span.rail-sep', { 'aria-hidden': 'true' }),
    bm,
    btn('locate', 'Locate', () => M.locate().catch(e => toast(e.message, { error: true })), { 'aria-label': 'Show my location' }),
    btn('fit', 'Fit all', () => M.fitAll(), { 'aria-label': 'Fit map to visible layers' }),
    pitch,
    btn('table', 'Table', () => {
      if (!$('#attrTable').hidden) return closeAttributeTable();
      const key = M.getCatalog().find(l => M.isEnabled(l.key))?.key || M.getCatalog()[0]?.key;
      if (key) openAttributeTable(key, nav); else toast('No layers yet: add one from Layers');
    }, { 'aria-label': 'Attribute table' }));
  clear(els.layersBody, renderLayersPanel(nav));
}

// The Basemaps chooser (opens beside the button panel)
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
      h('p', 'Ask Otto, the assistant, is being wired into this version next.'),
      h('form.row-actions', { method: 'dialog' }, h('button.btn.primary', 'OK')));
    document.body.append(dlg);
  }
  dlg.showModal();
}

// ───────────── boot ─────────────
async function boot() {
  buildHeader();
  buildSideRail();
  setSide(savedSide());
  els.handle.addEventListener('click', cycleSheet);
  for (const p of [els.layers, els.panel]) p.addEventListener('side:close', () => {   // the panel's collapse arrow
    const was = document.body.dataset.side;
    setSide(null);
    els.side.querySelector(`[data-side=${was}]`)?.focus();
  });
  setSheet('half');
  const movable = makeMovable(els.record);
  els.record.addEventListener('panel:dock', () => movable.dock());
  document.addEventListener('pointerdown', e => {
    if (!els.basemaps.hidden && !e.target.closest('#basemapPanel, .rail-btn[aria-controls=basemapPanel]')) toggleBasemaps(els.side.querySelector('[aria-controls=basemapPanel]'), false);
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
    if (e.key === 'Escape' && !els.basemaps.hidden) { const b = els.side.querySelector('[aria-controls=basemapPanel]'); toggleBasemaps(b, false); b.focus(); return; }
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
  window.__ottoStarted?.();   // the start-up guard in index.html can stand down
  let wasIn = signedIn();
  onAuth(async () => {
    gate();
    const isIn = signedIn();
    if (isIn !== wasIn) {
      wasIn = isIn;
      if (isIn) { await M.loadCatalog(); toast(`Signed in as ${currentUser()?.email || 'you'}`); autoSync({ login: true }); }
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
  const resumed = signedIn() && await resumeBankLink(() => route());   // back from a bank's own sign-in page (Plaid OAuth)
  window.addEventListener('otto:synced', e => { if (e.detail.changed) M.refresh(); });   // new purchases reach the map
  if (!resumed) autoSync();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) autoSync(); });   // the iPhone app coming back
}

boot();
