// The app's structure in one place. A module with several tables opens on an Overview dashboard
// (trends as charts there, no separate Trends tab), then one page per table (TD-00183). Table pages declare what to load; the UI is generated from this.
//
// Column types: text · date · datetime · money · num · bool · badge · ref (dotted path into an embed)

const T = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

// Every record type the app can open in the side panel. `entity` values match the
// public.entity_type enum in the database.
export const ENTITIES = {
  place:       { table: 'places',        title: 'name',  module: 'more',    page: 'places' },
  zone:        { table: 'zones',         title: 'name',  module: 'more',    page: 'zones' },
  visit:       { table: 'visits',        title: 'place_name', module: 'more', page: 'visits', select: '*,place:places(name)' },
  account:     { table: 'v_accounts',    title: 'name',  module: 'money',   page: 'accounts' },
  transaction: { table: 'transactions',  title: 'merchant', module: 'money', page: 'transactions', select: '*,category:categories(name),account:accounts(name),place:places(name)' },
  recurring:   { table: 'v_recurring',   title: 'name',  module: 'money',   page: 'recurring' },
  receipt:     { table: 'v_receipts',    title: 'merchant', module: 'money', page: 'transactions' },
  goal:        { table: 'v_goals',       title: 'name',  module: 'money',   page: 'overview' },
  budget_period: { table: 'budget_periods', title: 'code', module: 'money', page: 'overview' },
  invoice:     { table: 'invoices',      title: 'number', module: 'more',   page: 'invoices' },
  task:        { table: 'tasks',         title: 'title', module: 'plan',    page: 'tasks', layoutFrom: 'activity', valuesIn: 'fields',
                 select: '*,activity:activities(name,layout,area:life_areas(name)),project:projects(title),place:places(name),thing:things(name)' },
  activity:    { table: 'activities',    title: 'name',  module: 'admin',   page: 'activities', linkable: false, showsLayout: true,
                 select: '*,area:life_areas(name),asset_type:asset_types(name)' },
  project:     { table: 'projects',      title: 'title', module: 'plan',    page: 'projects' },
  event:       { table: 'events',        title: 'title', module: 'plan',    page: 'today' },
  idea:        { table: 'ideas',         title: 'title', module: 'plan',    page: 'today' },
  workout:     { table: 'workouts',      title: 'activity_type', module: 'health', page: 'history', select: 'id,code,activity_type,started_at,ended_at,duration_s,active_kcal,distance_m,avg_hr_bpm,source,notes,created_at,updated_at' },
  checkin:     { table: 'checkins',      title: 'on_date', module: 'health', page: 'overview' },
  food:        { table: 'foods',         title: 'name',  module: 'kitchen', page: 'foods' },
  recipe:      { table: 'recipes',       title: 'name',  module: 'kitchen', page: 'recipes' },
  meal:        { table: 'meals',         title: 'title', module: 'kitchen', page: 'meals' },
  meal_plan:   { table: 'meal_plans',    title: 'code',  module: 'kitchen', page: 'plans' },
  thing:       { table: 'things',        title: 'name',  module: 'things',  page: 'all', layoutFrom: 'asset_type', valuesIn: 'attributes',
                 select: '*,asset_type:asset_types(name,layout,group:asset_groups(name)),place:places(name),vehicle:vehicles(*),garment:garments(*)' },
  asset_type:  { table: 'asset_types',   title: 'name',  module: 'things',  page: 'groups', label: 'Asset group', linkable: false, showsLayout: true,
                 select: '*,group:asset_groups(name)' },
  asset_class: { table: 'asset_groups',  title: 'name',  module: 'things',  page: 'classes', linkable: false, label: 'Asset class', select: '*,portfolio:portfolios(name)' },
  portfolio:   { table: 'portfolios',    title: 'name',  module: 'things',  page: 'portfolios', linkable: false },
  vehicle_log: { table: 'vehicle_logs',  title: 'kind',  module: 'things',  page: 'vehicle', select: '*,thing:things(name)' },
  person:      { table: 'people',        title: 'name',  module: 'people',  page: 'people', select: '*,place:places(name)' },
  gift:        { table: 'gifts',         title: 'title', module: 'people',  page: 'gifts' },
  document:    { table: 'documents',     title: 'name',  module: 'docs',    page: 'documents', select: 'id,code,name,kind,issuer,number_last4,issued_on,expires_on,tags,file_path,notes,created_at,updated_at' },
  trip:        { table: 'trips',         title: 'name',  module: 'more',    page: 'trips' },
  course:      { table: 'courses',       title: 'title', module: 'more',    page: 'school' },
  enrollment:  { table: 'enrollments',   title: 'school', module: 'more',   page: 'schools', select: '*,place:places(name),project:projects(title)' },
  flight:      { table: 'flights',       title: 'location_name', module: 'more', page: 'drone', select: 'id,code,flown_on,location_name,lat,lng,duration_min,purpose,airspace_auth,deliverables,notes,client:people(name)' },
  listing:     { table: 'listings',      title: 'title', module: 'more',    page: 'apartments' },
  custom_layer: { table: 'custom_layers', title: 'name', module: 'admin',   page: 'layers', linkable: false },
  model:       { table: 'models',        title: 'name',  module: 'admin',   page: 'models', select: '*,thing:things(name),place:places(name)' },
  feature:     { table: 'custom_features', title: 'code', module: 'admin',  page: 'layers', linkable: false, propsIn: 'properties',
                 select: 'id,properties,created_at,layer:custom_layers(name,title_property)',
                 titleOf: r => r.properties?.[r.layer?.title_property] ?? r.properties?.name ?? r.properties?.NAME ?? `${r.layer?.name || 'Feature'} #${r.id}` }
};

// Each data-heavy module opens on an Overview dashboard (charts and key numbers), then one dense
// table per record type (Samuel's review, Dec 18).
const dash = name => ({ key: 'overview', label: 'Overview', kind: 'dashboard', dash: name });

const TX = { key: 'transactions', label: 'Transactions', kind: 'table', entity: 'transaction', table: 'transactions',
  select: 'id,code,posted_on,merchant,description,amount_cents,pending,category:categories(name),account:accounts(name)',
  order: 'posted_on.desc,id.desc', filter: { removed_at: 'is.null' }, search: ['merchant', 'description'],
  filterBy: { key: 'account_id', label: 'Account', table: 'accounts', title: 'name' },
  columns: [T('posted_on', 'Date', 'date'), T('merchant', 'Merchant', 'text', { fallback: 'description' }), T('category.name', 'Category', 'ref'),
    T('account.name', 'Account', 'ref'), T('amount_cents', 'Amount', 'money'), T('pending', 'Pending', 'bool')] };

export const MODULES = [
  {
    // The map is the home screen: Otto opens here.
    key: 'map', label: 'Map', layers: ['track', 'visits', 'places'],
    pages: [
      { key: 'layers', label: 'Layers', kind: 'layers' }   // opens the Layers panel; the Work panel shows the module launcher
    ]
  },
  {
    key: 'money', label: 'Money', layers: ['spending'],
    pages: [
      dash('money'),
      TX,
      { key: 'accounts', label: 'Accounts', kind: 'accounts', tx: TX },
      // Pending Samuel's call (Dec 18): he leans toward dropping Recurring.
      { key: 'recurring', label: 'Recurring', kind: 'table', entity: 'recurring', table: 'v_recurring',
        select: 'id,code,kind,name,expected_cents,cadence,due_on,autopay,status,last_paid_on',
        order: 'due_on.asc.nullslast', filter: { archived_at: 'is.null' }, search: ['name'],
        columns: [T('name', 'Name'), T('kind', 'Kind', 'badge'), T('expected_cents', 'Amount', 'money'), T('cadence', 'Every'),
          T('due_on', 'Next', 'date'), T('last_paid_on', 'Last paid', 'date'), T('autopay', 'Autopay', 'bool')] }
    ]
  },
  {
    key: 'plan', label: 'Plan', layers: ['tasks', 'events'],
    pages: [
      { key: 'today', label: 'Today', kind: 'today' },
      { key: 'tasks', label: 'Tasks', kind: 'table', entity: 'task', table: 'tasks',
        select: 'id,code,title,status,priority,due_on,activity:activities(name),project:projects(title),place:places(name)',
        order: 'status.desc,due_on.asc.nullslast,priority.asc', filter: { archived_at: 'is.null' }, search: ['title', 'code'],
        filterBy: { key: 'status', label: 'Status', plural: 'statuses', values: ['open', 'done', 'cancelled'] },
        columns: [T('code', 'Code'), T('title', 'Task'), T('status', 'Status', 'badge'), T('priority', 'P', 'num'), T('due_on', 'Due', 'date'),
          T('project.title', 'Project', 'ref'), T('activity.name', 'Activity', 'ref'), T('place.name', 'Place', 'ref')] },
      { key: 'projects', label: 'Projects', kind: 'table', entity: 'project', table: 'projects',
        select: 'id,code,title,kind,status,target_date', order: 'status.asc,target_date.asc.nullslast',
        filter: { archived_at: 'is.null', parent_id: 'is.null' }, search: ['title', 'code'],
        columns: [T('code', 'Code'), T('title', 'Project'), T('kind', 'Kind', 'badge'), T('status', 'Status', 'badge'), T('target_date', 'Target', 'date')] },
      { key: 'subprojects', label: 'Sub-projects', kind: 'table', entity: 'project', table: 'projects',
        select: 'id,code,title,kind,status,target_date,parent:projects!parent_id(title)', order: 'status.asc,target_date.asc.nullslast',
        filter: { archived_at: 'is.null', parent_id: 'not.is.null' }, search: ['title', 'code'],
        columns: [T('code', 'Code'), T('title', 'Sub-project'), T('parent.title', 'Part of', 'ref'), T('status', 'Status', 'badge'), T('target_date', 'Target', 'date')] }
    ]
  },
  {
    key: 'health', label: 'Health', layers: ['workouts'],
    pages: [
      dash('health'),
      { key: 'food', label: 'Food', kind: 'table', entity: 'meal', table: 'meals',
        select: 'id,code,eaten_on,meal_type,kind,title,vendor,servings', order: 'eaten_on.desc,id.desc', search: ['title', 'vendor'],
        columns: [T('eaten_on', 'Day', 'date'), T('meal_type', 'Meal', 'badge'), T('title', 'What', 'text', { fallback: 'vendor' }), T('kind', 'Kind', 'badge'),
          T('vendor', 'Where'), T('servings', 'Servings', 'num')] },
      { key: 'sleep', label: 'Sleep', kind: 'table', table: 'sleep_nights', above: 'sleep',
        select: 'id,night_of,bedtime,wake_at,in_bed_min,asleep_min,deep_min,rem_min,core_min,awake_min', order: 'night_of.desc',
        columns: [T('night_of', 'Night of', 'date'), T('bedtime', 'Bed', 'time'), T('wake_at', 'Up', 'time'), T('asleep_min', 'Asleep', 'minutes'),
          T('in_bed_min', 'In bed', 'minutes'), T('deep_min', 'Deep', 'minutes'), T('rem_min', 'REM', 'minutes'), T('core_min', 'Core', 'minutes'),
          T('awake_min', 'Awake', 'minutes')] },
      { key: 'history', label: 'History', kind: 'table', entity: 'workout', table: 'workouts',
        select: 'id,code,activity_type,started_at,duration_s,active_kcal,distance_m,avg_hr_bpm,source', order: 'started_at.desc', search: ['activity_type'],
        columns: [T('started_at', 'When', 'datetime'), T('activity_type', 'Workout', 'badge'), T('duration_s', 'Time', 'seconds'),
          T('distance_m', 'Miles', 'miles'), T('active_kcal', 'kcal', 'num'), T('avg_hr_bpm', 'Avg HR', 'num'), T('source', 'Source')] },
      { key: 'daily', label: 'Daily', kind: 'table', table: 'daily_metrics',
        select: 'id,on_date,steps,active_kcal,distance_m,resting_hr_bpm,hrv_ms', order: 'on_date.desc',
        columns: [T('on_date', 'Day', 'date'), T('steps', 'Steps', 'num'), T('distance_m', 'Miles', 'miles'), T('active_kcal', 'Active kcal', 'num'),
          T('resting_hr_bpm', 'Resting HR', 'num'), T('hrv_ms', 'HRV ms', 'num')] }
    ]
  },
  {
    key: 'kitchen', label: 'Kitchen', layers: ['meals'],
    pages: [
      dash('kitchen'),
      { key: 'pantry', label: 'Pantry', kind: 'table', table: 'pantry_items',
        select: 'id,quantity,unit,storage,status,best_before,food:foods(name,emoji)', order: 'storage.asc',
        columns: [T('food.name', 'Food', 'ref'), T('quantity', 'Qty', 'num'), T('unit', 'Unit'), T('storage', 'Where', 'badge'),
          T('status', 'Status', 'badge'), T('best_before', 'Best before', 'date')] },
      { key: 'recipes', label: 'Recipes', kind: 'table', entity: 'recipe', table: 'recipes',
        select: 'id,code,name,emoji,cuisine,meal_type,servings,rating,last_made_on', order: 'name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'cuisine'],
        columns: [T('name', 'Recipe'), T('cuisine', 'Cuisine'), T('meal_type', 'Meal', 'badge'), T('servings', 'Serves', 'num'),
          T('rating', 'Rating', 'num'), T('last_made_on', 'Last made', 'date')] },
      { key: 'plans', label: 'Meal plans', kind: 'table', entity: 'meal_plan', table: 'meal_plans',
        select: 'id,code,starts_on,ends_on,budget_cents,status', order: 'starts_on.desc',
        columns: [T('code', 'Code'), T('starts_on', 'Starts', 'date'), T('ends_on', 'Ends', 'date'), T('budget_cents', 'Budget', 'money'), T('status', 'Status', 'badge')] },
      { key: 'shopping', label: 'Shopping', kind: 'table', table: 'shopping_list_items',
        select: 'id,label,quantity,unit,needed,est_price_cents,checked', order: 'checked.asc,label.asc', search: ['label'],
        columns: [T('label', 'Item'), T('quantity', 'Qty', 'num'), T('unit', 'Unit'), T('needed', 'For'), T('est_price_cents', 'Est.', 'money'), T('checked', 'Got it', 'bool')] },
      { key: 'foods', label: 'Foods', kind: 'table', entity: 'food', table: 'foods',
        select: 'id,code,name,emoji,store_section,purchase_unit,typical_price_cents,staple', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Food'), T('store_section', 'Aisle'), T('purchase_unit', 'Unit'), T('typical_price_cents', 'Price', 'money'), T('staple', 'Staple', 'bool')] }
    ]
  },
  {
    // ISO 55001-style hierarchy: Portfolio > Asset class (table asset_groups) > Asset group (table asset_types) > Asset (things).
    key: 'things', label: 'Assets', layers: ['things'],
    pages: [
      dash('assets'),
      { key: 'all', label: 'Assets', kind: 'table', entity: 'thing', table: 'v_assets',
        select: 'id,code,name,asset_group,asset_type,brand,model,status,estimated_value_cents,place_name',
        order: 'asset_group.asc,asset_type.asc,name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'brand', 'model', 'asset_type'],
        filterBy: { key: 'asset_group_id', label: 'Asset class', plural: 'asset classes', table: 'asset_groups', title: 'name' },
        columns: [T('code', 'Code'), T('name', 'Asset'), T('asset_group', 'Class', 'badge'), T('asset_type', 'Group'), T('brand', 'Brand'), T('model', 'Model'),
          T('place_name', 'Where'), T('estimated_value_cents', 'Value', 'money'), T('status', 'Status', 'badge')] },
      { key: 'groups', label: 'Asset groups', kind: 'table', entity: 'asset_type', table: 'asset_types',
        select: 'id,code,name,group:asset_groups(name)', order: 'sort.asc,name.asc', filter: { archived_at: 'is.null' }, search: ['name'],
        filterBy: { key: 'group_id', label: 'Asset class', plural: 'asset classes', table: 'asset_groups', title: 'name' },
        columns: [T('code', 'Code'), T('group.name', 'Asset class', 'ref'), T('name', 'Asset group')] },
      { key: 'classes', label: 'Asset classes', kind: 'table', entity: 'asset_class', table: 'asset_groups',
        select: 'id,code,name,portfolio:portfolios(name)', order: 'sort.asc,name.asc', filter: { archived_at: 'is.null' }, search: ['name'],
        columns: [T('code', 'Code'), T('portfolio.name', 'Portfolio', 'ref'), T('name', 'Asset class')] },
      { key: 'portfolios', label: 'Portfolios', kind: 'table', entity: 'portfolio', table: 'portfolios',
        select: 'id,code,name,description', order: 'sort.asc,name.asc', filter: { archived_at: 'is.null' }, search: ['name'],
        columns: [T('code', 'Code'), T('name', 'Portfolio'), T('description', 'About')] },
      { key: 'vehicle', label: 'Vehicle log', kind: 'table', entity: 'vehicle_log', table: 'vehicle_logs',
        select: 'id,code,on_date,kind,odometer_mi,cost_cents,shop,thing:things(name),transaction:transactions(amount_cents)', order: 'on_date.desc', search: ['shop', 'description'],
        columns: [T('on_date', 'Date', 'date'), T('thing.name', 'Vehicle', 'ref'), T('kind', 'Kind', 'badge'), T('odometer_mi', 'Odometer', 'num'),
          T('cost_cents', 'Cost', 'money', { fallback: 'transaction.amount_cents', negateFallback: true }), T('shop', 'Shop')] },
      { key: 'closet', label: 'Closet', kind: 'table', entity: 'thing', table: 'v_assets',
        select: 'id,code,name,asset_type,brand,color,garment:garments(laundry_status,last_worn_on,wears_since_wash)',
        order: 'name.asc', filter: { asset_group: 'eq.Clothing', archived_at: 'is.null' }, search: ['name', 'brand', 'asset_type'],
        columns: [T('name', 'Piece'), T('asset_type', 'Group'), T('brand', 'Brand'), T('color', 'Color'), T('garment.laundry_status', 'Laundry', 'ref'),
          T('garment.last_worn_on', 'Last worn', 'ref')] }
    ]
  },
  {
    // A contacts list first (Samuel's review): no dashboard.
    key: 'people', label: 'People', layers: ['people'],
    pages: [
      { key: 'people', label: 'Contacts', kind: 'table', entity: 'person', table: 'people', avatar: 'name',
        select: 'id,code,name,relationship,circle,phone,email,birthday,last_seen_on', order: 'name.asc', filter: { archived_at: 'is.null' },
        search: ['name', 'relationship', 'email', 'phone'],
        filterBy: { key: 'circle', label: 'Circle', plural: 'circles', values: ['family', 'partner', 'friend', 'work', 'other'] },
        columns: [T('name', 'Name'), T('relationship', 'Relationship'), T('circle', 'Circle', 'badge'), T('phone', 'Phone', 'tel'), T('email', 'Email', 'email'),
          T('birthday', 'Birthday', 'date'), T('last_seen_on', 'Last seen', 'date')] },
      { key: 'interactions', label: 'Interactions', kind: 'table', table: 'interactions',
        select: 'id,happened_on,kind,notes,person:people(name)', order: 'happened_on.desc',
        columns: [T('happened_on', 'Date', 'date'), T('person.name', 'Person', 'ref'), T('kind', 'Kind', 'badge'), T('notes', 'Notes')] },
      { key: 'gifts', label: 'Gifts', kind: 'table', entity: 'gift', table: 'gifts',
        select: 'id,code,title,direction,status,occasion,occasion_on,price_cents,person:people(name),transaction:transactions(amount_cents)', order: 'occasion_on.asc.nullslast', search: ['title'],
        columns: [T('title', 'Gift'), T('person.name', 'For', 'ref'), T('direction', 'Kind', 'badge'), T('occasion', 'Occasion'),
          T('price_cents', 'Price', 'money', { fallback: 'transaction.amount_cents', negateFallback: true }), T('status', 'Status', 'badge')] }
    ]
  },
  {
    key: 'docs', label: 'Docs',
    pages: [
      { key: 'documents', label: 'Documents', kind: 'table', entity: 'document', table: 'documents',
        select: 'id,code,name,kind,issuer,expires_on,tags', order: 'name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'issuer'],
        columns: [T('name', 'Document'), T('kind', 'Kind', 'badge'), T('issuer', 'Issuer'), T('expires_on', 'Expires', 'date')] }
    ]
  },
  {
    key: 'more', label: 'More', layers: ['trips', 'listings', 'flights'],
    pages: [
      { key: 'places', label: 'Places', kind: 'table', entity: 'place', table: 'places',
        select: 'id,code,name,kind,address,lat,lng,radius_m', order: 'name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'address'],
        columns: [T('code', 'Code'), T('name', 'Place'), T('kind', 'Kind', 'badge'), T('address', 'Address'), T('radius_m', 'Radius m', 'num')] },
      { key: 'visits', label: 'Visits', kind: 'table', entity: 'visit', table: 'visits',
        select: 'id,code,arrived_at,left_at,status,place_name,place:places(name)', order: 'arrived_at.desc',
        columns: [T('arrived_at', 'Arrived', 'datetime'), T('left_at', 'Left', 'datetime'), T('place.name', 'Place', 'ref', { fallback: 'place_name' }), T('status', 'Status', 'badge')] },
      { key: 'zones', label: 'Zones', kind: 'table', entity: 'zone', table: 'zones',
        select: 'id,code,name,kind,notes', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Zone'), T('kind', 'Kind', 'badge'), T('notes', 'Notes')] },
      { key: 'trips', label: 'Trips', kind: 'table', entity: 'trip', table: 'trips',
        select: 'id,code,name,destination,starts_on,ends_on,status,budget_cents', order: 'starts_on.desc.nullslast', search: ['name', 'destination'],
        columns: [T('name', 'Trip'), T('destination', 'Where'), T('starts_on', 'From', 'date'), T('ends_on', 'To', 'date'), T('status', 'Status', 'badge')] },
      { key: 'school', label: 'Courses', kind: 'table', entity: 'course', table: 'courses',
        select: 'id,code,school,course_number,title,term,credits,status,grade', order: 'term.desc.nullslast', search: ['title', 'course_number'],
        columns: [T('course_number', 'Course'), T('title', 'Title'), T('school', 'School'), T('term', 'Term'), T('credits', 'Cr', 'num'), T('status', 'Status', 'badge'), T('grade', 'Grade')] },
      { key: 'schools', label: 'Schools', kind: 'table', entity: 'enrollment', table: 'enrollments',
        select: 'id,code,school,status,starts_on,ends_on,credits_earned', order: 'starts_on.desc.nullsfirst', search: ['school'],
        columns: [T('school', 'School'), T('status', 'Status', 'badge'), T('starts_on', 'From', 'date'), T('ends_on', 'To', 'date'), T('credits_earned', 'Credits', 'num')] },
      { key: 'apartments', label: 'Apartments', kind: 'table', entity: 'listing', table: 'listings',
        select: 'id,code,title,address,rent_cents,beds,baths,status,available_on', order: 'rent_cents.asc', filter: { archived_at: 'is.null' }, search: ['title', 'address'],
        columns: [T('title', 'Listing'), T('address', 'Address'), T('rent_cents', 'Rent', 'money'), T('beds', 'Beds', 'num'), T('baths', 'Baths', 'num'), T('status', 'Status', 'badge')] },
      { key: 'drone', label: 'Drone', kind: 'table', entity: 'flight', table: 'flights',
        select: 'id,code,flown_on,location_name,purpose,duration_min,client:people(name)', order: 'flown_on.desc', search: ['location_name', 'purpose'],
        columns: [T('flown_on', 'Date', 'date'), T('location_name', 'Where'), T('client.name', 'Client', 'ref'), T('purpose', 'Purpose'), T('duration_min', 'Min', 'num')] },
      { key: 'invoices', label: 'Invoices', kind: 'table', entity: 'invoice', table: 'invoices',
        select: 'id,code,number,issued_on,due_on,amount_cents,status,client:people(name)', order: 'issued_on.desc',
        columns: [T('number', 'No.'), T('client.name', 'Client', 'ref'), T('issued_on', 'Issued', 'date'), T('amount_cents', 'Amount', 'money'), T('status', 'Status', 'badge')] }
    ]
  },
  {
    // Administration (like OpenGov's asset administration; one user, so no users or roles).
    key: 'admin', label: 'Admin',
    pages: [
      { key: 'overview', label: 'Overview', kind: 'admin', view: 'overview' },
      { key: 'import', label: 'Import', kind: 'admin', view: 'import' },
      { key: 'asset-types', label: 'Asset groups', kind: 'admin', view: 'library', library: 'asset' },
      { key: 'activities', label: 'Activities', kind: 'admin', view: 'library', library: 'activity' },
      { key: 'layers', label: 'Map layers', kind: 'table', entity: 'custom_layer', table: 'custom_layers',
        select: 'id,code,name,group_name,geometry_type,created_at', order: 'sort.asc,name.asc', search: ['name'],
        columns: [T('name', 'Layer'), T('geometry_type', 'Geometry', 'badge'), T('group_name', 'Group'), T('created_at', 'Added', 'datetime')] },
      { key: 'models', label: '3D models', kind: 'table', entity: 'model', table: 'models',
        select: 'id,code,name,file_bytes,created_at,thing:things(name),place:places(name)', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Model'), T('thing.name', 'Asset', 'ref', { fallback: 'place.name' }), T('file_bytes', 'Bytes', 'num'), T('created_at', 'Added', 'datetime')] },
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
