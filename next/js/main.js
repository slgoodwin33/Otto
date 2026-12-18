// Otto (new) — app shell + router.
// Layout: global header (brand · module tabs · search · Ask Otto · account), page tabs for the
// current module, and the stage: the map fills it; the page panel docks left (iPad/desktop) or
// rises as a sheet (iPhone); records open in a side panel on the right; attribute table below.
// Routes: #/<module>/<page>[/<entity>:<id>]
import { h, clear, icon, toast } from './util.js';
import { signedIn, onAuth, currentUser } from './api.js';
import { MODULES, findModule, findPage } from './modules.js';
import * as M from './map.js';
import { renderPage } from './ui/pages.js';
import { openRecord, closeRecord } from './ui/record.js';
import { showPopup, closePopup } from './ui/popup.js';
import { mountSearch } from './ui/search.js';
import { showSignIn, hideSignIn } from './ui/signin.js';
import { openAttributeTable, closeAttributeTable } from './ui/attribute-table.js';

const $ = sel => document.querySelector(sel);
const els = {
  modtabs: $('#modtabs'), pagetabs: $('#pagetabs'), panel: $('#pagePanel'), panelBody: $('#pageBody'),
  record: $('#recordPanel'), signin: $('#signin'), rail: $('#toolRail'), headRight: $('#headRight'), handle: $('#sheetHandle')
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
  mountSearch(els.headRight, nav);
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
  if (current.mod !== mod.key) M.ensureLayers(mod.layers || []);
  if (pageChanged) {
    setTabs(mod, page);
    pageRoot?.dispatchEvent(new Event('page:leave'));
    pageRoot = renderPage(mod, page, nav);
    clear(els.panelBody, pageRoot);
    els.panel.dataset.kind = page.kind;
    document.body.dataset.pageKind = page.kind;
    els.panel.setAttribute('aria-label', `${mod.label}: ${page.label}`);
    if (window.matchMedia('(max-width: 899px)').matches) setSheet(page.kind === 'table' || page.kind === 'admin' ? 'full' : 'half');
    document.title = `${page.label === 'Overview' ? mod.label : page.label} · Otto`;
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
  els.panel.dataset.size = size;
  els.handle.setAttribute('aria-label', size === 'full' ? 'Show more map' : 'Show more of the page');
}
function cycleSheet() {
  const i = SIZES.indexOf(els.panel.dataset.size || 'half');
  setSheet(i >= 2 ? 'peek' : SIZES[i + 1]);
}

// ───────────── tool rail (right side of the map) ─────────────
function buildRail() {
  const btn = (name, label, fn) => h('button.rail-btn', { type: 'button', 'aria-label': label, title: label, onClick: fn }, icon(name, 20));
  const pitch = btn('pitch', '2D / 3D', () => pitch.setAttribute('aria-pressed', String(M.togglePitch())));
  pitch.setAttribute('aria-pressed', 'false');
  clear(els.rail,
    btn('layers', 'Layers', () => nav('#/map/layers')),
    btn('globe', 'Basemap: Dark, Light, Satellite', () => {
      const order = ['dark', 'light', 'satellite'];
      const next = order[(order.indexOf(M.getBasemap()) + 1) % order.length];
      M.setBasemap(next); toast(`Basemap: ${next[0].toUpperCase()}${next.slice(1)}`);
    }),
    btn('locate', 'Show my location', () => M.locate().catch(e => toast(e.message, { error: true }))),
    btn('fit', 'Fit to visible layers', () => M.fitAll()),
    pitch,
    btn('table', 'Attribute table', () => {
      if (!$('#attrTable').hidden) return closeAttributeTable();
      const key = M.getCatalog().find(l => M.isEnabled(l.key))?.key || M.getCatalog()[0]?.key;
      if (key) openAttributeTable(key, nav); else toast('Sign in to load layers');
    }));
}

// ───────────── Ask Otto (placeholder until the assistant is wired to the new database) ─────────────
function openAsk() {
  let dlg = $('#askDialog');
  if (!dlg) {
    dlg = h('dialog#askDialog', { 'aria-labelledby': 'askTitle' },
      h('h2#askTitle', 'Ask Otto'),
      h('p', 'Otto chat will connect to this new database after the data migration. Until then, Ask Otto, bank sync and the old Home are in the old Otto.'),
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
  els.handle.addEventListener('click', cycleSheet);
  setSheet('half');
  M.onFeatureClick((entity, id, layerKey, lngLat, props) => {
    const { mod, page } = parse();
    const open = () => nav(`#/${mod.key}/${page.key}/${entity}:${id}`);
    if (!lngLat) return open();
    if (window.matchMedia('(max-width: 899px)').matches && els.panel.dataset.size !== 'peek') setSheet('peek');
    showPopup(M.getMap(), { entity, id, lngLat, props }, open);
  });
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.querySelector('.feat-pop') && !document.querySelector('dialog[open]')) { closePopup(); return; }
    if (e.key === 'Escape' && current.rec && !document.querySelector('dialog[open]') && document.activeElement?.id !== 'globalSearch') {
      const { mod, page } = parse(); nav(`#/${mod.key}/${page.key}`);
    }
  });

  if (!location.hash) history.replaceState(null, '', '#/map/layers');
  const gate = () => {
    if (signedIn()) { hideSignIn(els.signin); document.body.classList.remove('signed-out'); }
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
}

boot();
