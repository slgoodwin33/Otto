// The app's structure in one place. A module with several tables opens on an Overview dashboard
// (trends as charts there, no separate Trends tab), then one page per table (TD-00183). Table pages declare what to load; the UI is generated from this.
// Tabs were tidied on Dec 20 (Samuel's tabs review): a tab can hold several tables (kind 'tables', a switch between its
// sections) and a table can offer saved filters (saved: Closet on Assets). Every table loads all of its fields; `columns`
// are the ones shown until he picks others from the Columns menu.
//
// Column types: text · date · datetime · money · num · bool · badge · ref (dotted path into an embed)

const T = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

// Every record type the app can open in the record panel (Personal Database tables).
export const ENTITIES = {
  asset:       { table: 'v_asset_inventory', title: 'item', module: 'assets', page: 'all', source: 'assets', label: 'Asset' },
  task:        { table: 'todos',          title: 'title', module: 'plan',    page: 'tasks', source: 'tasks',
                 select: '*,project:projects(title),asset:assets(item,location_lat,location_lng),activity:activities(name)' },
  project:     { table: 'projects',       title: 'title', module: 'plan',    page: 'projects', source: 'projects' },
  event:       { table: 'calendar_events', title: 'title', module: 'plan',   page: 'calendar' },
  transaction: { table: 'transactions',   title: 'merchant', fallbackTitle: 'description', module: 'money', page: 'transactions', source: 'transactions',
                 select: 'id,code,transaction_date,authorized_date,merchant,description,amount_cents,pending,notes,source,payment_channel,exclude_from_budget,location_address,location_city,location_region,location_lat,location_lon,created_at,category:transaction_categories(name),account:accounts(name)' },
  account:     { table: 'accounts',       title: 'name',  module: 'money',   page: 'accounts',
                 select: 'id,code,name,account_type,subtype,institution,mask,current_balance_cents,available_balance_cents,credit_limit_cents,status,balance_updated_at,statement_date,payment_due_date,notes' },
  bill:        { table: 'v_bill_status',  title: 'name',  module: 'money',   page: 'overview', source: 'bills', label: 'Bill' },
  subscription: { table: 'subscriptions', title: 'name',  module: 'money',   page: 'overview', source: 'subscriptions' },
  workout:     { table: 'workouts',       title: 'activity_type', module: 'body', page: 'workouts', source: 'workouts' },
  sleep:       { table: 'sleep_nights',   title: 'sleep_date', module: 'body', page: 'health', label: 'Night' },
  daily:       { table: 'daily_activity', title: 'activity_date', module: 'body', page: 'health', label: 'Day' },
  recipe:      { table: 'recipes',        title: 'name',  module: 'kitchen', page: 'recipes' },
  food:        { table: 'food_items',     title: 'name',  module: 'kitchen', page: 'shopping' },
  meal:        { table: 'meal_log',       title: 'title', fallbackTitle: 'vendor', module: 'kitchen', page: 'recipes' },
  pantry:      { table: 'pantry_items',   title: 'id',    module: 'kitchen', page: 'shopping', select: '*,food:food_items(name)', titleOf: r => r.food?.name || `Pantry #${r.id}`, label: 'Pantry item' },
  vehicle_service: { table: 'vehicle_services', title: 'kind', module: 'assets', page: 'all', select: '*,asset:assets(item)', source: 'vehicle_services', label: 'Vehicle service' },
  person:      { table: 'people',         title: 'name',  module: 'people',  page: 'people', source: 'people', select: '*,location:locations(name,lat,lng)' },
  interaction: { table: 'interactions',   title: 'kind',  module: 'people',  page: 'people', select: '*,person:people(name)' },
  gift:        { table: 'gifts',          title: 'title', module: 'people',  page: 'gifts', select: '*,person:people(name)' },
  document:    { table: 'documents',      title: 'name',  module: null, source: 'documents', label: 'Document',
                 select: 'id,name,kind,issuer,number_last4,issued_on,expires_on,renew_reminder_days,tags,file_path,mime_type,file_size,notes,asset_id,created_at' },
  place:       { table: 'locations',      title: 'name',  module: 'places',  page: 'places', source: 'places' },
  visit:       { table: 'v_visits',       title: 'place', module: 'places',  page: 'visits', source: 'visits' },
  zone:        { table: 'zones',          title: 'name',  module: 'places',  page: 'places', source: 'zones', select: 'id,code,name,notes,geojson,created_at' },
  trip:        { table: 'trips',          title: 'name',  module: null, source: 'trips' },
  course:      { table: 'courses',        title: 'title', module: null },
  listing:     { table: 'apartment_listings', title: 'title', fallbackTitle: 'address', module: null, source: 'apartments', label: 'Listing' },
  flight:      { table: 'drone_flights',  title: 'location_name', module: null, source: 'flights', label: 'Drone flight' },
  invoice:     { table: 'drone_invoices', title: 'number', module: null },
  activity:    { table: 'activities',     title: 'name',  module: 'admin',   page: 'activities' },
  automation:  { table: 'automations',    title: 'name',  module: 'admin',   page: 'automations' },
  asset_type:  { table: 'asset_types',    title: 'name',  module: 'admin',   page: 'asset-types', label: 'Asset type', select: '*,group:asset_groups(name,class:asset_classes(name))' },
  model:       { table: 'models',         title: 'name',  module: 'admin',   page: 'models', select: '*,asset:assets(item)', label: '3D model' },
  import_batch: { table: 'import_batches', title: 'code', module: 'admin',   page: 'history', label: 'Import' }
};

// Each data-heavy module opens on an Overview dashboard (charts and key numbers), then one dense
// table per record type (Samuel's review, Dec 18).
const dash = name => ({ key: 'overview', label: 'Overview', kind: 'dashboard', dash: name });

const TX = { key: 'transactions', label: 'Transactions', kind: 'table', entity: 'transaction', table: 'transactions',
  select: 'id,code,transaction_date,merchant,description,amount_cents,pending,account_id,category:transaction_categories(name),account:accounts(name)',
  order: 'transaction_date.desc,id.desc', filter: { removed_at: 'is.null' }, search: ['merchant', 'description'],
  filterBy: { key: 'account_id', label: 'Account', table: 'accounts', title: 'name' },
  columns: [T('transaction_date', 'Date', 'date'), T('merchant', 'Merchant', 'text', { fallback: 'description' }), T('category.name', 'Category', 'ref'),
    T('account.name', 'Account', 'ref'), T('amount_cents', 'Amount', 'money'), T('pending', 'Pending', 'bool')] };

export const MODULES = [
  {
    // The map is the home screen: Otto opens here.
    key: 'map', label: 'Map',
    pages: [{ key: 'layers', label: 'Layers', kind: 'layers' }]   // opens the Layers panel; the Work panel shows the module launcher
  },
  {
    // Recurring is gone (Samuel, Dec 19): bills and subscriptions are a card on the Overview.
    key: 'money', label: 'Money',
    pages: [dash('money'), TX, { key: 'accounts', label: 'Accounts', kind: 'accounts', tx: TX }]
  },
  {
    key: 'plan', label: 'Plan',
    pages: [
      { key: 'today', label: 'Today', kind: 'today' },
      { key: 'tasks', label: 'Tasks', kind: 'table', entity: 'task', table: 'todos',
        select: 'id,code,title,status,priority,due_date,category,activity:activities(name),project:projects(title),asset:assets(item)',
        order: 'status.desc,due_date.asc.nullslast,id.desc', search: ['title', 'code'],
        filterBy: { key: 'status', label: 'Status', plural: 'statuses', values: ['open', 'done', 'cancelled'] },
        columns: [T('code', 'Code'), T('title', 'Task'), T('status', 'Status', 'badge'), T('priority', 'Priority', 'badge'), T('due_date', 'Due', 'date'),
          T('project.title', 'Project', 'ref'), T('activity.name', 'Activity', 'ref'), T('asset.item', 'Asset', 'ref')] },
      { key: 'projects', label: 'Projects', kind: 'table', entity: 'project', table: 'projects',
        select: 'id,code,title,kind,status,target_date,parent:projects!parent_id(title)', order: 'status.asc,target_date.asc.nullslast', search: ['title', 'code'],
        columns: [T('code', 'Code'), T('title', 'Project'), T('parent.title', 'Part of', 'ref'), T('kind', 'Kind', 'badge'), T('status', 'Status', 'badge'),
          T('target_date', 'Target', 'date')] },
      { key: 'calendar', label: 'Calendar', kind: 'table', entity: 'event', table: 'calendar_events',
        select: 'id,code,title,starts_at,ends_at,all_day,calendar_name,location', order: 'starts_at.desc', search: ['title', 'location'],
        columns: [T('starts_at', 'Starts', 'datetime'), T('title', 'Event'), T('calendar_name', 'Calendar', 'badge'), T('location', 'Where')] }
    ]
  },
  {
    // Sleep and Daily are one Health tab (Samuel, Dec 20).
    key: 'body', label: 'Body',
    pages: [
      dash('health'),
      { key: 'workouts', label: 'Workouts', kind: 'table', entity: 'workout', table: 'workouts',
        select: 'id,code,activity_type,start_time,duration_seconds,active_energy_kcal,distance_qty,distance_unit,avg_heart_rate', order: 'start_time.desc', search: ['activity_type'],
        columns: [T('start_time', 'When', 'datetime'), T('activity_type', 'Workout', 'badge'), T('duration_seconds', 'Time', 'seconds'),
          T('distance_qty', 'Distance', 'num'), T('distance_unit', 'Unit'), T('active_energy_kcal', 'kcal', 'num'), T('avg_heart_rate', 'Avg HR', 'num')] },
      { key: 'health', label: 'Health', kind: 'tables', sections: [
        { key: 'daily', label: 'Daily', kind: 'table', entity: 'daily', table: 'daily_activity',
          select: 'id,activity_date,steps,active_energy_kcal,distance_walking_running_qty,distance_unit,resting_hr_bpm,hrv_ms', order: 'activity_date.desc',
          columns: [T('activity_date', 'Day', 'date'), T('steps', 'Steps', 'num'), T('distance_walking_running_qty', 'Distance', 'num'), T('distance_unit', 'Unit'),
            T('active_energy_kcal', 'Active kcal', 'num'), T('resting_hr_bpm', 'Resting HR', 'num'), T('hrv_ms', 'HRV ms', 'num')] },
        { key: 'sleep', label: 'Sleep', kind: 'table', entity: 'sleep', table: 'sleep_nights', above: 'sleep',
          select: 'id,sleep_date,bedtime,wake_time,in_bed_min,asleep_min,deep_min,rem_min,core_min,awake_min', order: 'sleep_date.desc',
          columns: [T('sleep_date', 'Night of', 'date'), T('bedtime', 'Bed', 'time'), T('wake_time', 'Up', 'time'), T('asleep_min', 'Asleep', 'minutes'),
            T('in_bed_min', 'In bed', 'minutes'), T('deep_min', 'Deep', 'minutes'), T('rem_min', 'REM', 'minutes'), T('core_min', 'Core', 'minutes'),
            T('awake_min', 'Awake', 'minutes')] }
      ] }
    ]
  },
  {
    // Two tabs (Samuel, Dec 20): Shopping (the list, with Pantry and Foods folded in) and Recipes (with the meal log).
    key: 'kitchen', label: 'Kitchen',
    pages: [
      { key: 'shopping', label: 'Shopping', kind: 'tables', above: 'kitchen', sections: [
        { key: 'shopping', label: 'Shopping list', kind: 'table', table: 'grocery_list_items',
          select: 'id,label,purchase_qty,needed,est_price_cents,checked', order: 'checked.asc,label.asc', search: ['label'],
          columns: [T('label', 'Item'), T('purchase_qty', 'Qty', 'num'), T('needed', 'For'), T('est_price_cents', 'Est.', 'money'), T('checked', 'Got it', 'bool')] },
        { key: 'pantry', label: 'Pantry', kind: 'table', entity: 'pantry', table: 'pantry_items',
          select: 'id,quantity,unit,location,status,best_before,last_purchased_on,food:food_items(name,emoji)', order: 'location.asc',
          columns: [T('food.name', 'Food', 'ref'), T('quantity', 'Qty', 'num'), T('unit', 'Unit'), T('location', 'Where', 'badge'),
            T('status', 'Status', 'badge'), T('best_before', 'Best before', 'date')] },
        { key: 'foods', label: 'Foods', kind: 'table', entity: 'food', table: 'food_items',
          select: 'id,code,name,emoji,store_section,purchase_unit,typical_price_cents,is_pantry_staple', order: 'name.asc', search: ['name'],
          columns: [T('name', 'Food'), T('store_section', 'Aisle'), T('purchase_unit', 'Unit'), T('typical_price_cents', 'Price', 'money'), T('is_pantry_staple', 'Staple', 'bool')] }
      ] },
      { key: 'recipes', label: 'Recipes', kind: 'tables', sections: [
        { key: 'recipes', label: 'Recipes', kind: 'table', entity: 'recipe', table: 'recipes',
          select: 'id,code,name,emoji,cuisine,meal_type,servings,rating,last_made', order: 'name.asc', search: ['name', 'cuisine'],
          columns: [T('name', 'Recipe'), T('cuisine', 'Cuisine'), T('meal_type', 'Meal', 'badge'), T('servings', 'Serves', 'num'),
            T('rating', 'Rating', 'num'), T('last_made', 'Last made', 'date')] },
        { key: 'meals', label: 'Meal log', kind: 'table', entity: 'meal', table: 'meal_log',
          select: 'id,code,eaten_on,meal_type,kind,title,vendor,servings', order: 'eaten_on.desc,id.desc', search: ['title', 'vendor'],
          columns: [T('eaten_on', 'Day', 'date'), T('meal_type', 'Meal', 'badge'), T('title', 'What', 'text', { fallback: 'vendor' }), T('kind', 'Kind', 'badge'),
            T('vendor', 'Where'), T('servings', 'Servings', 'num')] }
      ] }
    ]
  },
  {
    // One asset inventory (Dec 19): Portfolio › Asset class › Asset group › Asset type › Asset. One tab (Dec 20): Closet is a
    // saved filter on it, and a vehicle's service log is on the vehicle's record (Work tab).
    key: 'assets', label: 'Assets',
    pages: [
      { key: 'all', label: 'Assets', kind: 'table', entity: 'asset', table: 'v_asset_inventory', above: 'assets',
        select: 'id,code,item,asset_class,asset_group,asset_type,brand,model,status,estimated_value,place',
        order: 'asset_class.asc,asset_type.asc,item.asc', search: ['item', 'brand', 'model', 'asset_type'],
        filterBy: { key: 'asset_class', label: 'Asset class', plural: 'asset classes', table: 'asset_classes', title: 'name', valueCol: 'name' },
        saved: [{ key: 'closet', label: 'Closet', filter: { asset_class: 'eq.Clothing' },
          columns: ['item', 'asset_type', 'brand', 'color', 'condition', 'estimated_value'] }],
        columns: [T('code', 'Code'), T('item', 'Asset'), T('asset_class', 'Class', 'badge'), T('asset_type', 'Type'), T('brand', 'Brand'), T('model', 'Model'),
          T('place', 'Where'), T('estimated_value', 'Value', 'dollars'), T('status', 'Status', 'badge')] }
    ]
  },
  {
    // Interactions tab removed (Dec 20; the table stays).
    key: 'people', label: 'People',
    pages: [
      { key: 'people', label: 'Contacts', kind: 'table', entity: 'person', table: 'people', avatar: 'name',
        select: 'id,code,name,relationship,category,phone,email,birthday,last_seen_on', order: 'name.asc',
        search: ['name', 'relationship', 'email', 'phone'],
        columns: [T('name', 'Name'), T('relationship', 'Relationship'), T('category', 'Circle', 'badge'), T('phone', 'Phone', 'tel'), T('email', 'Email', 'email'),
          T('birthday', 'Birthday', 'date'), T('last_seen_on', 'Last seen', 'date')] },
      { key: 'gifts', label: 'Gifts', kind: 'table', entity: 'gift', table: 'gifts',
        select: 'id,title,direction,status,occasion,occasion_date,price_cents,person:people(name)', order: 'occasion_date.asc.nullslast', search: ['title'],
        columns: [T('title', 'Gift'), T('person.name', 'For', 'ref'), T('direction', 'Kind', 'badge'), T('occasion', 'Occasion'),
          T('price_cents', 'Price', 'money'), T('status', 'Status', 'badge')] }
    ]
  },
  // No Docs module (Dec 20): documents are attachments on the records they belong to.
  {
    // "More" became Places (Dec 20): Places (with Zones) and Visits. Trips, School, Drone and Invoices have no tab for now
    // (their tables stay); apartment listings are a map layer.
    key: 'places', label: 'Places', aliases: ['more'],
    pages: [
      { key: 'places', label: 'Places', kind: 'tables', sections: [
        { key: 'places', label: 'Places', kind: 'table', entity: 'place', table: 'locations',
          select: 'id,code,name,address,lat,lng,radius_m', order: 'name.asc', search: ['name', 'address'],
          columns: [T('code', 'Code'), T('name', 'Place'), T('address', 'Address'), T('radius_m', 'Radius m', 'num')] },
        { key: 'zones', label: 'Zones', kind: 'table', entity: 'zone', table: 'zones', allSelect: 'id,code,name,notes,geojson,created_at',
          select: 'id,code,name,notes', order: 'name.asc', search: ['name'],
          columns: [T('name', 'Zone'), T('notes', 'Notes')] }
      ] },
      { key: 'visits', label: 'Visits', kind: 'table', entity: 'visit', table: 'v_visits',
        select: 'id,code,place,arrived_at,left_at,minutes,status', order: 'arrived_at.desc', search: ['place'],
        columns: [T('arrived_at', 'Arrived', 'datetime'), T('left_at', 'Left', 'datetime'), T('place', 'Place'), T('minutes', 'Minutes', 'num'), T('status', 'Status', 'badge')] }
    ]
  },
  {
    // Administration (like OpenGov's asset administration; one user, so no users or roles).
    key: 'admin', label: 'Admin',
    pages: [
      { key: 'overview', label: 'Overview', kind: 'admin', view: 'overview' },
      { key: 'import', label: 'Import', kind: 'admin', view: 'import' },
      { key: 'activities', label: 'Activities', kind: 'admin', view: 'activities' },
      { key: 'automations', label: 'Automations', kind: 'admin', view: 'automations' },
      { key: 'asset-types', label: 'Asset types', kind: 'table', entity: 'asset_type', table: 'asset_types',
        select: 'id,code,name,field_defs,group:asset_groups(name,class:asset_classes(name))', order: 'name.asc', search: ['name'],
        columns: [T('code', 'Code'), T('group.class.name', 'Asset class', 'ref'), T('group.name', 'Asset group', 'ref'), T('name', 'Asset type'),
          T('field_defs', 'Own fields', 'count')] },
      { key: 'models', label: '3D models', kind: 'table', entity: 'model', table: 'models',
        select: 'id,code,name,file_bytes,created_at,asset:assets(item)', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Model'), T('asset.item', 'Asset', 'ref'), T('file_bytes', 'Bytes', 'num'), T('created_at', 'Added', 'datetime')] },
      { key: 'history', label: 'Import history', kind: 'admin', view: 'history' },
      { key: 'settings', label: 'Settings', kind: 'settings' }
    ]
  }
];

// Old links keep working: a module's former key (More → Places) and a former tab's key (#/kitchen/pantry, #/assets/closet,
// #/body/sleep) land on the tab that holds it now.
export function findModule(key) { return MODULES.find(m => m.key === key) || MODULES.find(m => m.aliases?.includes(key)) || MODULES[0]; }
export function findPage(mod, key) {
  return mod.pages.find(p => p.key === key)
    || mod.pages.find(p => p.sections?.some(s => s.key === key) || p.saved?.some(s => s.key === key))
    || mod.pages[0];
}
// Record types with no tab of their own (documents, trips, listings…) open over the page he is on.
export function routeFor(entity, id) {
  const e = ENTITIES[entity];
  if (!e) return null;
  if (e.module) return `#/${e.module}/${e.page}/${entity}:${id}`;
  const [m, p] = location.hash.replace(/^#\/?/, '').split('/');
  return `#/${m || 'map'}/${p || 'layers'}/${entity}:${id}`;
}
