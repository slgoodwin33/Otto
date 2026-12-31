// Otto — app shell + router (layout per Samuel, Dec 20).
// Header: the OTTO wordmark opens the list of modules; next to it, the current module's pages; search, Ask Otto, account.
// Stage: the map fills it. One button panel (Layers, Ask Otto, 3D, Table, AR, then small Basemaps / Locate) floats on the map,
// just right of the Layers panel (iPad/desktop) or at the top left (iPhone, where Layers rises from the bottom). A search box
// floats on the map too; the header search shows in the other modules (Samuel, Dec 21).
// Every panel is flush with the edge it opens from: Layers left, record and Ask Otto right, attribute table bottom.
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
import { initCars, loadCars } from './car.js';
import { initFlights } from './flights.js';
import { resumeBankLink, autoSync } from './ui/banks.js';
import { openAttributeTable, closeAttributeTable } from './ui/attribute-table.js';
import { toggleChat } from './ui/chat.js';
import { openAR } from './ui/ar.js';
import { toggleAccountCard } from './ui/account.js';
import { legendPanel } from './ui/legend.js';

applyTheme();
import { makeMovable } from './ui/panel.js';
import { movable as placeable } from './ui/movable.js';
import { BASEMAP_LIST } from './config.js';

const $ = sel => document.querySelector(sel);
const els = {
  menuBtn: $('#ottoMenuBtn'), menu: $('#modMenu'), pagetabs: $('#pagetabs'), panel: $('#pagePanel'), panelBody: $('#pageBody'),
  record: $('#recordPanel'), signin: $('#signin'), headRight: $('#headRight'), headSearch: $('#headSearch'),
  handle: $('#sheetHandle'), basemaps: $('#basemapPanel'), tools: $('#mapTools'), legend: $('#legendPanel'),
  side: $('#sideRail'), layers: $('#layersPanel'), layersBody: $('#layersBody'), mapSearch: $('#mapSearch')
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
  clear(els.menu, h('ul', MODULES.filter(m => m.menu !== false).map(m => h('li', h('a.modtab', { href: `#/${m.key}`, dataset: { mod: m.key }, onClick: () => toggleMenu(false) }, m.label)))));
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
  mountSearch(els.mapSearch, nav, { id: 'mapSearchInput', onMap: true });
  const acct = h('button.icon-btn.account', { type: 'button', 'aria-label': 'Account and settings', title: 'Account', 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
    onClick: () => toggleAccountCard(acct, nav) }, icon('user', 20));
  els.headRight.append(
    h('button.ask', { type: 'button', 'aria-label': 'Ask Otto', onClick: () => toggleChat() }, icon('sparkle', 18), h('span', 'Ask Otto')), acct);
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
      els.panel.hidden = true;   // the map has no page: everything is in the Layers panel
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

// ───────────── the button panel (left): Layers (map and work layers in one panel, Dec 21), Ask Otto, 3D, Table, AR; small Basemaps + Locate ─────────────
const LS_SIDE = 'otto.next.side';
const savedSide = () => { let v = null; try { v = localStorage.getItem(LS_SIDE); } catch { /* ignore */ } return v === 'none' ? null : 'layers'; };
function setSide(which) {   // 'layers' | null
  els.layers.hidden = which !== 'layers';
  if (document.body.dataset.view === 'map') els.panel.hidden = true;
  document.body.dataset.side = which || 'none';
  els.side.querySelectorAll('[data-side]').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.side === which)));
  try { localStorage.setItem(LS_SIDE, which || 'none'); } catch { /* ignore */ }
}
function buildSideRail() {
  const btn = (name, label, fn, extra = {}) => h('button.rail-btn', { type: 'button', onClick: fn, ...extra }, icon(name, 20), h('span.rail-label', label));
  const mini = (name, label, fn, extra = {}) => h('button.rail-mini', { type: 'button', onClick: fn, title: label, 'aria-label': label, ...extra }, icon(name, 18));
  const pitch = btn('pitch', '3D', () => pitch.setAttribute('aria-pressed', String(M.togglePitch())), { 'aria-pressed': 'false', 'aria-label': '3D terrain' });
  document.addEventListener('otto:pitch', e => pitch.setAttribute('aria-pressed', String(M.togglePitch(!!e.detail))));
  document.addEventListener('otto:3d', e => pitch.setAttribute('aria-pressed', String(!!e.detail)));   // tilted with two fingers
  // the compass: shows once the map is turned; tap → north up
  const compass = mini('compass', 'North up', () => M.northUp(), { hidden: true, 'aria-label': 'Compass: turn the map north up' });
  compass.classList.add('rail-compass');
  M.onBearing(b => { compass.hidden = Math.abs(b) < 1; compass.style.setProperty('--bearing', `${-b}deg`); });
  // the map tools (Samuel, Dec 27): small icon buttons on the map itself, top right: base maps, my location, legend, compass
  const tool = (name, label, fn, extra = {}) => h('button.map-tool', { type: 'button', onClick: fn, title: label, 'aria-label': label, ...extra }, icon(name, 18));
  const bm = tool('globe', 'Basemaps', () => toggleBasemaps(bm), { 'aria-expanded': 'false', 'aria-controls': 'basemapPanel' });
  const lg = tool('legend', 'Legend', () => toggleLegend(lg), { 'aria-expanded': 'false', 'aria-controls': 'legendPanel' });
  compass.className = 'map-tool map-compass';
  clear(els.tools, bm, tool('locate', 'Show my location', () => M.locate().catch(e => toast(e.message, { error: true }))), lg, compass);
  clear(els.side,
    btn('layers', 'Layers', () => setSide(document.body.dataset.side === 'layers' ? null : 'layers'),
      { dataset: { side: 'layers' }, 'aria-expanded': 'false', 'aria-controls': 'layersPanel' }),
    btn('sparkle', 'Ask Otto', () => toggleChat(), { 'aria-label': 'Ask Otto', dataset: { chat: '' }, 'aria-expanded': 'false', 'aria-controls': 'chatPanel' }),
    h('span.rail-sep', { 'aria-hidden': 'true' }),
    pitch,
    btn('table', 'Table', () => {
      if (!$('#attrTable').hidden) return closeAttributeTable();
      openAttributeTable(null, nav);
    }, { 'aria-label': 'Attribute table' }),
    btn('ar', 'AR', () => openAR(nav), { 'aria-label': 'Augmented reality: see nearby records through the camera' }),
  );
  clear(els.layersBody, renderLayersPanel(nav));
}

// The legend: every layer that's on, and how it's symbolized (js/ui/legend.js); stays open while the map moves
let legendBody = null;
function toggleLegend(btn, force) {
  const open = force ?? els.legend.hidden;
  btn.setAttribute('aria-expanded', String(open));
  if (!open) { els.legend.hidden = true; legendBody?.dispose?.(); legendBody = null; return; }
  toggleBasemaps(els.tools.querySelector('[aria-controls=basemapPanel]'), false);
  legendBody = legendPanel(() => { toggleLegend(btn, false); btn.focus(); });
  clear(els.legend, legendBody);
  els.legend.hidden = false;
  els.legend.querySelector('button')?.focus();
}

// The Basemaps chooser (opens beside the map tools)
function toggleBasemaps(btn, force) {
  const open = force ?? els.basemaps.hidden;
  btn.setAttribute('aria-expanded', String(open));
  if (!open) { els.basemaps.hidden = true; return; }
  if (!els.legend.hidden) toggleLegend(els.tools.querySelector('[aria-controls=legendPanel]'), false);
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

// ───────────── boot ─────────────
async function boot() {
  buildHeader();
  buildSideRail();
  setSide(savedSide());
  els.handle.addEventListener('click', cycleSheet);
  els.layers.addEventListener('side:close', () => {   // the panel's collapse arrow
    setSide(null);
    els.side.querySelector('[data-side=layers]')?.focus();
  });
  setSheet('half');
  const movable = makeMovable(els.record);
  els.record.addEventListener('panel:dock', () => movable.dock());
  // Samuel, Dec 28: "the table and panels and everything should be dragable" (js/ui/movable.js; the table: attribute-table.js)
  placeable(els.layers, { key: 'layers', handle: '.lp-bar', name: 'Layers panel', docked: 'left', widthVar: '--panel-w', floatClass: 'layers-floating', phone: 'sheet', minW: 300 });
  placeable($('#chatPanel'), { key: 'chat', handle: '.chat-head', name: 'Ask Otto panel', docked: 'right', floatClass: 'chat-floating', phone: 'none', minW: 320 });
  placeable(els.legend, { key: 'legend', handle: '.bm-head', name: 'legend', phone: 'move', minW: 200, minH: 120 });
  placeable(els.basemaps, { key: 'basemaps', handle: '.bm-head', name: 'basemap chooser', phone: 'move', minW: 200, minH: 120 });
  document.addEventListener('pointerdown', e => {
    if (!els.basemaps.hidden && !e.target.closest('#basemapPanel, [aria-controls=basemapPanel]')) toggleBasemaps(els.tools.querySelector('[aria-controls=basemapPanel]'), false);
  });
  M.onFeatureClick((hits, lngLat) => {
    const { mod, page } = parse();
    const open = hit => nav(`#/${mod.key}/${page.key}/${hit.entity}:${hit.id}`);
    // the record panel stays open and swaps to the dot he tapped (Samuel's spec)
    if (current.rec && hits[0].entity !== 'remote') open(hits[0]);
    if (window.matchMedia('(max-width: 899px)').matches && document.body.dataset.side === 'layers') setSide(null);   // make room for the popup on iPhone
    showPopup(M.getMap(), hits, lngLat, open);
  });
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !els.basemaps.hidden) { const b = els.tools.querySelector('[aria-controls=basemapPanel]'); toggleBasemaps(b, false); b.focus(); return; }
    if (e.key === 'Escape' && !els.legend.hidden && els.legend.contains(document.activeElement)) { const b = els.tools.querySelector('[aria-controls=legendPanel]'); toggleLegend(b, false); b.focus(); return; }
    if (e.key === 'Escape' && document.querySelector('.feat-pop') && !document.querySelector('dialog[open]')) { closePopup(); return; }
    if (e.key === 'Escape' && current.rec && !document.querySelector('dialog[open]') && !['globalSearch', 'mapSearchInput'].includes(document.activeElement?.id)) {
      const { mod, page } = parse(); nav(`#/${mod.key}/${page.key}`);
    }
  });

  let recovering = takeRecoveryFromHash();   // came back from a "reset your password" email
  if (!location.hash) history.replaceState(null, '', '#/home');   // OTTO opens on Home (Dec 31, TD-00208)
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
      if (isIn) { await M.loadCatalog(); loadCars(); toast(`Signed in as ${currentUser()?.email || 'you'}`); autoSync({ login: true }); }
      else M.clearData();
      current = { mod: null, page: null, rec: null };
      route();
    }
  });

  try {
    if (typeof maplibregl === 'undefined') throw new Error('Map library did not load');
    await M.initMap('map');
    initCars(M.getMap(), nav, M.onStyle); loadCars(); initFlights();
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
