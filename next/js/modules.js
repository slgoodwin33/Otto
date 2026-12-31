// The app's structure in one place. A module with several tables opens on an Overview dashboard
// (trends as charts there, no separate Trends tab), then one page per table (TD-00183). Table pages declare what to load; the UI is generated from this.
//
// Column types: text · date · datetime · money · num · bool · badge · ref (dotted path into an embed)

const T = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

// Every record type the app can open in the record panel (Personal Database tables).
export const ENTITIES = {
  asset:       { table: 'v_asset_inventory', title: 'item', module: 'assets', page: 'all', source: 'assets', label: 'Asset' },
  task:        { table: 'todos',          title: 'title', module: 'plan',    page: 'tasks', source: 'tasks',
                 select: '*,project:projects!todos_project_id_fkey(title),asset:assets(item,location_lat,location_lng),activity:activities(name)' },
  project:     { table: 'projects',       title: 'title', module: 'plan',    page: 'projects', source: 'projects' },
  event:       { table: 'calendar_events', title: 'title', module: 'plan',   page: 'calendar' },
  transaction: { table: 'transactions',   title: 'merchant', fallbackTitle: 'description', module: 'money', page: 'transactions', source: 'transactions',
                 select: 'id,code,transaction_date,authorized_date,merchant,description,amount_cents,pending,notes,source,payment_channel,exclude_from_budget,location_address,location_city,location_region,location_lat,location_lon,created_at,category:transaction_categories(name),account:accounts(name)' },
  account:     { table: 'accounts',       title: 'name',  module: 'money',   page: 'accounts',
                 select: 'id,code,name,account_type,subtype,institution,mask,current_balance_cents,available_balance_cents,credit_limit_cents,status,balance_updated_at,statement_date,payment_due_date,notes' },
  card:        { table: 'cards',          title: 'name',  module: 'money',   page: 'cards', select: 'id,code,name,last4,kind,status,account_id,account:accounts(name)' },
  bill:        { table: 'v_bill_status',  title: 'name',  module: 'money',   page: 'overview', source: 'bills', label: 'Bill' },
  subscription: { table: 'subscriptions', title: 'name',  module: 'money',   page: 'overview', source: 'subscriptions' },
  workout:     { table: 'workouts',       title: 'activity_type', module: 'body', page: 'workouts', source: 'workouts' },
  sleep:       { table: 'sleep_nights',   title: 'sleep_date', module: 'body', page: 'sleep', label: 'Night' },
  daily:       { table: 'daily_activity', title: 'activity_date', module: 'body', page: 'daily', label: 'Day' },
  recipe:      { table: 'recipes',        title: 'name',  module: 'kitchen', page: 'recipes' },
  food:        { table: 'food_items',     title: 'name',  module: 'kitchen', page: 'foods' },
  meal:        { table: 'meal_log',       title: 'title', fallbackTitle: 'vendor', module: 'kitchen', page: 'meals' },
  pantry:      { table: 'pantry_items',   title: 'id',    module: 'kitchen', page: 'pantry', select: '*,food:food_items(name)', titleOf: r => r.food?.name || `Pantry #${r.id}`, label: 'Pantry item' },
  vehicle_service: { table: 'vehicle_services', title: 'kind', module: 'vehicle', page: 'service', select: '*,asset:assets(item)', source: 'vehicle_services', label: 'Vehicle service' },
  fuel_log:    { table: 'fuel_logs',      title: 'station', module: 'vehicle', page: 'fuel', select: '*,asset:assets(item)', titleOf: r => r.station || 'Fill-up', label: 'Fill-up' },
  person:      { table: 'people',         title: 'name',  module: 'people',  page: 'people', source: 'people', select: '*,location:locations(name,lat,lng)' },
  interaction: { table: 'interactions',   title: 'kind',  module: 'people',  page: 'interactions', select: '*,person:people(name)' },
  gift:        { table: 'gifts',          title: 'title', module: 'people',  page: 'gifts', select: '*,person:people(name)' },
  document:    { table: 'documents',      title: 'name',  module: 'docs',    page: 'documents', source: 'documents',
                 select: 'id,name,kind,issuer,number_last4,issued_on,expires_on,renew_reminder_days,tags,file_path,mime_type,file_size,notes,asset_id,created_at' },
  place:       { table: 'locations',      title: 'name',  module: 'more',    page: 'places', source: 'places' },
  visit:       { table: 'v_visits',       title: 'place', module: 'more',    page: 'visits', source: 'visits' },
  zone:        { table: 'zones',          title: 'name',  module: 'more',    page: 'zones', source: 'zones', select: 'id,code,name,notes,geojson,created_at' },
  trip:        { table: 'trips',          title: 'name',  module: 'more',    page: 'trips', source: 'trips' },
  course:      { table: 'courses',        title: 'title', module: 'more',    page: 'school' },
  listing:     { table: 'apartment_listings', title: 'title', fallbackTitle: 'address', module: 'more', page: 'apartments', source: 'apartments', label: 'Listing' },
  aircraft:    { table: 'aircraft_states', title: 'callsign', fallbackTitle: 'icao24', module: 'map', page: 'layers', source: 'aircraft', label: 'Plane',
                 select: 'id,icao24,callsign,origin_country,altitude_ft,speed_kt,climb_fpm,track_deg,on_ground,squawk,category,contact_at,pulled_at,lat,lon' },
  flight:      { table: 'drone_flights',  title: 'location_name', module: 'more', page: 'drone', source: 'flights', label: 'Drone flight' },
  invoice:     { table: 'drone_invoices', title: 'number', module: 'more',   page: 'invoices' },
  activity:    { table: 'activities',     title: 'name',  module: 'admin',   page: 'activities' },
  automation:  { table: 'automations',    title: 'name',  module: 'admin',   page: 'automations' },
  asset_type:  { table: 'asset_types',    title: 'name',  module: 'admin',   page: 'asset-types', label: 'Asset type', select: '*,group:asset_groups(name,class:asset_classes(name))' },
  model:       { table: 'models',         title: 'name',  module: 'admin',   page: 'models', select: '*,asset:assets(item)', label: '3D model' },
  parcel:      { table: 'v_parcels_visited', title: 'address', fallbackTitle: 'source_id', module: 'map', page: 'layers', label: 'Parcel', select: 'id,source,source_id,address,town,state,use_code,lot_acres,visit_count,confirmed_count,first_visit,last_visit,place_name' },
  gis_feature: { table: 'gis_features', title: 'title', fallbackTitle: 'id', module: 'map', page: 'layers', label: 'Feature', select: 'id,global_id,layer_key,properties,created_at' },
  import_batch: { table: 'import_batches', title: 'code', module: 'admin',   page: 'history', label: 'Import' }
};

// Each data-heavy module opens on an Overview dashboard (charts and key numbers), then one dense
// table per record type (Samuel's review, Dec 18).
const dash = name => ({ key: 'overview', label: 'Overview', kind: 'dashboard', dash: name });

const TX = { key: 'transactions', label: 'Transactions', kind: 'table', entity: 'transaction', table: 'transactions',
  select: 'id,code,transaction_date,merchant,description,amount_cents,pending,account_id,category:transaction_categories(name),account:accounts(name)',
  order: 'transaction_date.desc,id.desc', filter: { removed_at: 'is.null' }, search: ['merchant', 'description'],
  filterBy: [{ key: 'transaction_date', label: 'Month', type: 'month' },
    { key: 'category_id', label: 'Category', plural: 'categories', table: 'transaction_categories', title: 'name', nullLabel: 'Uncategorized' },
    { key: 'account_id', label: 'Account', table: 'accounts', title: 'name' }],
  columns: [T('transaction_date', 'Date', 'date'), T('merchant', 'Merchant', 'text', { fallback: 'description' }), T('amount_cents', 'Amount', 'charge'),
    T('category.name', 'Category', 'ref'), T('account.name', 'Account', 'ref'), T('pending', 'Pending', 'bool')] };

export const MODULES = [
  {
    // Home (Samuel, Dec 31, TD-00208): the dashboard OTTO opens on: money, today, health, the car (js/ui/home.js)
    key: 'home', label: 'Home',
    pages: [{ key: 'overview', label: 'Home', kind: 'home' }]
  },
  {
    // Calendar (Samuel, Dec 31: Plan becomes Calendar: tasks, meetings and work together, TD-00161). The key stays 'plan' so links keep working.
    key: 'plan', label: 'Calendar',
    pages: [
      { key: 'today', label: 'Today', kind: 'today' },
      { key: 'tasks', label: 'Tasks', kind: 'table', entity: 'task', table: 'todos',
        select: 'id,code,title,status,priority,due_date,category,activity:activities(name),project:projects!todos_project_id_fkey(title),asset:assets(item)',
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
    key: 'map', label: 'Map',
    pages: [{ key: 'layers', label: 'Layers', kind: 'layers' }]   // the map: Layers panel (map + work layers)
  },
  {
    // Recurring is gone (Samuel, Dec 19): bills and subscriptions are a card on the Overview.
    key: 'money', label: 'Money',
    pages: [dash('money'), TX, { key: 'accounts', label: 'Accounts', kind: 'accounts', tx: TX },
      { key: 'cards', label: 'Cards', kind: 'cards' }, { key: 'credit', label: 'Credit', kind: 'credit' }]
  },
  {
    // Like Body: an Overview (the 3D car and key numbers), then a page per kind of record (Samuel, Dec 21). Every page is about
    // the car picked at the top (js/ui/vehicle.js); the service log moved here from Assets.
    key: 'vehicle', label: 'Vehicle',
    pages: [
      { key: 'overview', label: 'Overview', kind: 'vehicle' },
      { key: 'live', label: 'Live', kind: 'vehicle' },   // the car's reader (js/ui/vehicle-live.js)
      { key: 'trips', label: 'Trips', kind: 'vehicle' },
      { key: 'fuel', label: 'Fuel', kind: 'vehicle', log: { entity: 'fuel_log', table: 'fuel_logs', label: 'Fill-ups',
        select: 'id,filled_on,station,gallons,total_cents,odometer_miles,full_tank', order: 'filled_on.desc,id.desc', search: ['station'],
        columns: [T('filled_on', 'Date', 'date'), T('station', 'Station'), T('gallons', 'Gallons', 'num'), T('total_cents', 'Cost', 'money'),
          T('odometer_miles', 'Odometer', 'num'), T('full_tank', 'Full tank', 'bool')] } },
      { key: 'tires', label: 'Tires', kind: 'vehicle' },
      { key: 'service', label: 'Service', kind: 'vehicle', log: { entity: 'vehicle_service', table: 'vehicle_services', label: 'Services',
        select: 'id,service_on,kind,description,odometer_miles,cost_cents,shop,next_due_on', order: 'service_on.desc,id.desc', search: ['shop', 'description'],
        columns: [T('service_on', 'Date', 'date'), T('kind', 'Kind', 'badge'), T('description', 'What'), T('odometer_miles', 'Odometer', 'num'),
          T('cost_cents', 'Cost', 'money'), T('shop', 'Shop'), T('next_due_on', 'Next due', 'date')] } }
    ]
  },
  {
    // Health (Samuel, Dec 31: Body is renamed Health). The key stays 'body'.
    key: 'body', label: 'Health',
    pages: [
      { key: 'overview', label: 'Overview', kind: 'body' },   // the 3D body, latest numbers, trends (js/ui/body.js)
      { key: 'workouts', label: 'Workouts', kind: 'table', entity: 'workout', table: 'workouts',
        select: 'id,code,activity_type,start_time,duration_seconds,active_energy_kcal,distance_qty,distance_unit,avg_heart_rate', order: 'start_time.desc', search: ['activity_type'],
        columns: [T('start_time', 'When', 'datetime'), T('activity_type', 'Workout', 'badge'), T('duration_seconds', 'Time', 'seconds'),
          T('distance_qty', 'Distance', 'num'), T('distance_unit', 'Unit'), T('active_energy_kcal', 'kcal', 'num'), T('avg_heart_rate', 'Avg HR', 'num')] },
      { key: 'sleep', label: 'Sleep', kind: 'table', entity: 'sleep', table: 'sleep_nights', above: 'sleep',
        select: 'id,sleep_date,bedtime,wake_time,in_bed_min,asleep_min,deep_min,rem_min,core_min,awake_min', order: 'sleep_date.desc',
        columns: [T('sleep_date', 'Night of', 'date'), T('bedtime', 'Bed', 'time'), T('wake_time', 'Up', 'time'), T('asleep_min', 'Asleep', 'minutes'),
          T('in_bed_min', 'In bed', 'minutes'), T('deep_min', 'Deep', 'minutes'), T('rem_min', 'REM', 'minutes'), T('core_min', 'Core', 'minutes'),
          T('awake_min', 'Awake', 'minutes')] },
      { key: 'daily', label: 'Daily', kind: 'table', entity: 'daily', table: 'daily_activity',
        select: 'id,activity_date,steps,active_energy_kcal,distance_walking_running_qty,distance_unit,resting_hr_bpm,hrv_ms', order: 'activity_date.desc',
        columns: [T('activity_date', 'Day', 'date'), T('steps', 'Steps', 'num'), T('distance_walking_running_qty', 'Distance', 'num'), T('distance_unit', 'Unit'),
          T('active_energy_kcal', 'Active kcal', 'num'), T('resting_hr_bpm', 'Resting HR', 'num'), T('hrv_ms', 'HRV ms', 'num')] }
    ]
  },
  // Off the OTTO menu (Samuel, Dec 31: only Home, Calendar, Map, Money, Vehicle, Health). Nothing is deleted: their pages and
  // records still open from links, search and the record panel; Admin is under the account icon.
  {
    key: 'kitchen', label: 'Kitchen', menu: false,
    pages: [
      dash('kitchen'),
      { key: 'pantry', label: 'Pantry', kind: 'table', entity: 'pantry', table: 'pantry_items',
        select: 'id,quantity,unit,location,status,best_before,last_purchased_on,food:food_items(name,emoji)', order: 'location.asc',
        columns: [T('food.name', 'Food', 'ref'), T('quantity', 'Qty', 'num'), T('unit', 'Unit'), T('location', 'Where', 'badge'),
          T('status', 'Status', 'badge'), T('best_before', 'Best before', 'date')] },
      { key: 'recipes', label: 'Recipes', kind: 'table', entity: 'recipe', table: 'recipes',
        select: 'id,code,name,emoji,cuisine,meal_type,servings,rating,last_made', order: 'name.asc', search: ['name', 'cuisine'],
        columns: [T('name', 'Recipe'), T('cuisine', 'Cuisine'), T('meal_type', 'Meal', 'badge'), T('servings', 'Serves', 'num'),
          T('rating', 'Rating', 'num'), T('last_made', 'Last made', 'date')] },
      { key: 'meals', label: 'Meals', kind: 'table', entity: 'meal', table: 'meal_log',
        select: 'id,code,eaten_on,meal_type,kind,title,vendor,servings', order: 'eaten_on.desc,id.desc', search: ['title', 'vendor'],
        columns: [T('eaten_on', 'Day', 'date'), T('meal_type', 'Meal', 'badge'), T('title', 'What', 'text', { fallback: 'vendor' }), T('kind', 'Kind', 'badge'),
          T('vendor', 'Where'), T('servings', 'Servings', 'num')] },
      { key: 'shopping', label: 'Shopping', kind: 'table', table: 'grocery_list_items',
        select: 'id,label,purchase_qty,needed,est_price_cents,checked', order: 'checked.asc,label.asc', search: ['label'],
        columns: [T('label', 'Item'), T('purchase_qty', 'Qty', 'num'), T('needed', 'For'), T('est_price_cents', 'Est.', 'money'), T('checked', 'Got it', 'bool')] },
      { key: 'foods', label: 'Foods', kind: 'table', entity: 'food', table: 'food_items',
        select: 'id,code,name,emoji,store_section,purchase_unit,typical_price_cents,is_pantry_staple', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Food'), T('store_section', 'Aisle'), T('purchase_unit', 'Unit'), T('typical_price_cents', 'Price', 'money'), T('is_pantry_staple', 'Staple', 'bool')] }
    ]
  },
  {
    // One asset inventory (Dec 19): Portfolio › Asset class › Asset group › Asset type › Asset.
    key: 'assets', label: 'Assets', menu: false,
    pages: [
      dash('assets'),
      { key: 'all', label: 'Assets', kind: 'table', entity: 'asset', table: 'v_asset_inventory',
        select: 'id,code,item,asset_class,asset_group,asset_type,brand,model,status,estimated_value,place',
        order: 'asset_class.asc,asset_type.asc,item.asc', search: ['item', 'brand', 'model', 'asset_type'],
        filterBy: { key: 'asset_class', label: 'Feature class', plural: 'feature classes', table: 'asset_classes', title: 'name', valueCol: 'name' },
        columns: [T('code', 'Code'), T('item', 'Asset'), T('asset_class', 'Class', 'badge'), T('asset_type', 'Type'), T('brand', 'Brand'), T('model', 'Model'),
          T('place', 'Where'), T('estimated_value', 'Value', 'dollars'), T('status', 'Status', 'badge')] },
      { key: 'closet', label: 'Closet', kind: 'table', entity: 'asset', table: 'v_asset_inventory',
        select: 'id,code,item,asset_type,brand,color,condition,estimated_value', order: 'item.asc', filter: { asset_class: 'eq.Clothing' },
        search: ['item', 'brand', 'asset_type'],
        columns: [T('item', 'Piece'), T('asset_type', 'Type'), T('brand', 'Brand'), T('color', 'Color'), T('condition', 'Condition'),
          T('estimated_value', 'Value', 'dollars')] }
    ]
  },
  {
    key: 'people', label: 'People', menu: false,
    pages: [
      { key: 'people', label: 'Contacts', kind: 'table', entity: 'person', table: 'people', avatar: 'name',
        select: 'id,code,name,relationship,category,phone,phone_office,email,birthday,last_seen_on', order: 'name.asc',
        search: ['name', 'relationship', 'email', 'phone', 'phone_office'],
        columns: [T('name', 'Name'), T('relationship', 'Relationship'), T('category', 'Circle', 'badge'), T('phone', 'Cell', 'tel'), T('phone_office', 'Office', 'tel'), T('email', 'Email', 'email'),
          T('birthday', 'Birthday', 'date'), T('last_seen_on', 'Last seen', 'date')] },
      { key: 'interactions', label: 'Interactions', kind: 'table', entity: 'interaction', table: 'interactions',
        select: 'id,happened_on,kind,notes,person:people(name)', order: 'happened_on.desc',
        columns: [T('happened_on', 'Date', 'date'), T('person.name', 'Person', 'ref'), T('kind', 'Kind', 'badge'), T('notes', 'Notes')] },
      { key: 'gifts', label: 'Gifts', kind: 'table', entity: 'gift', table: 'gifts',
        select: 'id,title,direction,status,occasion,occasion_date,price_cents,person:people(name)', order: 'occasion_date.asc.nullslast', search: ['title'],
        columns: [T('title', 'Gift'), T('person.name', 'For', 'ref'), T('direction', 'Kind', 'badge'), T('occasion', 'Occasion'),
          T('price_cents', 'Price', 'money'), T('status', 'Status', 'badge')] }
    ]
  },
  {
    key: 'docs', label: 'Docs', menu: false,
    pages: [
      { key: 'documents', label: 'Documents', kind: 'table', entity: 'document', table: 'documents',
        select: 'id,name,kind,issuer,expires_on,tags', order: 'name.asc', search: ['name', 'issuer'],
        columns: [T('name', 'Document'), T('kind', 'Kind', 'badge'), T('issuer', 'Issuer'), T('expires_on', 'Expires', 'date')] }
    ]
  },
  {
    key: 'more', label: 'More', menu: false,
    pages: [
      { key: 'places', label: 'Places', kind: 'table', entity: 'place', table: 'locations',
        select: 'id,code,name,address,lat,lng,radius_m', order: 'name.asc', search: ['name', 'address'],
        columns: [T('code', 'Code'), T('name', 'Place'), T('address', 'Address'), T('radius_m', 'Radius m', 'num')] },
      { key: 'visits', label: 'Visits', kind: 'table', entity: 'visit', table: 'v_visits',
        select: 'id,code,place,arrived_at,left_at,minutes,status', order: 'arrived_at.desc', search: ['place'],
        columns: [T('arrived_at', 'Arrived', 'datetime'), T('left_at', 'Left', 'datetime'), T('place', 'Place'), T('minutes', 'Minutes', 'num'), T('status', 'Status', 'badge')] },
      { key: 'zones', label: 'Zones', kind: 'table', entity: 'zone', table: 'zones',
        select: 'id,code,name,notes', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Zone'), T('notes', 'Notes')] },
      { key: 'trips', label: 'Trips', kind: 'table', entity: 'trip', table: 'trips',
        select: 'id,name,destination,start_on,end_on,status,budget_cents', order: 'start_on.desc.nullslast', search: ['name', 'destination'],
        columns: [T('name', 'Trip'), T('destination', 'Where'), T('start_on', 'From', 'date'), T('end_on', 'To', 'date'), T('status', 'Status', 'badge'),
          T('budget_cents', 'Budget', 'money')] },
      { key: 'school', label: 'School', kind: 'table', entity: 'course', table: 'courses',
        select: 'id,code,school,title,term,credits,status,grade', order: 'term.desc.nullslast', search: ['title', 'code'],
        columns: [T('code', 'Course'), T('title', 'Title'), T('school', 'School'), T('term', 'Term'), T('credits', 'Cr', 'num'), T('status', 'Status', 'badge'), T('grade', 'Grade')] },
      { key: 'apartments', label: 'Apartments', kind: 'table', entity: 'listing', table: 'apartment_listings',
        select: 'id,title,address,rent_cents,beds,baths,status,available_on', order: 'rent_cents.asc.nullslast', search: ['title', 'address'],
        columns: [T('title', 'Listing', 'text', { fallback: 'address' }), T('address', 'Address'), T('rent_cents', 'Rent', 'money'), T('beds', 'Beds', 'num'),
          T('baths', 'Baths', 'num'), T('status', 'Status', 'badge'), T('available_on', 'Available', 'date')] },
      { key: 'drone', label: 'Drone', kind: 'table', entity: 'flight', table: 'drone_flights',
        select: 'id,flown_on,location_name,purpose,duration_min,aircraft', order: 'flown_on.desc', search: ['location_name', 'purpose'],
        columns: [T('flown_on', 'Date', 'date'), T('location_name', 'Where'), T('aircraft', 'Aircraft'), T('purpose', 'Purpose'), T('duration_min', 'Min', 'num')] },
      { key: 'invoices', label: 'Invoices', kind: 'table', entity: 'invoice', table: 'drone_invoices',
        select: 'id,number,issued_on,due_on,amount_cents,status,paid_on', order: 'issued_on.desc',
        columns: [T('number', 'No.'), T('issued_on', 'Issued', 'date'), T('due_on', 'Due', 'date'), T('amount_cents', 'Amount', 'money'), T('status', 'Status', 'badge')] }
    ]
  },
  {
    // Administration (like OpenGov's asset administration; one user, so no users or roles).
    key: 'admin', label: 'Admin', menu: false,
    pages: [
      { key: 'overview', label: 'Overview', kind: 'admin', view: 'overview' },
      { key: 'import', label: 'Import', kind: 'admin', view: 'import' },
      { key: 'activities', label: 'Activities', kind: 'admin', view: 'activities' },
      { key: 'structure', label: 'Structure', kind: 'admin', view: 'structure' },
      { key: 'layouts', label: 'Layouts', kind: 'admin', view: 'layouts' },
      { key: 'gis', label: 'GIS integration', kind: 'admin', view: 'gis' },
      { key: 'layers', label: 'Layers', kind: 'admin', view: 'layers' },
      { key: 'libraries', label: 'Libraries', kind: 'admin', view: 'libraries' },
      { key: 'automations', label: 'Automations', kind: 'admin', view: 'automations' },
      { key: 'asset-types', label: 'Asset types', kind: 'table', entity: 'asset_type', table: 'asset_types',
        select: 'id,code,name,field_defs,group:asset_groups(name,class:asset_classes(name))', order: 'name.asc', search: ['name'],
        columns: [T('code', 'Code'), T('group.class.name', 'Feature class', 'ref'), T('group.name', 'Asset group', 'ref'), T('name', 'Asset type'),
          T('field_defs', 'Own fields', 'count')] },
      { key: 'models', label: '3D models', kind: 'table', entity: 'model', table: 'models',
        select: 'id,code,name,file_bytes,created_at,asset:assets(item)', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Model'), T('asset.item', 'Asset', 'ref'), T('file_bytes', 'Bytes', 'num'), T('created_at', 'Added', 'datetime')] },
      { key: 'history', label: 'Import history', kind: 'admin', view: 'history' },
      { key: 'settings', label: 'Settings', kind: 'settings' }
    ]
  }
];

export function findModule(key) { return MODULES.find(m => m.key === key) || MODULES[0]; }
export function findPage(mod, key) { return mod.pages.find(p => p.key === key) || mod.pages[0]; }
export function routeFor(entity, id) {
  const e = ENTITIES[entity];
  return e ? `#/${e.module}/${e.page}/${entity}:${id}` : null;
}
