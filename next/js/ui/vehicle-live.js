// Vehicle › Live (TD-00189): what the car's reader says now, big enough to read from a driver's seat, with a full-screen view
// for the iPad. The reader posts to the vehicle-ingest Edge Function; this page reads v_vehicle_live every 2 seconds while
// it is open and in front. When readings are old it says so and speed and engine speed become dashes.
import { h, clear, toast, icon, dateTime } from '../util.js';
import { select, rpc } from '../api.js';
import { SUPABASE_URL } from '../config.js';
import { MI } from '../vehicle-data.js';
import { SHOWN, shown, liveState, ago, warning, drivesFromMinutes } from '../vehicle-live.js';
import { drive, DRIVE_S } from '../vehicle-sim.js';

const FAST_MS = 2000, SLOW_MS = 10000, ADDRESS = `${SUPABASE_URL}/functions/v1/vehicle-ingest`;
const TILES = ['fuel_pct', 'coolant_c', 'battery_v', 'ambient_c'];
const MORE = Object.keys(SHOWN).filter(k => !['speed_kmh', 'rpm', ...TILES].includes(k));
const isMissing = e => /does not exist|schema cache|could not find/i.test(e?.message || '');

const dash = () => [h('span', { 'aria-hidden': 'true' }, '–'), h('span.sr-only', 'no reading')];
const value = (r, key) => { const v = shown(r, key); return v == null ? dash() : [v, ' ', h('span.live-unit', SHOWN[key][1])]; };

// The display itself. draw(feed, since, fake) can be called as often as wanted: it only touches what changed.
function display() {
  const label = h('span', { role: 'status' }), when = h('span.live-when'), fakeTag = h('span.live-fake', { hidden: true }, 'Fake data');
  const pill = h('p.live-state', h('span.live-dot', { 'aria-hidden': 'true' }), label, when, fakeTag), warn = h('p.live-warn', { role: 'status' });
  const cells = {}, cell = (key, cls) => { cells[key] = h('dd'); return h('div', { class: cls }, h('dt', SHOWN[key][0]), cells[key]); };
  const el = h('section.live-screen', { 'aria-label': 'Live readings' }, pill, h('dl.live-big', cell('speed_kmh', 'live-num'), cell('rpm', 'live-num')), h('dl.live-tiles', TILES.map(k => cell(k, 'live-tile'))), warn);
  const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  let state = null;
  el.draw = (feed, since, fake) => {
    state = liveState(feed, since);
    const r = feed?.readings || {}, w = feed ? warning(r, state.fresh) : { level: 'none', text: 'No readings yet' };
    el.dataset.state = state.key; fakeTag.hidden = !fake;
    put(label, state.label); put(when, state.fresh || state.key === 'none' ? '' : state.key === 'held' ? 'the engine is probably off' : `last heard ${ago(state.age)}`);
    for (const [key, dd] of Object.entries(cells)) {
      // speed and engine speed are only worth showing live; fuel and the rest keep their last value, marked as old
      const v = !state.fresh && (key === 'speed_kmh' || key === 'rpm') ? null : shown(r, key);
      if (dd.dataset.v !== String(v)) { dd.dataset.v = String(v); clear(dd, value(v == null ? {} : r, key)); }
      dd.classList.toggle('old', v != null && !state.fresh);
    }
    warn.className = `live-warn ${w.level}`; put(warn, !state.fresh && feed && w.level !== 'none' ? `When last heard: ${w.text[0].toLowerCase()}${w.text.slice(1)}` : w.text);
    return state;
  };
  return el;
}

// Full screen, kept awake where the browser allows it.
function fullScreen(screen) {
  const home = document.createComment('live'), from = document.activeElement;
  let lock = null;
  const awake = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then(l => { if (dlg.open) lock = l; else l.release(); }).catch(() => {}); };
  const dlg = h('dialog.live-full', { 'aria-label': 'Driving screen', onClose: () => {
    document.removeEventListener('visibilitychange', awake); lock?.release().catch(() => {});
    home.replaceWith(screen); dlg.remove(); from?.focus?.();
  } }, h('button.icon-btn.live-close', { type: 'button', 'aria-label': 'Close driving screen', onClick: () => dlg.close() }, icon('close')));
  screen.replaceWith(home); dlg.append(screen); document.body.append(dlg);
  dlg.showModal(); awake(); document.addEventListener('visibilitychange', awake);
  addEventListener('hashchange', () => dlg.open && dlg.close(), { once: true });
}

export function livePage(body, v) {
  const screen = display(), more = h('dl.fields'), others = h('details', { hidden: true }, h('summary'), h('dl.fields')), drives = h('div'), setup = h('div'), note = h('div');
  let feed = null, at = 0, info = null, fake = null, trouble = '', timer = 0, shutDown = false, loading = false, loadedDrives = 0, drawn = '';
  const since = () => (performance.now() - at) / 1000;

  const draw = () => {
    const now = fake == null ? feed : { age_s: 0, held_s: 0, readings: drive((performance.now() - fake) / 1000 % DRIVE_S) };
    const state = screen.draw(now, fake == null ? since() : 0, fake != null);
    const sig = JSON.stringify([MORE.map(k => shown(now?.readings, k)), now?.extra]);
    if (sig !== drawn) {
      drawn = sig;
      clear(more, MORE.flatMap(k => [h('dt', SHOWN[k][0]), h('dd', value(now?.readings, k))]));
      const names = Object.entries(now?.extra || {});
      others.hidden = !names.length; others.firstChild.textContent = `Other readings from the car (${names.length})`;
      clear(others.lastChild, names.flatMap(([k, x]) => [h('dt', k), h('dd', String(x))]));
    }
    return state;
  };
  const lines = () => clear(note, trouble ? h('p.muted', trouble) : null);

  async function load() {
    try {
      const { data } = await select('v_vehicle_live', { select: 'feed_id,received_at,readings,extra,age_s,held_s', asset_id: `eq.${v.id}`, limit: 1 });
      feed = data[0] || null; at = performance.now(); trouble = '';
      if (feed && Date.now() - loadedDrives > 60000) { loadedDrives = Date.now(); loadDrives(feed.feed_id); }
    } catch (e) {   // the numbers on screen keep getting older by themselves, so they turn to "Signal lost" on their own
      if (isMissing(e)) { trouble = 'The live feed is ready here, but its database tables have not been added yet.'; shutDown = true; }
      else trouble = `Could not reach the database: ${e.message}`;
    }
    lines();
  }
  async function loadDrives(id) {
    try {
      const max = 1000, { data } = await select('vehicle_live_minutes', { select: 'minute,distance_m,speed_max_kmh', feed_id: `eq.${id}`, order: 'minute.desc', limit: max });
      const all = drivesFromMinutes(data), list = (data.length === max ? all.slice(0, -1) : all).slice(0, 10);   // the oldest may be cut off
      clear(drives, h('h3', 'Drives from the reader'), list.length ? h('ul.trip-list', list.map(d => h('li.trip', h('div.trip-main', h('span.trip-route', dateTime(d.startedAt)),
        h('span.trip-meta', `${(d.meters / MI).toFixed(1)} mi · ${Math.round(d.minutes)} min · top ${Math.round(d.topKmh * 1000 / MI)} mph`))))) : h('p.muted', 'None yet.'));
    } catch (e) { clear(drives, h('h3', 'Drives from the reader'), h('p.muted', `Could not load them: ${e.message}`)); }
  }

  // one loop: the screen ages every second, the database is asked every 2 s while the car talks and every 10 s when it doesn't
  let next = 0;
  const tick = async () => {
    if (!body.isConnected) return clearInterval(timer);
    const state = draw();
    if (document.hidden || shutDown || loading || performance.now() < next) return;
    loading = true; await load(); loading = false;
    next = performance.now() + (['live', 'late'].includes(state.key) || ['live', 'late'].includes(draw().key) ? FAST_MS : SLOW_MS) - 100;
  };
  const wake = () => { if (!body.isConnected) return document.removeEventListener('visibilitychange', wake); if (!document.hidden) { next = 0; tick(); } };
  document.addEventListener('visibilitychange', wake);

  const tryIt = h('button.btn.ghost.sm', { type: 'button', 'aria-pressed': 'false', onClick: () => {
    fake = fake == null ? performance.now() - 200000 : null;   // starts a few minutes into the drive
    tryIt.setAttribute('aria-pressed', String(fake != null)); tryIt.lastChild.textContent = fake == null ? 'Try it with fake data' : 'Stop fake data'; draw();
  } }, 'Try it with fake data');

  // ── setup: the address and a key to paste into the reader
  const loadInfo = () => select('vehicle_feeds', { select: 'id,enabled,key_made_at,reader_version', asset_id: `eq.${v.id}`, limit: 1 }).then(({ data }) => { info = data[0] || null; drawSetup(); }).catch(e => { if (!isMissing(e)) clear(setup, h('p.muted', `Could not load the reader’s setup: ${e.message}`)); });
  const copyRow = (id, label, text, hint) => { const input = h('input', { id, type: 'text', readonly: true, value: text, 'aria-describedby': hint ? `${id}-h` : null, onFocus: e => e.currentTarget.select() });
    return h('div.form-field', h('label.form-label', { for: id }, label), h('div.live-copy', input, h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Copy ${label.toLowerCase()}`, onClick: async () => {
      try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { input.focus(); toast('Press and hold to copy.'); } } }, 'Copy')), hint ? h('span.form-hint', { id: `${id}-h` }, hint) : null); };
  function drawSetup(key = null) {
    const make = h('button.btn.sm', { type: 'button', class: `btn sm${info?.key_made_at ? ' ghost' : ''}`, onClick: async () => {
      if (info?.key_made_at && !confirm('Make a new key? The reader stops working until you paste the new one into it.')) return;
      make.disabled = true;
      try { const k = await rpc('vehicle_feed_new_key', { p_asset_id: v.id }); info = { ...info, enabled: true, key_made_at: new Date().toISOString() }; drawSetup(k); setup.querySelector('#live-key')?.focus(); }
      catch (e) { make.disabled = false; toast(`No key made: ${e.message}`, { error: true }); }
    } }, info?.key_made_at ? 'Make a new key' : 'Make a key');
    clear(setup, h('details.live-setup', { open: !!key || !info?.key_made_at }, h('summary', 'Reader setup'),
      copyRow('live-url', 'Address', ADDRESS),
      key ? copyRow('live-key', 'Key', key, 'Shown only now. Paste it into the reader, and don’t send it to anyone. Lost it? Make a new one.')
        : h('p.muted.small', info?.key_made_at ? `Key made ${dateTime(info.key_made_at)}. It can’t be shown again.` : 'The reader needs a key so only your car can send readings.'),
      h('div.row-actions', make),
      h('ol.live-steps', ['Plug the reader in under the dash, join its Wi-Fi (WiCAN_…) and open http://192.168.0.10.',
        'In Settings, set Mode to AP+Station and add your phone’s hotspot. Change the reader’s own Wi-Fi password, and turn on Sleep Mode so it doesn’t drain the battery.',
        'In Automate, set Grouping to Enable, turn on Standard PIDs, and use Scan PIDs to add what the car offers.',
        'Add Destination: HTTPS POST, cycle 2000, the address above, Bearer Token with the key, certificate set default. Tick Enabled, then Submit Changes.',
        'Start the engine. This page says Live within a few seconds.'].map(s => h('li', s)))));
  }

  clear(body, screen, h('div.row-actions', h('button.btn.sm', { type: 'button', onClick: () => fullScreen(screen) }, icon('expand', 16), 'Driving screen'), tryIt), note,
    h('div.dash-grid', h('section.dash-card', h('h3', 'More readings'), more, others), h('section.dash-card', drives, setup)));
  clear(drives, h('h3', 'Drives from the reader'), h('p.muted', 'None yet.'));
  draw(); loadInfo(); timer = setInterval(tick, 1000); setTimeout(tick);
}
