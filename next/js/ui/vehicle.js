// Vehicle module (Samuel, Dec 21): like Body, with the car in 3D, trips, fuel, tire pressure and the service log.
// Every page is about one car, picked at the top (remembered on this device). Cars are assets (v_assets_vehicles).
// Drives come from the phone's location points, worked out here in the browser; nothing is saved until he saves one.
// Two tables are proposed, not guaranteed to exist yet (docs/proposals/vehicle-tables.sql): vehicle_trips and
// vehicle_tire_readings. Until then those parts say so and everything else works.
import { h, clear, money, date, dateTime, localToday, toast, icon, humanize } from '../util.js';
import { select, insert, updateWhere } from '../api.js';
import { TIME_ZONE } from '../config.js';
import { bars, line, kpis, lastDays, dayTick } from './charts.js';
import { loadLib, modelUrl, modelBlock, openViewer } from './viewer3d.js';
import { showVehicle } from '../car.js';
import { livePage } from './vehicle-live.js';
import { MI, SERVICE_KINDS, TIRES, detectDrives, fuelEconomy, latestOdometer, serviceStatus, tireState } from '../vehicle-data.js';

const LS_PICK = 'otto.next.vehicle';
const picked = () => { try { return localStorage.getItem(LS_PICK); } catch { return null; } };
export function pickVehicle(id) { try { localStorage.setItem(LS_PICK, String(id)); } catch { /* private mode */ } }

const VEHICLE_COLS = 'id,code,item,make,vehicle_model,year,vin,plate,odometer_miles,odometer_on,place,lat,lng';
const isMissingTable = e => /does not exist|schema cache|could not find the table/i.test(e?.message || '');
const missing = e => { if (isMissingTable(e)) return { missing: true }; throw e; };
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString('en-CA'); };
const dayOf = iso => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(iso));
const short = iso => date(iso, { month: 'short', day: 'numeric' });
const mi = m => (m / MI).toFixed(1);
const n0 = v => Math.round(v).toLocaleString();
const hm = min => (min < 60 ? `${Math.round(min)} min` : `${Math.floor(min / 60)} h ${Math.round(min % 60)} min`);
const card = (title, ...kids) => h('section.dash-card', title ? h('h3', title) : null, ...kids);
const failed = (box, what) => e => clear(box, h('p.error', `Could not load ${what}.`), h('p.muted', e.message));

// ───────────── data ─────────────
const fuelOf = id => select('fuel_logs', { select: 'id,filled_on,station,gallons,total_cents,odometer_miles,full_tank,transaction_id', asset_id: `eq.${id}`, order: 'filled_on.desc,id.desc', limit: 1000 }).then(r => r.data);
const servicesOf = id => select('vehicle_services', { select: 'id,service_on,kind,description,odometer_miles,cost_cents,shop,next_due_on,next_due_miles', asset_id: `eq.${id}`, order: 'service_on.desc,id.desc', limit: 1000 }).then(r => r.data);
const readingsOf = id => select('vehicle_tire_readings', { select: 'id,measured_on,fl_psi,fr_psi,rl_psi,rr_psi,notes', asset_id: `eq.${id}`, order: 'measured_on.desc,id.desc', limit: 100 }).then(r => r.data).catch(missing);
const targetsOf = id => select('asset_vehicles', { select: 'tire_psi_front,tire_psi_rear', asset_id: `eq.${id}`, limit: 1 }).then(r => r.data[0] || {}).catch(missing);
const modelOf = id => select('models', { select: 'id,code,name,file_path,file_bytes', asset_id: `eq.${id}`, limit: 1 }).then(r => r.data[0] || null);

// Location points for the last n days. The API caps how many rows one request returns, so read on until all are in.
let drivesCache = null;   // { days, at, promise }
function drivesFor(days) {
  if (drivesCache?.days === days && Date.now() - drivesCache.at < 120000) return drivesCache.promise;
  const promise = (async () => {
    const since = new Date(); since.setDate(since.getDate() - (days - 1)); since.setHours(0, 0, 0, 0);
    const query = { select: 'recorded_at,lat,lon,speed_kmh,accuracy_m', recorded_at: `gte.${since.toISOString()}`, order: 'recorded_at.asc' };
    const points = [];
    let total = Infinity;
    while (points.length < total) {
      const r = await select('location_points', { ...query, limit: 5000, offset: points.length }, { count: true });
      if (!r.data.length) break;
      points.push(...r.data); total = r.total ?? points.length;
    }
    const { data: places } = await select('locations', { select: 'id,name,lat,lng,radius_m', limit: 2000 });
    return { drives: detectDrives(points, places).reverse(), points: points.length };
  })();
  drivesCache = { days, at: Date.now(), promise };
  promise.catch(() => { drivesCache = null; });
  return promise;
}

// ───────────── page frame: which car, then the page ─────────────
export function renderVehicle(mod, page, nav, tablePage) {
  const root = h('div.page.page-vehicle', h('p.muted', 'Loading…'));
  const load = () => select('v_assets_vehicles', { select: VEHICLE_COLS, status: 'eq.owned', order: 'id.asc' }).then(({ data: cars }) => {
    const v = cars.find(c => String(c.id) === picked()) || cars[0];
    const body = h('div.vehicle-body');
    const adding = h('div');
    const addBtn = h('button.btn.ghost.sm', { type: 'button', 'aria-expanded': 'false', onClick: () => {
      const open = !adding.firstChild;
      addBtn.setAttribute('aria-expanded', String(open));
      clear(adding, open ? addVehicleForm(id => { if (id) pickVehicle(id); load(); root.parentElement?.scrollTo(0, 0); }) : null);
      adding.querySelector('input')?.focus();
    } }, icon('plus', 16), 'Add vehicle');
    clear(root,
      h('div.vehicle-head', h('h2.page-title', page.key === 'overview' ? v?.item || 'Vehicle' : page.label),
        cars.length > 1 ? h('div.vehicle-pick', { role: 'group', 'aria-label': 'Vehicle' }, cars.map(c => h('button.size-opt', { type: 'button', 'aria-pressed': String(c === v),
          onClick: () => { pickVehicle(c.id); load(); } }, c.item))) : null,
        h('span.spacer'), page.key === 'overview' ? addBtn : null),
      adding, body);
    if (!v) { clear(body, h('p.empty-note', 'No vehicles yet. Add one to track its trips, fuel, tires and service.')); if (page.key !== 'overview') root.querySelector('.vehicle-head').append(addBtn); return; }
    const log = page.log && tablePage(mod, { ...page.log, key: page.key }, nav, { fixed: { asset_id: `eq.${v.id}` }, noTitle: true });
    ({ overview: overviewPage, live: livePage, trips: tripsPage, fuel: fuelPage, tires: tiresPage, service: servicePage })[page.key](body, v, { nav, log });
  }).catch(failed(root, 'your vehicles'));
  load();
  return root;
}

// ───────────── forms ─────────────
let formSeq = 0;
// fields: { key, label, type: text|number|date|money|check|choice, value, required, step, min, max, values, hint }
function form(label, fields, saveText, onSave) {
  const n = ++formSeq, inputs = {}, msg = h('p.form-msg', { role: 'alert' });
  const field = f => {
    const id = `vf${n}-${f.key}`, hint = f.hint ? h('span.form-hint', { id: `${id}-h` }, f.hint) : null;
    const common = { id, name: f.key, required: !!f.required, 'aria-describedby': hint ? `${id}-h` : null };
    if (f.type === 'check') {
      inputs[f.key] = h('input', { ...common, type: 'checkbox', checked: !!f.value });
      return h('label.check-field', { for: id }, inputs[f.key], f.label);
    }
    inputs[f.key] = f.type === 'choice' ? h('select', common, f.values.map(v => h('option', { value: v, selected: v === f.value }, humanize(v))))
      : h('input', { ...common, type: f.type === 'money' ? 'number' : f.type || 'text', value: f.value ?? '', min: f.min ?? (['number', 'money'].includes(f.type) ? 0 : null), max: f.max,
        step: f.type === 'money' ? '0.01' : f.step, inputmode: ['number', 'money'].includes(f.type) ? 'decimal' : null, autocomplete: 'off' });
    return h('div.form-field', h('label.form-label', { for: id }, f.label), inputs[f.key], hint);
  };
  const btn = h('button.btn.primary', { type: 'submit' }, saveText);
  const el = h('form.vehicle-form', { 'aria-label': label, onSubmit: async e => {
    e.preventDefault();
    const out = {};
    for (const f of fields) {
      const i = inputs[f.key], raw = i.value.trim();
      out[f.key] = f.type === 'check' ? i.checked : raw === '' ? null : f.type === 'money' ? Math.round(Number(raw) * 100) : f.type === 'number' ? Number(raw) : raw;
    }
    btn.disabled = true; msg.textContent = '';
    try { await onSave(out); } catch (err) { msg.textContent = `Not saved: ${err.message}`; btn.disabled = false; }
  } }, h('div.form-grid', fields.filter(f => f.type !== 'check').map(field)), fields.filter(f => f.type === 'check').map(field), msg, h('div.row-actions', btn));
  el.inputs = inputs;
  return el;
}

// The old vehicles table still feeds assets: its trigger creates the asset and its vehicle record together.
function addVehicleForm(done) {
  return form('Add vehicle', [
    { key: 'year', label: 'Year', type: 'number', min: 1900, max: 2100, step: 1, required: true }, { key: 'make', label: 'Make', required: true }, { key: 'model', label: 'Model', required: true },
    { key: 'odometer_miles', label: 'Odometer (miles)', type: 'number', step: 1 }, { key: 'plate', label: 'Plate' }, { key: 'vin', label: 'VIN' }, { key: 'purchased_on', label: 'Bought', type: 'date' }],
  'Add vehicle', async v => {
    const row = await insert('vehicles', { ...v, name: `${v.make} ${v.model}`, odometer_on: v.odometer_miles == null ? null : localToday() });
    toast(`${v.year} ${v.make} ${v.model} added.`);
    const { data } = await select('v_assets_vehicles', { select: 'id', legacy_vehicle_id: `eq.${row.id}`, limit: 1 }).catch(() => ({ data: [] }));
    done(data[0]?.id);
  });
}

// ───────────── Overview ─────────────
function overviewPage(body, v, { nav }) {
  const hero = h('div.car-hero'), nums = h('div', h('p.muted', 'Loading…'));
  const tires = card('Tire pressure', h('p.muted', 'Loading…')), next = card('Next service', h('p.muted', 'Loading…')),
    drives = card(null, h('p.muted', 'Loading drives…')), gas = card(null, h('p.muted', 'Loading…'));
  clear(body, h('div.car-top', hero, nums), h('div.dash-grid', tires, next, drives, gas));
  drawHero(hero, v);

  Promise.all([fuelOf(v.id), servicesOf(v.id)]).then(([fuel, services]) => {
    const odo = latestOdometer(v, fuel, services), eco = fuelEconomy(fuel).average, year = daysAgo(365);
    const spent = (rows, key, on) => rows.filter(r => r[on] >= year).reduce((s, r) => s + (r[key] || 0), 0);
    const f = spent(fuel, 'total_cents', 'filled_on'), s = spent(services, 'cost_cents', 'service_on');
    clear(nums, kpis([
      { label: 'Odometer', value: odo ? `${n0(odo.miles)} mi` : '–', sub: odo?.on ? `as of ${date(odo.on)}` : odo ? null : 'add it with a fill-up' },
      { label: 'Fuel economy', value: eco ? `${eco.toFixed(1)} mpg` : '–', sub: eco ? 'between full tanks' : 'needs 2 full fill-ups' },
      { label: 'Logged costs, 12 months', value: f + s ? money(f + s) : '–', sub: `${money(f)} gas · ${money(s)} service` }]),
    h('dl.fields', [['Plate', v.plate], ['VIN', v.vin], ['Parked at', v.place]].filter(([, x]) => x).flatMap(([k, x]) => [h('dt', k), h('dd', x)])),
    h('div.row-actions',
      v.lat != null ? h('button.btn.ghost.sm', { type: 'button', onClick: () => showVehicle(v) }, icon('map', 16), 'Show on map') : null,
      h('a.btn.ghost.sm', { href: `#/vehicle/overview/asset:${v.id}` }, 'Open record')));
    const list = serviceStatus(services, odo?.miles, localToday());
    clear(next, h('h3', 'Next service'), serviceList(list.slice(0, 4)), h('a.card-link', { href: '#/vehicle/service' }, 'Service log'));
    const months = [...Array(6)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5 + i); return d.toLocaleDateString('en-CA').slice(0, 7); });
    clear(gas, fuel.length ? bars('Gas cost by month', months.map(m => ({ label: date(`${m}-15`, { month: 'long', year: 'numeric' }), tick: date(`${m}-15`, { month: 'short' }),
      value: fuel.filter(x => x.filled_on?.startsWith(m)).reduce((t, x) => t + (x.total_cents || 0), 0) })), { fmt: money }) : [h('h3', 'Gas cost by month'), h('p.muted', 'No fill-ups logged yet.')],
    h('a.card-link', { href: '#/vehicle/fuel' }, 'Fuel'));
  }).catch(e => { for (const box of [nums, next, gas]) failed(box, 'fuel and service')(e); });

  Promise.all([readingsOf(v.id), targetsOf(v.id)]).then(([r, t]) => clear(tires, h('h3', 'Tire pressure'),
    r.missing ? waiting('Tire pressure') : r.length ? [tireDiagram(r[0], t), h('p.muted.small', `Checked ${date(r[0].measured_on)}`)] : h('p.muted', 'No readings yet.'),
    h('a.card-link', { href: '#/vehicle/tires' }, 'Tires'))).catch(failed(tires, 'tire pressure'));

  drivesFor(7).then(({ drives: list, points }) => clear(drives, points ? milesChart('Miles driven, last 7 days', list, 7) : [h('h3', 'Miles driven, last 7 days'), h('p.muted', 'No phone location in the last 7 days.')],
    h('a.card-link', { href: '#/vehicle/trips' }, 'Trips'))).catch(failed(drives, 'drives'));
}

const waiting = what => h('p.muted', `${what} is ready here, but its database table has not been added yet.`);

function drawHero(hero, v) {
  clear(hero, h('p.v3d-status', { role: 'status' }, 'Loading 3D model…'));
  modelOf(v.id).then(async model => {
    if (!model) return clear(hero, h('div.hero-none', modelBlock({ kind: 'asset', id: Number(v.id), name: v.item }, null, () => drawHero(hero, v))));
    const [src] = await Promise.all([modelUrl(model), loadLib()]);
    const status = hero.querySelector('.v3d-status');
    const mv = document.createElement('model-viewer');
    // pan-y: on the iPhone a sideways drag turns the car and an up/down drag still scrolls the page
    Object.entries({ src, alt: `3D model of ${v.item}`, 'camera-controls': '', 'disable-zoom': '', 'touch-action': 'pan-y', 'interaction-prompt': 'none', 'shadow-intensity': '1',
      'environment-image': 'neutral', 'camera-orbit': '35deg 72deg auto' }).forEach(([k, val]) => mv.setAttribute(k, val));
    mv.addEventListener('load', () => { status?.remove(); hero.dataset.loaded = 'true'; });
    mv.addEventListener('error', () => { if (status) { status.textContent = 'This model could not be shown.'; status.classList.add('error'); } });
    hero.prepend(mv);
    hero.append(h('button.btn.sm.hero-open', { type: 'button', onClick: () => openViewer(model) }, icon('expand', 16), 'Full screen'));
  }).catch(e => clear(hero, h('p.v3d-status.error', `Could not load the 3D model: ${e.message}`)));
}

// ───────────── Trips ─────────────
function milesChart(title, list, days) {
  const by = new Map();
  for (const d of list) { const k = dayOf(d.startedAt); by.set(k, (by.get(k) || 0) + d.meters); }
  const all = lastDays(days);
  return bars(title, all.map((k, i) => ({ label: short(k), value: (by.get(k) || 0) / MI, tick: dayTick(k, days > 7 ? 7 : 1, i, days) })), { fmt: x => `${x.toFixed(1)} mi` });
}

function tripsPage(body, v) {
  let days = 7, seq = 0;
  const out = h('div', { 'aria-live': 'polite' });
  const range = h('div.vehicle-pick', { role: 'group', 'aria-label': 'Period' });
  const drawRange = () => clear(range, [7, 30].map(n => h('button.size-opt', { type: 'button', 'aria-pressed': String(n === days), onClick: () => { days = n; drawRange(); draw(); } }, `${n} days`)));
  const draw = async () => {
    const mine = ++seq;
    clear(out, h('p.muted', 'Finding drives…'));
    try {
      const [{ drives, points }, saved] = await Promise.all([drivesFor(days),
        select('vehicle_trips', { select: 'started_at,asset:assets(item)', source: 'eq.phone', started_at: `gte.${daysAgo(days)}`, limit: 1000 }).then(r => r.data).catch(missing)]);
      if (mine !== seq) return;
      if (!points) return clear(out, h('p.empty-note', `No phone location in the last ${days} days, so there are no drives to show.`));
      if (!drives.length) return clear(out, h('p.empty-note', `No drives found in the last ${days} days.`));
      const savedAt = new Map(saved.missing ? [] : saved.map(s => [Date.parse(s.started_at), s.asset?.item]));
      const total = drives.reduce((s, d) => s + d.meters, 0), mins = drives.reduce((s, d) => s + d.minutes, 0);
      clear(out, kpis([{ label: 'Drives', value: String(drives.length) }, { label: 'Miles', value: mi(total) }, { label: 'Time driving', value: hm(mins) }]),
        card(null, milesChart(`Miles by day, last ${days} days`, drives, days)),
        saved.missing ? waiting(`Saving a drive to ${v.item}`) : null,
        h('ul.trip-list', drives.map(d => tripRow(d, v, saved.missing ? undefined : savedAt.has(Date.parse(d.startedAt)) ? savedAt.get(Date.parse(d.startedAt)) || 'a vehicle' : null))));
    } catch (e) { if (mine === seq) failed(out, 'your drives')(e); }
  };
  drawRange();
  clear(body, range, h('p.muted.small', 'Found from your phone’s location. Rides in someone else’s car show up too, so save the ones that belong to this car.'), out);
  draw();
}

// savedTo: undefined = saving isn't available, null = not saved, text = the car it is saved to
function tripRow(d, v, savedTo) {
  const side = h('div.trip-side');
  const name = p => p.place?.name || 'Unnamed place';
  const route = `${name(d.start)} to ${name(d.end)}`;
  const draw = to => clear(side, to === undefined ? null : to ? h('span.badge', `Saved to ${to}`)
    : h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Save drive to ${v.item}: ${route}, ${dateTime(d.startedAt)}`, onClick: async e => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        await insert('vehicle_trips', { asset_id: v.id, started_at: d.startedAt, ended_at: d.endedAt, distance_m: d.meters, top_speed_kmh: Math.round(d.topKmh), source: 'phone',
          start_lat: d.start.lat, start_lon: d.start.lon, start_location_id: d.start.place?.id ?? null, end_lat: d.end.lat, end_lon: d.end.lon, end_location_id: d.end.place?.id ?? null });
        draw(v.item); toast(`Drive saved to ${v.item}.`);
      } catch (err) { btn.disabled = false; toast(`Not saved: ${err.message}`, { error: true }); }
    } }, 'Save'));
  draw(savedTo);
  return h('li.trip', h('div.trip-main', h('span.trip-route', route),
    h('span.trip-meta', `${dateTime(d.startedAt)} · ${mi(d.meters)} mi · ${hm(d.minutes)} · top ${Math.round(d.topKmh * 1000 / MI)} mph`)), side);
}

// ───────────── Fuel ─────────────
const GAS = /\b(shell|speedway|super petro\w*|circle k|sunoco|irving|citgo|a\.?\s?l\.? prime|exxon\w*|mobil|gulf|bp|valero|cumberland|getty|marathon|chevron|xtra mart|global|wawa|sheetz)\b/i;
function fuelPage(body, v, { log }) {
  const top = h('div', h('p.muted', 'Loading…')), bank = h('div'), slot = h('div');
  const add = h('button.btn.primary.sm', { type: 'button', 'aria-expanded': 'false', onClick: () => (slot.firstChild ? shut() : open()) }, icon('plus', 16), 'Log fill-up');
  const shut = () => { clear(slot); add.setAttribute('aria-expanded', 'false'); };
  const open = (from = null) => {
    const f = form('Log fill-up', [{ key: 'filled_on', label: 'Date', type: 'date', required: true, value: from?.on || localToday() }, { key: 'gallons', label: 'Gallons', type: 'number', step: '0.001' },
      { key: 'total_cents', label: 'Total ($)', type: 'money', value: from ? (from.cents / 100).toFixed(2) : null }, { key: 'odometer_miles', label: 'Odometer (miles)', type: 'number', step: 1 },
      { key: 'station', label: 'Station', value: from?.name }, { key: 'full_tank', label: 'Filled the tank', type: 'check', value: true }],
    'Save fill-up', async row => {
      if (row.gallons == null && row.total_cents == null) throw new Error('add the gallons or the total.');
      await insert('fuel_logs', { ...row, asset_id: v.id, ...(from ? { transaction_id: from.id } : {}) });
      toast('Fill-up saved.'); shut(); add.focus(); draw(); log.reload();
    });
    clear(slot, f); add.setAttribute('aria-expanded', 'true');
    f.inputs[from ? 'gallons' : 'filled_on'].focus();
  };
  const draw = () => fuelOf(v.id).then(fuel => {
    const eco = fuelEconomy(fuel), priced = fuel.filter(x => x.total_cents && x.gallons), gal = priced.reduce((s, x) => s + Number(x.gallons), 0);
    const year = fuel.filter(x => x.filled_on >= daysAgo(365)), withMpg = fuel.filter(x => eco.byId.has(x.id)).reverse().slice(-20);
    clear(top, kpis([{ label: 'Fuel economy', value: eco.average ? `${eco.average.toFixed(1)} mpg` : '–', sub: eco.average ? 'between full tanks' : 'needs 2 full fill-ups with odometer' },
      { label: 'Average price', value: gal ? `${money(Math.round(priced.reduce((s, x) => s + x.total_cents, 0) / gal))}/gal` : '–' },
      { label: 'Gas, last 12 months', value: year.length ? money(year.reduce((s, x) => s + (x.total_cents || 0), 0)) : '–', sub: `${year.length} fill-up${year.length === 1 ? '' : 's'}` }]),
    withMpg.length > 1 ? card(null, line('Miles per gallon by fill-up', withMpg.map(x => ({ label: date(x.filled_on), value: eco.byId.get(x.id), tick: '' })), { fmt: x => x.toFixed(1) })) : null);
  }).catch(failed(top, 'fill-ups'));
  // Gas-station charges with no fill-up yet, on any car. Under $15 at a station is usually a snack.
  const drawBank = () => Promise.all([
    select('transactions', { select: 'id,transaction_date,merchant,description,amount_cents', removed_at: 'is.null', amount_cents: 'lte.-1500', transaction_date: `gte.${daysAgo(120)}`, order: 'transaction_date.desc', limit: 1000 }),
    select('fuel_logs', { select: 'transaction_id,filled_on,total_cents', filled_on: `gte.${daysAgo(125)}`, limit: 1000 })]).then(([{ data: tx }, { data: logs }]) => {
    const near = (t, l) => l.transaction_id === t.id || (l.total_cents != null && Math.abs(l.total_cents + t.amount_cents) <= 100 && Math.abs(Date.parse(l.filled_on) - Date.parse(t.transaction_date)) <= 2 * 86400000);
    const rows = tx.filter(t => GAS.test(`${t.merchant || ''} ${t.description || ''}`) && !logs.some(l => near(t, l)));
    clear(bank, rows.length ? card(`Gas charges not logged · ${rows.length}`, h('ul.trip-list', rows.slice(0, 5).map(t => {
      const name = t.merchant || t.description;
      return h('li.trip', h('div.trip-main', h('span.trip-route', name), h('span.trip-meta', `${short(t.transaction_date)} · ${money(-t.amount_cents)}`)),
        h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Log ${name}, ${short(t.transaction_date)}`, onClick: () => open({ id: t.id, on: t.transaction_date, cents: -t.amount_cents, name }) }, 'Log'));
    }))) : null);
  }).catch(() => clear(bank));   // a helper list: the page works without it
  const saved = log.reload;
  log.reload = () => { saved(); drawBank(); };
  clear(body, h('div.row-actions', add), slot, top, bank, h('h3', 'Fill-ups'), log);
  draw(); drawBank();
}

// ───────────── Tires ─────────────
const STATE_TEXT = { bad: 'Very low', low: 'Low', ok: 'Good', high: 'High', unknown: '', none: 'Not checked' };
function tireDiagram(r, targets = {}) {
  const target = k => (k[0] === 'f' ? targets.tire_psi_front : targets.tire_psi_rear);
  return h('ul.tire-car', { 'aria-label': 'Tire pressure by wheel' }, TIRES.map(([k, label]) => {
    const psi = r[`${k}_psi`], state = tireState(psi, target(k));
    return h('li.tire', { class: `tire ${k} ${state}` }, h('span.tire-name', label), h('span.tire-psi', psi == null ? '–' : `${Number(psi)} psi`), STATE_TEXT[state] ? h('span.tire-state', STATE_TEXT[state]) : null);
  }), h('li.tire-body', { 'aria-hidden': 'true' }));
}

function tiresPage(body, v) {
  const draw = () => Promise.all([readingsOf(v.id), targetsOf(v.id)]).then(([rows, targets]) => {
    if (rows.missing) return clear(body, h('p.empty-note', waiting('Tire pressure').textContent));
    const psi = (key, label, value) => ({ key, label, type: 'number', step: '0.5', max: 120, value });
    const slot = h('div');
    const toggle = (text, cls, make) => { const b = h('button.btn.sm', { type: 'button', class: `btn sm ${cls}`, 'aria-expanded': 'false', onClick: () => {
      const was = b.getAttribute('aria-expanded') === 'true';
      body.querySelectorAll('.row-actions > [aria-expanded]').forEach(x => x.setAttribute('aria-expanded', 'false'));
      clear(slot, was ? null : make()); b.setAttribute('aria-expanded', String(!was)); slot.querySelector('input')?.focus();
    } }, text); return b; };
    const log = toggle('Log pressure', 'primary', () => form('Log tire pressure', [...TIRES.map(([k, l]) => psi(`${k}_psi`, `${l} (psi)`)), { key: 'measured_on', label: 'Date', type: 'date', required: true, value: localToday() }],
      'Save reading', async row => {
        if (TIRES.every(([k]) => row[`${k}_psi`] == null)) throw new Error('enter at least one tire.');
        await insert('vehicle_tire_readings', { ...row, asset_id: v.id }); toast('Tire pressure saved.'); draw();
      }));
    const known = targets.tire_psi_front || targets.tire_psi_rear;
    const set = targets.missing ? null : toggle(known ? 'Change recommended pressure' : 'Set recommended pressure', 'ghost', () => form('Recommended pressure', [
      { ...psi('tire_psi_front', 'Front (psi)', targets.tire_psi_front), hint: 'On the sticker inside the driver’s door' }, psi('tire_psi_rear', 'Rear (psi)', targets.tire_psi_rear)],
    'Save', async row => { await updateWhere('asset_vehicles', { asset_id: `eq.${v.id}` }, row); toast('Recommended pressure saved.'); draw(); }));
    const cell = x => h('td.num', x == null ? '' : String(Number(x)));
    clear(body, h('div.row-actions', log, set), slot,
      rows.length ? [card(`Checked ${date(rows[0].measured_on)}`, tireDiagram(rows[0], targets),
        h('p.muted.small', known ? `Recommended: front ${targets.tire_psi_front ?? '–'}, rear ${targets.tire_psi_rear ?? '–'} psi, checked cold.` : 'Set the recommended pressure to see which tires are low.')),
      h('h3', 'Readings'), h('div.table-wrap', { tabindex: '0', role: 'region', 'aria-label': 'Tire pressure readings, scrolls sideways' }, h('table.data.dense', { 'aria-label': 'Tire pressure readings' },
        h('thead', h('tr', h('th', { scope: 'col' }, 'Date'), TIRES.map(([, l]) => h('th.num', { scope: 'col' }, l)))),
        h('tbody', rows.map(r => h('tr', h('td.nowrap', date(r.measured_on)), TIRES.map(([k]) => cell(r[`${k}_psi`])))))))]
        : h('p.empty-note', 'No readings yet. Check the tires cold and log them here.'));
  }).catch(failed(body, 'tire pressure'));
  clear(body, h('p.muted', 'Loading…'));
  draw();
}

// ───────────── Service ─────────────
const DUE_TEXT = { over: 'Overdue', soon: 'Due soon', ok: 'Good', none: 'No record' };
function serviceList(items) {
  return h('ul.trip-list', items.map(s => h('li.trip', h('div.trip-main', h('span.trip-route', s.label),
    h('span.trip-meta', s.last ? [`Last ${date(s.last.service_on)}`, `due ${date(s.dueOn)}`, s.dueMiles != null ? `or ${n0(s.dueMiles)} mi` : null].filter(Boolean).join(' · ') : 'Log the last time it was done')),
  h('span.due', { class: `due ${s.state}` }, DUE_TEXT[s.state]))));
}

function servicePage(body, v, { log }) {
  const slot = h('div'), next = card('Next service', h('p.muted', 'Loading…'));
  const shut = () => { clear(slot); add.setAttribute('aria-expanded', 'false'); };
  const add = h('button.btn.primary.sm', { type: 'button', 'aria-expanded': 'false', onClick: () => {
    if (slot.firstChild) return shut();
    const f = form('Log service', [{ key: 'service_on', label: 'Date', type: 'date', required: true, value: localToday() }, { key: 'kind', label: 'Kind', type: 'choice', values: SERVICE_KINDS, value: 'oil' },
      { key: 'odometer_miles', label: 'Odometer (miles)', type: 'number', step: 1 }, { key: 'cost_cents', label: 'Cost ($)', type: 'money' }, { key: 'shop', label: 'Shop' },
      { key: 'description', label: 'What was done' }, { key: 'next_due_on', label: 'Next due', type: 'date', hint: 'Leave empty to use the typical interval' }],
    'Save service', async row => { await insert('vehicle_services', { ...row, asset_id: v.id }); toast('Service saved.'); shut(); add.focus(); draw(); log.reload(); });
    clear(slot, f); add.setAttribute('aria-expanded', 'true'); f.inputs.service_on.focus();
  } }, icon('plus', 16), 'Log service');
  const draw = () => Promise.all([servicesOf(v.id), fuelOf(v.id)]).then(([services, fuel]) => clear(next, h('h3', 'Next service'),
    serviceList(serviceStatus(services, latestOdometer(v, fuel, services)?.miles, localToday())),
    h('p.muted.small', 'Typical intervals. Your owner’s manual may differ; a next-due date you enter wins.'))).catch(failed(next, 'the service log'));
  clear(body, h('div.row-actions', add), slot, next, h('h3', 'Services'), log);
  draw();
}
