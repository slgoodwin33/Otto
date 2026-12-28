// Record layouts (Samuel, Dec 25): the record panel's Details are drawn from a layout, so every record of a kind looks the same
// ("every vehicle has the same layout", "every oil change has the same layout"). One format for assets (by asset class, an asset
// type can add to its class's) and for tasks (by activity). One renderer reads it (js/ui/layout-view.js): a new layout is data.
//
// A layout = { title, sections: [{ title, readonly?, fields: [field] }] }
// A field  = { path, label, type?, unit?, digits?, values?, cols? }
//   path:  where the value lives: '<source>.<column>' or '<source>.<column>.<key>…' for JSON (e.g. 'vehicle.specs.engine.horsepower')
//          sources: asset = the assets row; vehicle / electronics / instrument / clothing = its class's side table (SIDE below);
//          task = the todos row (an activity's own fields live in todos.details)
//   type:  text (default) · note (several lines) · int · num · year (no thousands comma) · date · bool · choice (`values`) · usd (dollars, numeric)
//          · cents (integer cents, typed in dollars) · url · email · phone (a tap opens / mails / calls) · list (strings, one per line)
//          · records (rows of `cols`)
//   unit:  shown after the value ("hp", "in", "gal"); digits: decimals always shown (2.0 L)
//   readonly section: shown, never edited here (an oil change's "From the car")
// Every field shows even when it is empty, so gaps are visible. Stored JSON keys no field names show under "Other …".
//
// Where layouts live (Dec 26, Samuel's OK): asset_classes.layout, asset_types.layout (adds to / replaces its class's sections by
// title) and activities.layout, seeded from this file (tools/layouts-sql.mjs) and edited in Admin › Layouts. The copies here are
// the fallback when a row has none.

export const SIDE = { asset_vehicles: 'vehicle', asset_electronics: 'electronics', asset_instruments: 'instrument', asset_clothing: 'clothing' };
export const TABLES = { asset: 'assets', task: 'todos', ...Object.fromEntries(Object.entries(SIDE).map(([t, k]) => [k, t])) };
export const TYPES = ['text', 'note', 'int', 'num', 'year', 'date', 'datetime', 'bool', 'choice', 'lookup', 'usd', 'cents', 'url', 'email', 'phone', 'list', 'records', 'photo', 'location', 'record', 'calc'];

const F = (path, label, type = 'text', unit = null, extra = {}) => ({ path, label, type, unit, ...extra });
const S = (k) => `vehicle.specs.${k}`;

export const VEHICLE_LAYOUT = {
  title: 'Vehicle',
  sections: [
    { title: 'Identity', fields: [
      F('vehicle.year', 'Year', 'year'), F('vehicle.make', 'Make'), F('vehicle.model', 'Model'), F(S('identity.trim'), 'Trim'),
      F(S('identity.body'), 'Body'), F(S('identity.generation'), 'Generation'), F(S('identity.doors'), 'Doors', 'int'), F(S('identity.seats'), 'Seats', 'int'),
      F('asset.color', 'Color'), F(S('identity.assembled'), 'Assembled in')] },
    { title: 'Registration and odometer', fields: [
      F('vehicle.vin', 'VIN'), F('vehicle.plate', 'Plate'), F('vehicle.purchased_on', 'Purchased', 'date'),
      F('vehicle.mileage', 'Odometer', 'int', 'mi'), F('vehicle.odometer_on', 'Odometer read on', 'date')] },
    { title: 'Inspection', fields: [
      F(S('inspection.state'), 'State'), F(S('inspection.issued_on'), 'Issued', 'date'), F(S('inspection.expires_on'), 'Expires', 'date'),
      F(S('inspection.miles_at_inspection'), 'Odometer at inspection', 'int', 'mi')] },
    { title: 'Engine', fields: [
      F(S('engine.name'), 'Engine'), F(S('engine.fuel'), 'Fuel'), F(S('engine.displacement_l'), 'Displacement', 'num', 'L', { digits: 1 }),
      F(S('engine.cylinders'), 'Cylinders', 'int'), F(S('engine.horsepower'), 'Horsepower', 'int', 'hp'), F(S('engine.horsepower_rpm'), 'Peak power at', 'int', 'rpm'),
      F(S('engine.torque_lb_ft'), 'Torque', 'num', 'lb-ft'), F(S('engine.stop_start'), 'Stop-start', 'bool')] },
    { title: 'Drivetrain', fields: [
      F(S('drivetrain.drive'), 'Drive'), F(S('drivetrain.transmission'), 'Transmission'), F(S('drivetrain.terrain_modes'), 'Terrain modes')] },
    { title: 'Fuel', fields: [
      F(S('fuel.tank_gal'), 'Tank', 'num', 'gal'), F(S('fuel.epa_city_mpg'), 'EPA city', 'text', 'mpg'), F(S('fuel.epa_highway_mpg'), 'EPA highway', 'text', 'mpg')] },
    { title: 'Fluids', fields: [
      F(S('fluids.engine_oil'), 'Engine oil'), F(S('fluids.engine_oil_qt_with_filter'), 'Oil with filter', 'num', 'qt'),
      F(S('fluids.coolant'), 'Coolant'), F(S('fluids.coolant_qt'), 'Coolant capacity', 'num', 'qt'), F(S('fluids.brake_fluid'), 'Brake fluid')] },
    { title: 'Tires and wheels', fields: [
      F(S('tires_wheels.tire_size'), 'Tire size'), F('vehicle.tire_psi_front', 'Front pressure', 'num', 'psi'), F('vehicle.tire_psi_rear', 'Rear pressure', 'num', 'psi'),
      F(S('tires_wheels.wheel_size'), 'Wheels'), F(S('tires_wheels.bolt_pattern'), 'Bolt pattern'), F(S('tires_wheels.wheel_bolt_thread'), 'Wheel bolt thread'),
      F(S('tires_wheels.wheel_bolt_socket_mm'), 'Wheel bolt socket', 'int', 'mm'), F(S('tires_wheels.wheel_bolt_torque_lb_ft'), 'Wheel bolt torque', 'num', 'lb-ft'),
      F(S('tires_wheels.tpms'), 'Tire pressure sensors', 'bool'), F(S('tires_wheels.spare'), 'Spare')] },
    { title: 'Dimensions', fields: [
      F(S('dimensions.length_in'), 'Length', 'num', 'in'), F(S('dimensions.width_in'), 'Width', 'num', 'in'), F(S('dimensions.height_in'), 'Height', 'num', 'in'),
      F(S('dimensions.wheelbase_in'), 'Wheelbase', 'num', 'in'), F(S('dimensions.ground_clearance_in'), 'Ground clearance', 'num', 'in'),
      F(S('dimensions.turning_circle_ft'), 'Turning circle', 'num', 'ft')] },
    { title: 'Capacity', fields: [
      F(S('capacity.cargo_cu_ft'), 'Cargo', 'num', 'cu ft'), F(S('capacity.cargo_cu_ft_seats_up'), 'Cargo, seats up', 'num', 'cu ft'),
      F(S('capacity.cargo_cu_ft_seats_down'), 'Cargo, seats down', 'num', 'cu ft'), F(S('capacity.tow_lb'), 'Towing', 'int', 'lb'),
      F(S('capacity.tow_lb_with_factory_tow_group'), 'Towing with tow package', 'int', 'lb')] },
    { title: 'Service intervals', fields: [
      F(S('service_intervals.oil_and_filter'), 'Oil and filter'), F(S('service_intervals.tire_rotation'), 'Tire rotation'),
      F(S('service_intervals.engine_air_filter'), 'Engine air filter'), F(S('service_intervals.cabin_filter'), 'Cabin filter'),
      F(S('service_intervals.spark_plugs'), 'Spark plugs'), F(S('service_intervals.coolant'), 'Coolant')] },
    { title: 'Equipment', fields: [F(S('equipment'), 'Equipment', 'list')] },
    { title: 'Recalls to check', fields: [F(S('recalls_to_check'), 'Recalls', 'records', null,
      { cols: [['campaign', 'Campaign'], ['issue', 'Issue'], ['applies_if', 'Applies if']] })] },
    { title: 'Where these specs came from', fields: [F(S('source'), 'Source')] }
  ]
};

const PURCHASE = { title: 'Purchase and value', fields: [
  F('asset.acquired_date', 'Bought', 'date'), F('asset.purchase_price', 'Price paid', 'usd'), F('asset.estimated_value', 'Estimated value', 'usd'),
  F('asset.condition', 'Condition', 'choice', null, { values: ['excellent', 'good', 'fair', 'poor'] })] };
const WHERE = { title: 'Where it is', fields: [F('asset.location_note', 'Where it is kept')] };

export const GENERAL_LAYOUT = { title: 'General', sections: [
  { title: 'Identity', fields: [F('asset.brand', 'Brand'), F('asset.model', 'Model'), F('asset.color', 'Color')] }, PURCHASE, WHERE] };

export const ELECTRONICS_LAYOUT = { title: 'Electronics', sections: [
  { title: 'Identity', fields: [F('asset.brand', 'Brand'), F('asset.model', 'Model'), F('electronics.model_number', 'Model number'),
    F('asset.color', 'Color'), F('electronics.manufactured_year', 'Made in', 'year')] },
  { title: 'Serial and service', fields: [F('electronics.serial_number', 'Serial number'), F('electronics.express_service_code', 'Express service code'),
    F('electronics.warranty_expiration', 'Warranty ends', 'date')] },
  { title: 'Specs', fields: [F('electronics.storage_capacity', 'Storage'), F('electronics.specs.form_factor', 'Form factor')] },
  PURCHASE, WHERE] };

export const INSTRUMENT_LAYOUT = { title: 'Musical instrument', sections: [
  { title: 'Identity', fields: [F('asset.brand', 'Brand'), F('asset.model', 'Model'), F('asset.color', 'Finish'), F('instrument.body_wood_type', 'Body wood')] },
  { title: 'Serial', fields: [F('instrument.serial_number', 'Serial number')] },
  { title: 'Setup', fields: [F('asset.attributes.string_gauge', 'Strings'), F('asset.attributes.tuning', 'Tuning'), F('asset.attributes.last_setup_on', 'Last setup', 'date')] },
  PURCHASE, WHERE] };

const C = (k, l, t = 'text', u = null, x = {}) => F(`clothing.${k}`, l, t, u, x);
export const CLOTHING_LAYOUT = { title: 'Clothing', sections: [
  { title: 'Identity', fields: [F('asset.brand', 'Brand'), C('product_title', 'Product'), F('asset.color', 'Color'), C('secondary_color', 'Second color'),
    C('pattern', 'Pattern', 'choice', null, { values: ['solid', 'graphic', 'logo', 'striped', 'plaid', 'check', 'camo', 'floral', 'colorblock', 'heathered', 'print', 'other'] })] },
  { title: 'Fit', fields: [C('size', 'Size'), C('fit', 'Fit', 'choice', null, { values: ['slim', 'regular', 'relaxed', 'oversized'] }),
    C('sleeve_length', 'Sleeves', 'choice', null, { values: ['sleeveless', 'short', 'three_quarter', 'long'] }),
    C('neckline', 'Neckline', 'choice', null, { values: ['crew', 'v_neck', 'collared', 'button_down_collar', 'hooded', 'mock', 'henley', 'quarter_zip', 'full_zip', 'scoop', 'other'] }),
    C('material', 'Material')] },
  { title: 'Wear', fields: [C('seasons', 'Seasons', 'list'), C('warmth', 'Warmth (1–5)', 'int'),
    C('formality', 'Formality', 'choice', null, { values: ['athletic', 'casual', 'smart_casual', 'business', 'formal'] }), C('favorite', 'Favorite', 'bool')] },
  { title: 'Care', fields: [C('care', 'Care'), C('laundry_status', 'Laundry', 'choice', null, { values: ['clean', 'worn', 'washing', 'drying'] }),
    C('wears_before_wash', 'Wears before a wash', 'int'), C('wears_since_wash', 'Wears since a wash', 'int'), C('last_worn_on', 'Last worn', 'date')] },
  { title: 'Value', fields: [C('store', 'Store'), C('retail_price_cents', 'Retail price', 'cents'), F('asset.estimated_value', 'Estimated value', 'usd'),
    C('value_basis', 'Value based on'), C('product_url', 'Product page')] }] };

// The layout of each asset class (the starter set seeded into asset_classes.layout)
export const CLASS_LAYOUTS = { Vehicle: VEHICLE_LAYOUT, Electronics: ELECTRONICS_LAYOUT, 'Musical Instrument': INSTRUMENT_LAYOUT, Clothing: CLOTHING_LAYOUT,
  Accessory: GENERAL_LAYOUT, Jewelry: GENERAL_LAYOUT, Furniture: GENERAL_LAYOUT, 'Sporting Goods': GENERAL_LAYOUT };

// ── Activities: every task has one; its layout is the task's own fields (todos.details), plus what it needs from the car.
const D = (k, l, t = 'text', u = null, x = {}) => F(`task.details.${k}`, l, t, u, x);
const DONE = (more = []) => [D('date', 'Done on', 'date'), ...more];
const FROM_CAR = fields => ({ title: 'From the car', readonly: true, fields });
const COST = [D('cost_cents', 'Cost', 'cents'), D('shop', 'Shop')];
export const ACTIVITIES = [
  { name: 'General', description: 'Any task. Its due date and notes are all it needs.', layout: { title: 'General', sections: [] } },
  { name: 'Oil change', service_kind: 'oil', default_every_months: 12, description: 'Engine oil and filter. Finishing it adds it to the car’s service history.',
    layout: { title: 'Oil change', sections: [
      { title: 'Oil change', fields: DONE([D('odometer', 'Odometer', 'int', 'mi'), D('oil', 'Oil used'), D('quarts', 'Quarts', 'num', 'qt'), D('filter', 'Filter'), ...COST]) },
      FROM_CAR([F(S('fluids.engine_oil'), 'Oil spec'), F(S('fluids.engine_oil_qt_with_filter'), 'Capacity with filter', 'num', 'qt'),
        F(S('service_intervals.oil_and_filter'), 'Interval'), F('vehicle.mileage', 'Odometer last read', 'int', 'mi')])] } },
  { name: 'Tire rotation', service_kind: 'rotation', default_every_months: 6, description: 'Rotate the tires and set the pressures.',
    layout: { title: 'Tire rotation', sections: [
      { title: 'Tire rotation', fields: DONE([D('odometer', 'Odometer', 'int', 'mi'), D('psi_front', 'Front set to', 'num', 'psi'), D('psi_rear', 'Rear set to', 'num', 'psi'), ...COST]) },
      FROM_CAR([F(S('tires_wheels.tire_size'), 'Tire size'), F('vehicle.tire_psi_front', 'Front pressure', 'num', 'psi'), F('vehicle.tire_psi_rear', 'Rear pressure', 'num', 'psi'),
        F(S('tires_wheels.wheel_bolt_torque_lb_ft'), 'Wheel bolt torque', 'num', 'lb-ft'), F(S('service_intervals.tire_rotation'), 'Interval')])] } },
  { name: 'Tire pressure check', default_every_months: 1, description: 'Check all four tires.',
    layout: { title: 'Tire pressure check', sections: [
      { title: 'Pressures', fields: DONE([D('psi_fl', 'Front left', 'num', 'psi'), D('psi_fr', 'Front right', 'num', 'psi'), D('psi_rl', 'Rear left', 'num', 'psi'), D('psi_rr', 'Rear right', 'num', 'psi')]) },
      FROM_CAR([F('vehicle.tire_psi_front', 'Front should be', 'num', 'psi'), F('vehicle.tire_psi_rear', 'Rear should be', 'num', 'psi')])] } },
  { name: 'State inspection', service_kind: 'inspection', default_every_months: 12, description: 'The yearly state safety and emissions inspection.',
    layout: { title: 'State inspection', sections: [
      { title: 'Inspection', fields: DONE([D('state', 'State'), D('passed', 'Passed', 'bool'), D('expires_on', 'Sticker expires', 'date'), D('odometer', 'Odometer', 'int', 'mi'), ...COST]) },
      FROM_CAR([F(S('inspection.expires_on'), 'Current sticker expires', 'date'), F(S('inspection.state'), 'State')])] } },
  { name: 'Registration renewal', service_kind: 'registration', default_every_months: 24, description: 'Renew the registration.',
    layout: { title: 'Registration renewal', sections: [
      { title: 'Registration', fields: DONE([D('state', 'State'), D('expires_on', 'New expiry', 'date'), D('cost_cents', 'Cost', 'cents')]) },
      FROM_CAR([F('vehicle.plate', 'Plate'), F('vehicle.vin', 'VIN')])] } },
  { name: 'Repair', service_kind: 'repair', description: 'Fix something. On a car, finishing it adds it to the service history.',
    layout: { title: 'Repair', sections: [
      { title: 'Repair', fields: DONE([D('what', 'What was done'), D('odometer', 'Odometer', 'int', 'mi'), D('parts', 'Parts', 'list'), ...COST, D('warranty', 'Warranty')]) }] } },
  { name: 'Errand', description: 'Go somewhere and get something done.',
    layout: { title: 'Errand', sections: [{ title: 'Errand', fields: [D('place', 'Where'), D('list', 'To get', 'list'), D('cost_cents', 'Spent', 'cents')] }] } },
  { name: 'Appointment', description: 'A time and a place to be.',
    layout: { title: 'Appointment', sections: [{ title: 'Appointment', fields: [D('place', 'Where'), D('with', 'With'), D('starts', 'Starts'), D('outcome', 'What came of it')] }] } },
  { name: 'School assignment', description: 'Coursework with a due date.',
    layout: { title: 'School assignment', sections: [{ title: 'Assignment', fields: [D('course', 'Course'), D('submitted_on', 'Submitted', 'date'), D('grade', 'Grade')] }] } },
  { name: 'Bill payment', description: 'Pay a bill.',
    layout: { title: 'Bill payment', sections: [{ title: 'Payment', fields: [D('amount_cents', 'Amount', 'cents'), D('paid_on', 'Paid on', 'date'), D('account', 'Paid from')] }] } }
];
// defaults left out (type text, no unit): how layouts are stored
export const slimLayout = l => JSON.parse(JSON.stringify(l, (k, v) => (k === 'unit' && v == null) || (k === 'type' && v === 'text') ? undefined : v));
export const activityLayout = (name, stored) => stored || ACTIVITIES.find(a => a.name === name)?.layout || null;

// ───── Fields (Dec 26, table `fields`): each field is defined once, keyed by where its value is stored (its path).
// A stored layout names fields by path, plus a label only where it captions one differently in context. resolveLayout()
// fills in label, type, unit, digits and choices: from `fields` (setFieldDefs), else from these code layouts, else the path.
const FIELD_PROPS = ['type', 'unit', 'digits', 'values', 'cols', 'target', 'formula', 'library'];
const CODE_FIELDS = new Map();
for (const l of [...new Set(Object.values(CLASS_LAYOUTS)), ...ACTIVITIES.map(a => a.layout)])
  for (const s of l.sections) for (const f of s.fields) if (!CODE_FIELDS.has(f.path)) CODE_FIELDS.set(f.path, f);
let FIELD_DEFS = new Map();
// rows of `fields` (key, label, type, unit, digits, options) → the registry
export function setFieldDefs(rows) {
  FIELD_DEFS = new Map((rows || []).map(r => [r.key, { path: r.key, label: r.label, type: r.type || 'text', unit: r.unit ?? undefined,
    digits: r.digits ?? undefined, values: r.options?.values, cols: r.options?.cols, target: r.options?.target, formula: r.options?.formula, library: r.library_id ?? undefined, hidden: !!r.hidden }]));
}
export const storedFieldDef = path => FIELD_DEFS.get(path) || null;   // in the `fields` table
export const fieldDef = path => FIELD_DEFS.get(path) || CODE_FIELDS.get(path) || null;
const lastWord = path => String(path).split('.').pop().replace(/_(cents|on|at)$/, '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
export function resolveField(f) {
  const def = FIELD_DEFS.get(f.path), code = CODE_FIELDS.get(f.path);
  const base = def || { ...code, ...Object.fromEntries(FIELD_PROPS.filter(k => f[k] !== undefined).map(k => [k, f[k]])) };   // the table wins over a layout's copy
  const out = { ...base, path: f.path, label: f.label || def?.label || code?.label || lastWord(f.path) };
  for (const k of FIELD_PROPS) if (out[k] === undefined || out[k] === null) delete out[k];
  return out;
}
export function resolveLayout(l) {
  if (!l?.sections) return l;
  return { ...l, sections: l.sections.map(s => ({ ...s, fields: (s.fields || []).map(resolveField).filter(f => !f.hidden) })) };
}
// A layout as it is stored once fields exist: a known field keeps its path (and its label where it differs); an unknown one keeps
// its whole definition (Admin › Layouts adds it to `fields` on save).
export function pointAtFields(l, known = p => FIELD_DEFS.get(p)) {
  return { ...l, sections: l.sections.map(s => ({ ...s, fields: s.fields.map(f => {
    const def = known(f.path);
    if (!def) return f;
    return f.label && f.label !== def.label ? { path: f.path, label: f.label } : { path: f.path };
  }) })) };
}

// A type's layout adds to its class's: a section with the same title replaces the class's, others are added at the end.
export function mergeLayouts(base, own) {
  if (!own?.sections?.length) return base || own || null;
  if (!base) return own;
  const mine = new Map(own.sections.map(s => [s.title, s]));
  return { ...base, title: own.title || base.title, sections: [...base.sections.map(s => mine.get(s.title) || s), ...own.sections.filter(s => !base.sections.some(b => b.title === s.title))] };
}
export const layoutForAsset = (row, stored = {}) => mergeLayouts(stored.classLayout || CLASS_LAYOUTS[row?.asset_class] || null, stored.typeLayout);

// What is wrong with a layout typed in Admin › Layouts (null = fine)
export function layoutProblem(l, sources = Object.keys(TABLES)) {
  if (!l || typeof l !== 'object' || Array.isArray(l)) return 'A layout is an object: { "title": …, "sections": [ … ] }';
  if (!Array.isArray(l.sections)) return 'It needs "sections": a list';
  for (const s of l.sections) {
    if (!s?.title) return 'Every section needs a "title"';
    if (!Array.isArray(s.fields)) return `Section "${s.title}" needs "fields": a list`;
    for (const f of s.fields) {
      if (!f?.path) return `In "${s.title}", every field needs a "path"`;
      if (!f.label && !fieldDef(f.path)) return `"${f.path}" isn't a field yet: give it a "label" (and a "type") to add it`;
      const src = String(f.path).split('.')[0];
      if (!sources.includes(src) || String(f.path).split('.').length < 2) return `"${f.path}": a path starts with ${sources.join(', ')}, then a column`;
      if (f.type && !TYPES.includes(f.type)) return `"${f.label}": type must be one of ${TYPES.join(', ')}`;
      if (f.type === 'choice' && !Array.isArray(f.values)) return `"${f.label}": a choice needs "values"`;
      if (f.type === 'lookup' && f.library == null) return `"${f.label}": a lookup needs a "library"`;
    }
  }
  return null;
}
