import { groupOfClass, labelOf } from './libraries.js';
import { remoteSource } from './remote.js';
// Every record type on Personal Database that can be a layer, a work layer or an attribute table.
// A source says where its rows are (table + select), how to title them, where they sit on the map
// (lat/lng columns, possibly inside an embed; or none: then it is table-only), and which fields
// can be used in conditions (Layers › filter, Work › work layers, Automations).
//
// Field types: text · choice (values) · num · money (cents) · date · datetime · bool
// A field key with a dot reads an embedded row (asset.item); filtering on it makes the embed !inner.

const F = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
// "12,000 ft · 430 kt · climbing" (a plane's one-line summary)
export function flightLine(r) {
  if (r.on_ground) return 'On the ground';
  const climb = r.climb_fpm > 300 ? 'climbing' : r.climb_fpm < -300 ? 'descending' : null;
  return [r.altitude_ft != null ? `${Number(r.altitude_ft).toLocaleString()} ft` : null, r.speed_kt != null ? `${r.speed_kt} kt` : null, climb].filter(Boolean).join(' · ');
}

export const SOURCES = {
  assets: {
    label: 'Assets', group: 'Assets', entity: 'asset', table: 'v_asset_inventory', title: 'item',
    select: 'id,code,item,portfolio,asset_class,asset_group,asset_type,asset_type_id,status,brand,model,color,condition,place,estimated_value,purchase_price,acquired_date,lat,lng',
    order: 'asset_class.asc,item.asc', lat: 'lat', lng: 'lng', classField: 'asset_class', sub: r => [r.asset_type, r.place].filter(Boolean).join(' · '),
    fields: [F('item', 'Name'), F('asset_class', 'Feature class', 'choice'), F('asset_group', 'Asset group', 'choice'), F('asset_type', 'Asset type', 'choice'),
      F('status', 'Status', 'choice', { values: ['owned', 'sold', 'lost', 'disposed'] }), F('brand', 'Brand'), F('model', 'Model'), F('color', 'Color'),
      F('condition', 'Condition'), F('place', 'Place'), F('estimated_value', 'Estimated value', 'num'), F('acquired_date', 'Acquired', 'date')]
  },
  tasks: {
    label: 'Tasks', group: 'Plan', entity: 'task', table: 'todos', title: 'title',
    select: 'id,code,title,status,priority,due_date,category,scheduled_start,project:projects!todos_project_id_fkey(title),asset:assets(item,location_lat,location_lng),activity:activities(name)',
    order: 'due_date.asc.nullslast,id.desc', lat: 'asset.location_lat', lng: 'asset.location_lng', sub: r => [r.status, r.due_date].filter(Boolean).join(' · '),
    fields: [F('title', 'Title'), F('status', 'Status', 'choice', { values: ['open', 'done', 'cancelled'] }),
      F('priority', 'Priority', 'choice', { values: ['high', 'medium', 'low'] }), F('due_date', 'Due', 'date'), F('category', 'Category', 'choice'),
      F('activity.name', 'Activity', 'choice', { from: { table: 'activities', col: 'name' } }),
      F('asset.item', 'Asset', 'choice', { from: { table: 'assets', col: 'item' } }),
      F('project.title', 'Project', 'choice', { from: { table: 'projects', col: 'title' } })]
  },
  transactions: {
    label: 'Purchases', group: 'Money', entity: 'transaction', table: 'transactions', title: 'merchant', fallbackTitle: 'description',
    select: 'id,code,transaction_date,merchant,description,amount_cents,pending,location_city,location_lat,location_lon,category:transaction_categories(name),account:accounts(name)',
    order: 'transaction_date.desc,id.desc', fixed: { removed_at: 'is.null' }, lat: 'location_lat', lng: 'location_lon',
    sub: r => [r.transaction_date, r.category?.name].filter(Boolean).join(' · '),
    fields: [F('merchant', 'Merchant'), F('description', 'Description'), F('amount_cents', 'Amount', 'money'), F('transaction_date', 'Date', 'date'),
      F('pending', 'Pending', 'bool'), F('location_city', 'City'),
      F('category.name', 'Category', 'choice', { from: { table: 'transaction_categories', col: 'name' } }),
      F('account.name', 'Account', 'choice', { from: { table: 'accounts', col: 'name' } })]
  },
  visits: {
    label: 'Visits', group: 'Places', entity: 'visit', table: 'v_visits', title: 'place',
    select: 'id,code,place,arrived_at,left_at,minutes,status,source,lat,lon', order: 'arrived_at.desc', lat: 'lat', lng: 'lon',
    sub: r => r.arrived_at?.slice(0, 10) || '',
    fields: [F('place', 'Place'), F('arrived_at', 'Arrived', 'datetime'), F('minutes', 'Minutes', 'num'), F('status', 'Status', 'choice')]
  },
  // Parcels I visit (TD-00193): only parcels a visit falls in, counts computed in the database. Hidden until its
  // layer_sources row exists (migration 20261227000000_visited_parcels); js/parcels.js finds new visits' parcels.
  parcels: {
    label: 'Parcels I visit', group: 'Places', entity: 'parcel', table: 'v_parcels_visited', title: 'address', fallbackTitle: 'source_id', hidden: true, parcels: true,
    select: 'id,source,source_id,address,town,state,use_code,lot_acres,visit_count,confirmed_count,first_visit,last_visit,place_name,geojson',
    order: 'visit_count.desc', geojson: 'geojson', spatial: true,
    sub: r => [r.town, `${r.visit_count} visit${r.visit_count === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
    fields: [F('address', 'Address'), F('town', 'Town', 'choice'), F('visit_count', 'Visits', 'num'), F('confirmed_count', 'Confirmed visits', 'num'),
      F('first_visit', 'First visit', 'datetime'), F('last_visit', 'Last visit', 'datetime'), F('use_code', 'Use code', 'choice'), F('lot_acres', 'Lot (acres)', 'num')]
  },
  places: {
    label: 'Places', group: 'Places', entity: 'place', table: 'locations', title: 'name',
    select: 'id,code,name,address,lat,lng,radius_m,place_type', order: 'name.asc', lat: 'lat', lng: 'lng', sub: r => [labelOf('place_types', r.place_type), r.address].filter(Boolean).join(' · '),
    fields: [F('name', 'Name'), F('address', 'Address'), F('place_type', 'Type')]
  },
  // Landmarks (B6, Dec 28: "For dad's house, this should be a layer of my landmarks"): My places with a type other than Home or
  // Work (Family, Friends, Landmark, Historic site, Trailhead, Favourite…), named and coloured by type. No second copy of a place.
  landmarks: {
    label: 'Landmarks', group: 'Landmarks', entity: 'place', table: 'locations', title: 'name',
    select: 'id,code,name,address,lat,lng,radius_m,place_type', order: 'name.asc', lat: 'lat', lng: 'lng', fixed: { place_type: 'not.in.(home,work)' },
    sub: r => [labelOf('place_types', r.place_type), r.address].filter(Boolean).join(' · '),
    fields: [F('name', 'Name'), F('place_type', 'Type'), F('address', 'Address')]
  },
  people: {
    label: 'People', group: 'People', entity: 'person', table: 'people', title: 'name',
    select: 'id,code,name,relationship,category,phone,phone_office,email,birthday,last_seen_on,location:locations(name,lat,lng)', order: 'name.asc',
    lat: 'location.lat', lng: 'location.lng', sub: r => r.relationship || '',
    fields: [F('name', 'Name'), F('relationship', 'Relationship'), F('category', 'Circle', 'choice'), F('birthday', 'Birthday', 'date'),
      F('last_seen_on', 'Last seen', 'date')]
  },
  apartments: {
    label: 'Apartment listings', group: 'Places', entity: 'listing', table: 'apartment_listings', title: 'title', fallbackTitle: 'address',
    select: 'id,title,address,rent_cents,beds,baths,sqft,available_on,status,room_type,source,lat,lon', order: 'rent_cents.asc.nullslast',
    lat: 'lat', lng: 'lon', sub: r => [r.address, r.beds != null ? `${r.beds} bd` : null].filter(Boolean).join(' · '),
    fields: [F('title', 'Title'), F('address', 'Address'), F('rent_cents', 'Rent', 'money'), F('beds', 'Beds', 'num'), F('baths', 'Baths', 'num'),
      F('status', 'Status', 'choice'), F('room_type', 'Room type', 'choice'), F('available_on', 'Available', 'date')]
  },
  trips: {
    label: 'Trips', group: 'Places', entity: 'trip', table: 'trips', title: 'name',
    select: 'id,name,destination,start_on,end_on,status,budget_cents,lat,lon', order: 'start_on.desc.nullslast', lat: 'lat', lng: 'lon',
    sub: r => r.destination || '',
    fields: [F('name', 'Name'), F('destination', 'Destination'), F('start_on', 'From', 'date'), F('status', 'Status', 'choice')]
  },
  flights: {
    label: 'Drone flights', group: 'Work', entity: 'flight', table: 'drone_flights', title: 'location_name',
    select: 'id,flown_on,location_name,purpose,aircraft,duration_min,lat,lon', order: 'flown_on.desc', lat: 'lat', lng: 'lon',
    sub: r => r.flown_on || '',
    fields: [F('location_name', 'Location'), F('purpose', 'Purpose'), F('flown_on', 'Flown', 'date'), F('aircraft', 'Aircraft', 'choice')]
  },
  zones: {
    label: 'Zones', group: 'Places', entity: 'zone', table: 'zones', title: 'name', select: 'id,code,name,notes,geojson', order: 'name.asc',
    geojson: 'geojson', fields: [F('name', 'Name')]
  },
  // ── table-only (no location) ──
  bills: {
    label: 'Bills', group: 'Money', entity: 'bill', table: 'v_bill_status', title: 'name',
    select: 'id,code,name,amount_cents,frequency,due_day,autopay,status,next_due_on,paid_on', order: 'next_due_on.asc.nullslast',
    fields: [F('name', 'Name'), F('amount_cents', 'Amount', 'money'), F('frequency', 'Every', 'choice'), F('status', 'Status', 'choice'),
      F('next_due_on', 'Next due', 'date'), F('autopay', 'Autopay', 'bool')]
  },
  subscriptions: {
    label: 'Subscriptions', group: 'Money', entity: 'subscription', table: 'subscriptions', title: 'name',
    select: 'id,name,amount_cents,cadence,next_charge_on,last_charge_on,status', order: 'next_charge_on.asc.nullslast',
    fields: [F('name', 'Name'), F('amount_cents', 'Amount', 'money'), F('cadence', 'Every', 'choice'), F('status', 'Status', 'choice'),
      F('next_charge_on', 'Next charge', 'date')]
  },
  projects: {
    label: 'Projects', group: 'Plan', entity: 'project', table: 'projects', title: 'title',
    select: 'id,code,title,status,kind,target_date,domain_tag', order: 'status.asc,target_date.asc.nullslast',
    fields: [F('title', 'Title'), F('status', 'Status', 'choice'), F('kind', 'Kind', 'choice'), F('target_date', 'Target', 'date')]
  },
  documents: {
    label: 'Documents', group: 'Docs', entity: 'document', table: 'documents', title: 'name',
    select: 'id,name,kind,issuer,issued_on,expires_on,tags,asset_id', order: 'name.asc',
    fields: [F('name', 'Name'), F('kind', 'Kind', 'choice'), F('issuer', 'Issuer'), F('expires_on', 'Expires', 'date')]
  },
  vehicle_services: {
    label: 'Vehicle services', group: 'Assets', entity: 'vehicle_service', table: 'vehicle_services', title: 'kind',
    select: 'id,service_on,kind,description,odometer_miles,cost_cents,shop,next_due_on,asset:assets(item)', order: 'service_on.desc',
    fields: [F('kind', 'Kind', 'choice'), F('service_on', 'Date', 'date'), F('odometer_miles', 'Odometer', 'num'), F('cost_cents', 'Cost', 'money'),
      F('shop', 'Shop'), F('asset.item', 'Asset', 'choice', { from: { table: 'assets', col: 'item' } })]
  },
  // Live flights (Samuel, Dec 22): every plane in the sky, from OpenSky via the flights-live Edge Function (js/flights.js keeps it fresh).
  // live: the map asks only for planes inside the view; heading turns each plane's icon.
  aircraft: {
    label: 'Live flights', group: 'Live', entity: 'aircraft', table: 'aircraft_states', title: 'callsign', fallbackTitle: 'icao24',
    select: 'id,icao24,callsign,origin_country,altitude_ft,speed_kt,climb_fpm,track_deg,on_ground,squawk,contact_at,lat,lon',
    order: 'altitude_ft.desc.nullslast', lat: 'lat', lng: 'lon', live: true, heading: 'track_deg', limit: 12000,
    sub: r => flightLine(r),
    fields: [F('callsign', 'Callsign'), F('origin_country', 'Country', 'choice'), F('altitude_ft', 'Altitude (ft)', 'num'), F('speed_kt', 'Speed (kt)', 'num'),
      F('climb_fpm', 'Climb (ft/min)', 'num'), F('on_ground', 'On the ground', 'bool'), F('squawk', 'Squawk')]
  },
  workouts: {
    label: 'Workouts', group: 'Body', entity: 'workout', table: 'workouts', title: 'activity_type',
    select: 'id,code,activity_type,start_time,duration_seconds,active_energy_kcal,distance_qty,distance_unit,avg_heart_rate', order: 'start_time.desc',
    fields: [F('activity_type', 'Workout', 'choice'), F('start_time', 'When', 'datetime'), F('duration_seconds', 'Seconds', 'num')]
  }
};
for (const [key, s] of Object.entries(SOURCES)) { s.key = key; s.spatial = !!(s.lat || s.geojson); }

export const OPS = {
  eq: 'is', neq: 'is not', contains: 'contains', gt: 'more than', lt: 'less than', before: 'before', after: 'after',
  empty: 'is empty', filled: 'is filled in'
};
export function opsFor(field) {
  if (['num', 'money'].includes(field?.type)) return ['eq', 'neq', 'gt', 'lt', 'empty', 'filled'];
  if (['date', 'datetime'].includes(field?.type)) return ['eq', 'before', 'after', 'empty', 'filled'];
  if (field?.type === 'bool') return ['eq'];
  if (field?.type === 'choice') return ['eq', 'neq', 'contains', 'empty', 'filled'];
  return ['contains', 'eq', 'neq', 'empty', 'filled'];
}

const clean = v => String(v ?? '').replace(/[(),*]/g, ' ').trim();

// Rolling dates in conditions: "today", "today-30", "today+7" (so a saved layer like "last 30 days" stays current).
const REL = /^\s*today\s*(?:([+-])\s*(\d+))?\s*$/i;
export const isRelDate = v => REL.test(String(v ?? ''));
export function resolveDate(v) {
  const m = REL.exec(String(v ?? ''));
  if (!m) return v;
  const d = new Date(); d.setHours(12, 0, 0, 0);
  if (m[1]) d.setDate(d.getDate() + (m[1] === '-' ? -1 : 1) * Number(m[2]));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function relDateWords(v) {   // "today-30" → "30 days ago"
  const m = REL.exec(String(v ?? ''));
  if (!m) return String(v);
  if (!m[1] || m[2] === '0') return 'today';
  const n = Number(m[2]), d = n === 1 ? 'day' : 'days';
  return m[1] === '-' ? `${n} ${d} ago` : `${n} ${d} from now`;
}
// Days since a date (negative: in the future). Used by "colour by" on dates.
export function ageDays(v) {
  if (v == null || v === '') return null;
  const t = Date.parse(String(v).length === 10 ? `${v}T12:00:00` : v);
  return Number.isFinite(t) ? Math.round((Date.now() - t) / 86400000) : null;
}
// One condition → [param, value] for PostgREST.
function condParam(source, c) {
  const f = source.fields.find(x => x.key === c.field) || { type: 'text' };
  let v = c.value;
  if (f.type === 'money' && v !== '' && v != null) v = Math.round(Number(v) * 100);   // typed in dollars, stored in cents
  if (['date', 'datetime'].includes(f.type)) v = resolveDate(v);
  const val = clean(v);
  switch (c.op) {
    case 'eq': return [f.col || c.field, f.type === 'bool' ? `is.${val === 'true' || val === 'yes'}` : ['text', 'choice'].includes(f.type) ? `ilike.${val}` : `eq.${val}`];
    case 'neq': return [f.col || c.field, ['text', 'choice'].includes(f.type) ? `not.ilike.${val}` : `neq.${val}`];
    case 'contains': return [f.col || c.field, `ilike.*${val}*`];
    case 'gt': case 'after': return [f.col || c.field, `gt.${val}`];
    case 'lt': case 'before': return [f.col || c.field, `lt.${val}`];
    case 'empty': return [f.col || c.field, 'is.null'];
    case 'filled': return [f.col || c.field, 'not.is.null'];
    default: return null;
  }
}

// ───── Layer sources from the database (table layer_sources, Dec 26; Admin › Layers) ─────
// A source in this file keeps its query and code (sub…); the database says its name, folder, zoom range, order and whether it
// is offered. An imported GIS file (kind gis) is a source only the database knows: its features are rows of gis_features.
// Samuel, Dec 28: "I want layers to load well at any zoom by default … a ton of features and layers at once and zoom quickly".
// Measured at iPhone size with 34,442 lots + 20 layers (tests/perf_layers.mjs): read whole once and kept on the phone, the
// map tiles a layer itself and draws it at every zoom (about a second for a zoom 10 ↔ 18 jump; from the phone's cache the
// lots are back in ~0.2 s). So every imported layer is read whole; reading by view (B5) is only for a layer that asks for
// it (definition.by_view) or one too big for a phone (over 250,000 features).
export const BY_VIEW_OVER = 250000, BY_VIEW_ZOOM = 13;
export const BIG_LAYER = 5000;   // over this, the map's own tiling is made lighter (map.js addMapLayer)
export const gisKey = s => String(s).replace(/[^\w]/g, '_').slice(0, 40) || 'field';
export function gisSource(r) {
  const d = r.definition || {};
  const props = (d.properties || []).map(p => ({ ...p, alias: `p_${gisKey(p.key)}` }));
  return { key: r.key, label: r.label, group: r.folder || 'Imported', entity: 'gis_feature', table: 'gis_features', gis: true,
    select: ['id', 'global_id', 'geojson', ...props.map(p => `${p.alias}:properties->>${p.key}`)].join(','), order: 'id.asc', limit: 250000,   // every feature (read in pages; a town of parcels is ~10,000)
    fixed: { layer_key: `eq.${r.key}` }, geojson: 'geojson', title: props.find(p => p.key === d.title)?.alias || 'id', spatial: true,
    geometry: d.geometry || 'point',
    features: Number(d.features) || 0,
    // a big layer (the combined parcels) is read for the view only (gis_features_in_view, B5); a smaller one whole, kept on the phone
    byView: d.by_view ?? (Number(d.features) > BY_VIEW_OVER),
    fields: [...props.map(p => ({ key: p.alias, label: p.label || p.key, type: p.type || 'text', col: `properties->>${p.key}`, prop: p.key })),
      { key: 'global_id', label: 'GlobalID', type: 'text', col: 'global_id' }] };
}
export function applyLayerSources(rows) {
  for (const r of rows || []) {
    const base = r.kind === 'gis' ? gisSource(r) : ['xyz', 'wms', 'arcgis'].includes(r.kind) ? remoteSource(r) : SOURCES[r.key];
    if (!base) continue;
    SOURCES[r.key] = Object.assign(base, { key: r.key, label: r.label || base.label, group: groupOfClass(r.feature_class) || r.folder || base.group, hidden: !!r.hidden, featureClass: r.feature_class || null, layerType: r.definition?.layer_type || base.layerType || null,
      minZoom: r.min_zoom ?? base.minZoom ?? undefined, maxZoom: r.max_zoom ?? undefined, rank: r.sort ?? 0 });
  }
}

// PostgREST query for a source with conditions (all must hold). Spatial sources fetch only rows with a location.
export function buildQuery(source, where = [], { limit = 2000, spatialOnly = true, extra = {} } = {}) {
  let sel = source.select;
  const q = { order: source.order, limit: source.limit || limit, ...(source.fixed || {}) };
  for (const c of where || []) {
    if (!c?.field || !c.op) continue;
    const p = condParam(source, c);
    if (!p) continue;
    const [k, v] = p;
    const embed = k.includes('.') ? k.split('.')[0] : null;
    if (embed) sel = sel.replace(new RegExp(`\\b${embed}:([a-z_]+)\\(`), `${embed}:$1!inner(`);
    // the same field twice (between two dates): PostgREST takes and=(…)
    if (q[k] != null) q.and = `(${[q.and?.slice(1, -1), `${k}.${v}`].filter(Boolean).join(',')})`;
    else q[k] = v;
  }
  if (spatialOnly && source.lat && !source.lat.includes('.')) { q[source.lat] = 'not.is.null'; }
  if (spatialOnly && source.lat?.includes('.')) {
    const embed = source.lat.split('.')[0];
    sel = sel.replace(new RegExp(`\\b${embed}:([a-z_]+)\\(`), `${embed}:$1!inner(`);
    q[source.lat] = 'not.is.null';
  }
  if (extra.and && q.and) extra = { ...extra, and: `(${q.and.slice(1, -1)},${extra.and.slice(1, -1)})` };
  return { ...q, ...extra, select: sel };
}

// The same conditions, checked in the browser (a layer read by view gets its rows from a function, not a filtered query)
export function matchRow(source, where, r) {
  return (where || []).every(c => {
    if (!c?.field || !c.op) return true;
    const f = source.fields.find(x => x.key === c.field) || { type: 'text' };
    let v = r[c.field], want = c.value;
    if (f.type === 'money' && want !== '' && want != null) want = Math.round(Number(want) * 100);
    if (['date', 'datetime'].includes(f.type)) want = resolveDate(want);
    const num = x => x !== '' && x != null && Number.isFinite(Number(x));
    const cmp = num(v) && num(want) ? Number(v) - Number(want) : String(v ?? '').localeCompare(String(want ?? ''));
    const low = x => String(x ?? '').toLowerCase();
    switch (c.op) {
      case 'eq': return num(v) && num(want) ? Number(v) === Number(want) : low(v) === low(want);
      case 'neq': return num(v) && num(want) ? Number(v) !== Number(want) : low(v) !== low(want);
      case 'contains': return low(v).includes(low(want));
      case 'gt': case 'after': return v != null && v !== '' && cmp > 0;
      case 'lt': case 'before': return v != null && v !== '' && cmp < 0;
      case 'empty': return v == null || v === '';
      case 'filled': return v != null && v !== '';
      default: return true;
    }
  });
}

const dig = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
export const titleOf = (source, r) => String(r[source.title] ?? (source.fallbackTitle ? r[source.fallbackTitle] : null) ?? r.code ?? `#${r.id}`).replace(/_/g, ' ');

// Rows → GeoJSON features (points from lat/lng, or the stored GeoJSON for zones).
export function toFeatures(source, rows) {
  const out = [];
  for (const r of rows || []) {
    let geometry = null;
    if (source.geojson) {
      const g = r[source.geojson];
      geometry = g?.type === 'Feature' ? g.geometry : g?.type === 'FeatureCollection' ? g.features?.[0]?.geometry : g;
    } else if (source.lat) {
      const lat = Number(dig(r, source.lat)), lng = Number(dig(r, source.lng));
      if (Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng)) geometry = { type: 'Point', coordinates: [lng, lat] };
    }
    if (!geometry) continue;
    const props = { id: r.id, code: r.code || null, title: titleOf(source, r), subtitle: source.sub ? source.sub(r) : '' };
    for (const [k, v] of Object.entries(r)) if (v == null || typeof v !== 'object') props[k] ??= v;
    for (const f of source.fields) {   // embedded fields (category.name) and date ages, for "colour by"
      if (f.key.includes('.')) props[f.key] = dig(r, f.key) ?? null;
      if (['date', 'datetime'].includes(f.type)) props[`${f.key}~age`] = ageDays(dig(r, f.key));
    }
    out.push({ type: 'Feature', id: r.id, geometry, properties: props });
  }
  return { type: 'FeatureCollection', features: out };
}

export const valueOf = dig;
