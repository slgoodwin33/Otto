// Live flights (Samuel, Dec 22, ID-00042): while a Live flights layer is on and Otto is in front, ask the flights-live
// Edge Function to pull OpenSky for the view (it shares fresh pulls and keeps inside the daily credits), then reload
// the layer, which reads only the planes in view from aircraft_states (map.js viewFilter).
// Zoomed in to 25 square degrees or less (about New England) a pull costs 1 credit: refresh every 15 s; wider: every 90 s.
import * as M from './map.js';
import { callFunction, signedIn } from './api.js';
import { SOURCES } from './sources.js';
import { h, debounce } from './util.js';

const NEAR = 15_000, FAR = 90_000, AFTER_ERROR = 120_000;
let timer = null, busy = false, chip = null, last = '', lastNote = null;

const liveKeys = () => M.getCatalog().filter(l => SOURCES[l.source]?.live && M.isEnabled(l.key)).map(l => l.key);
const area = b => (b ? (b[2] - b[0]) * (b[3] - b[1]) : Infinity);

function friendly(msg = '') {
  if (/\(404\)|not found/i.test(msg)) return 'Live flights aren’t switched on yet (the flights-live function isn’t deployed).';
  if (/isn't connected|isn’t connected|OPENSKY_CLIENT/i.test(msg)) return 'Live flights need the OpenSky account: add its client ID and secret in Supabase.';
  return `Live flights: ${msg}`;
}
function show(note) {
  const map = M.getMap();
  if (!map) return;
  if (!note) { chip?.remove(); chip = null; return; }
  if (!chip) { chip = h('div.flights-status', { role: 'status' }); map.getContainer().append(chip); }
  chip.classList.toggle('error', !!note.error);
  chip.textContent = note.error ? friendly(note.error)
    : `Live flights · updated ${new Date(note.at || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;
}

export async function refreshFlights() {
  clearTimeout(timer); timer = null;
  const keys = liveKeys();
  if (!keys.length || !M.getMap() || !signedIn()) { show(null); return; }
  if (document.hidden) return;   // picks up again when Otto comes back to the front
  const box = M.viewBox();
  if (!busy) {
    busy = true;
    try { const r = await callFunction('flights-live', box ? { bbox: box } : {}); lastNote = { at: r.pulled_at }; }
    catch (e) { lastNote = { error: e.message }; }
    busy = false;
  }
  keys.forEach(k => M.loadLayer(k));
  show(lastNote);
  timer = setTimeout(refreshFlights, lastNote?.error ? AFTER_ERROR : area(box) <= 25 ? NEAR : FAR);
}

export function initFlights() {
  const map = M.getMap();
  if (!map) return;
  // react only when the set of live layers that are on changes (loading a layer also announces a change)
  M.onLayersChange(() => { const now = liveKeys().join(','); if (now !== last) { last = now; refreshFlights(); } });
  map.on('moveend', debounce(() => { if (liveKeys().length) refreshFlights(); }, 700));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && liveKeys().length) refreshFlights(); });
}
