// The app's structure in one place. Every module tab has an Overview page first, then one page
// per table (TD-00183). Table pages declare what to load; the UI is generated from this.
//
// Column types: text · date · datetime · money · num · bool · badge · ref (dotted path into an embed)

const T = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

// Every record type the app can open in the side panel. `entity` values match the
// public.entity_type enum in the database.
export const ENTITIES = {
  place:       { table: 'places',        title: 'name',  module: 'places',  page: 'places' },
  zone:        { table: 'zones',         title: 'name',  module: 'places',  page: 'zones' },
  visit:       { table: 'visits',        title: 'place_name', module: 'places', page: 'visits', select: '*,place:places(name)' },
  account:     { table: 'v_accounts',    title: 'name',  module: 'money',   page: 'accounts' },
  transaction: { table: 'transactions',  title: 'merchant', module: 'money', page: 'transactions', select: '*,category:categories(name),account:accounts(name),place:places(name)' },
  recurring:   { table: 'v_recurring',   title: 'name',  module: 'money',   page: 'recurring' },
  receipt:     { table: 'v_receipts',    title: 'merchant', module: 'money', page: 'receipts' },
  goal:        { table: 'v_goals',       title: 'name',  module: 'money',   page: 'goals' },
  budget_period: { table: 'budget_periods', title: 'code', module: 'money', page: 'budget' },
  invoice:     { table: 'invoices',      title: 'number', module: 'more',   page: 'invoices' },
  task:        { table: 'tasks',         title: 'title', module: 'plan',    page: 'tasks', layoutFrom: 'activity', valuesIn: 'fields',
                 select: '*,activity:activities(name,layout,area:life_areas(name)),project:projects(title),place:places(name),thing:things(name)' },
  activity:    { table: 'activities',    title: 'name',  module: 'plan',    page: 'activities', linkable: false, showsLayout: true,
                 select: '*,area:life_areas(name),asset_type:asset_types(name)' },
  project:     { table: 'projects',      title: 'title', module: 'plan',    page: 'projects' },
  event:       { table: 'events',        title: 'title', module: 'plan',    page: 'calendar' },
  idea:        { table: 'ideas',         title: 'title', module: 'plan',    page: 'ideas' },
  workout:     { table: 'workouts',      title: 'activity_type', module: 'body', page: 'workouts', select: 'id,code,activity_type,started_at,ended_at,duration_s,active_kcal,distance_m,avg_hr_bpm,source,notes,created_at,updated_at' },
  checkin:     { table: 'checkins',      title: 'on_date', module: 'body',  page: 'checkins' },
  food:        { table: 'foods',         title: 'name',  module: 'kitchen', page: 'foods' },
  recipe:      { table: 'recipes',       title: 'name',  module: 'kitchen', page: 'recipes' },
  meal:        { table: 'meals',         title: 'title', module: 'kitchen', page: 'meals' },
  meal_plan:   { table: 'meal_plans',    title: 'code',  module: 'kitchen', page: 'plans' },
  thing:       { table: 'things',        title: 'name',  module: 'things',  page: 'all', layoutFrom: 'asset_type', valuesIn: 'attributes',
                 select: '*,asset_type:asset_types(name,layout,group:asset_groups(name)),place:places(name),vehicle:vehicles(*),garment:garments(*)' },
  asset_type:  { table: 'asset_types',   title: 'name',  module: 'things',  page: 'types', linkable: false, showsLayout: true,
                 select: '*,group:asset_groups(name)' },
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

const overview = { key: 'overview', label: 'Overview', kind: 'overview' };

export const MODULES = [
  {
    key: 'map', label: 'Map', layers: ['track', 'visits', 'places'],
    pages: [
      { key: 'layers', label: 'Layers', kind: 'layers' },
      { key: 'today', label: 'Day', kind: 'day' }
    ]
  },
  {
    key: 'money', label: 'Money', layers: ['spending'],
    pages: [
      overview,
      { key: 'transactions', label: 'Transactions', kind: 'table', entity: 'transaction', table: 'transactions',
        select: 'id,code,posted_on,merchant,description,amount_cents,pending,category:categories(name),account:accounts(name)',
        order: 'posted_on.desc,id.desc', filter: { removed_at: 'is.null' }, search: ['merchant', 'description'],
        filterBy: { key: 'account_id', label: 'Account', table: 'accounts', title: 'name' },
        columns: [T('posted_on', 'Date', 'date'), T('merchant', 'Merchant', 'text', { fallback: 'description' }), T('category.name', 'Category', 'ref'),
          T('account.name', 'Account', 'ref'), T('amount_cents', 'Amount', 'money'), T('pending', 'Pending', 'bool')] },
      { key: 'accounts', label: 'Accounts', kind: 'table', entity: 'account', table: 'v_accounts',
        select: 'id,code,name,institution,type,mask,balance_cents,available_cents,balance_at,status',
        order: 'type.asc,name.asc', search: ['name', 'institution'],
        columns: [T('name', 'Account'), T('institution', 'Institution'), T('type', 'Type', 'badge'), T('mask', '••'),
          T('balance_cents', 'Balance', 'money'), T('balance_at', 'Updated', 'datetime')] },
      { key: 'budget', label: 'Budget', kind: 'table', entity: 'budget_period', table: 'v_budget_progress',
        select: 'period_id,period_code,starts_on,ends_on,category,planned_cents,carried_in_cents,spent_cents,remaining_cents',
        order: 'starts_on.desc,category.asc', idKey: 'period_id', search: ['category'],
        columns: [T('starts_on', 'Week of', 'date'), T('category', 'Category'), T('planned_cents', 'Planned', 'money'),
          T('carried_in_cents', 'Carried in', 'money'), T('spent_cents', 'Spent', 'money'), T('remaining_cents', 'Left', 'money')] },
      { key: 'recurring', label: 'Recurring', kind: 'table', entity: 'recurring', table: 'v_recurring',
        select: 'id,code,kind,name,expected_cents,cadence,due_on,autopay,status,last_paid_on',
        order: 'due_on.asc.nullslast', filter: { archived_at: 'is.null' }, search: ['name'],
        columns: [T('name', 'Name'), T('kind', 'Kind', 'badge'), T('expected_cents', 'Amount', 'money'), T('cadence', 'Every'),
          T('due_on', 'Next', 'date'), T('last_paid_on', 'Last paid', 'date'), T('autopay', 'Autopay', 'bool')] },
      { key: 'receipts', label: 'Receipts', kind: 'table', entity: 'receipt', table: 'v_receipts',
        select: 'id,code,purchased_on,merchant,kind,amount_cents,transaction_id', order: 'purchased_on.desc', search: ['merchant'],
        columns: [T('purchased_on', 'Date', 'date'), T('merchant', 'Store'), T('kind', 'Kind', 'badge'), T('amount_cents', 'Total', 'money')] },
      { key: 'goals', label: 'Goals', kind: 'table', entity: 'goal', table: 'v_goals',
        select: 'id,code,name,kind,unit,target_value,progress,target_date,status', order: 'priority.asc,target_date.asc', search: ['name'],
        columns: [T('name', 'Goal'), T('kind', 'Kind', 'badge'), T('progress', 'Now', 'num'), T('target_value', 'Target', 'num'),
          T('target_date', 'By', 'date'), T('status', 'Status', 'badge')] }
    ]
  },
  {
    key: 'plan', label: 'Plan', layers: ['tasks', 'events'],
    pages: [
      overview,
      { key: 'tasks', label: 'Tasks', kind: 'table', entity: 'task', table: 'tasks',
        select: 'id,code,title,status,priority,due_on,scheduled_start,activity:activities(name),project:projects(title),place:places(name)',
        order: 'status.desc,due_on.asc.nullslast,priority.asc', filter: { archived_at: 'is.null' }, search: ['title', 'code'],
        filterBy: { key: 'activity_id', label: 'Activity', table: 'activities', title: 'name' },
        columns: [T('code', 'Code'), T('title', 'Task'), T('activity.name', 'Activity', 'ref'), T('status', 'Status', 'badge'), T('priority', 'P', 'num'),
          T('due_on', 'Due', 'date'), T('project.title', 'Project', 'ref'), T('place.name', 'Place', 'ref')] },
      { key: 'activities', label: 'Activities', kind: 'table', entity: 'activity', table: 'activities',
        select: 'id,code,name,description,area:life_areas(name),asset_type:asset_types(name)',
        order: 'sort.asc,name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'description'],
        filterBy: { key: 'area_id', label: 'Area', table: 'life_areas', title: 'name' },
        columns: [T('name', 'Activity'), T('area.name', 'Area', 'ref'), T('asset_type.name', 'Done on', 'ref'), T('description', 'About')] },
      { key: 'projects', label: 'Projects', kind: 'table', entity: 'project', table: 'projects',
        select: 'id,code,title,kind,status,target_date', order: 'status.asc,target_date.asc.nullslast', filter: { archived_at: 'is.null' }, search: ['title', 'code'],
        columns: [T('code', 'Code'), T('title', 'Project'), T('kind', 'Kind', 'badge'), T('status', 'Status', 'badge'), T('target_date', 'Target', 'date')] },
      { key: 'calendar', label: 'Calendar', kind: 'table', entity: 'event', table: 'events',
        select: 'id,code,title,starts_at,ends_at,all_day,location_text,calendar:calendars(name)', order: 'starts_at.desc', search: ['title', 'location_text'],
        columns: [T('starts_at', 'Starts', 'datetime'), T('title', 'Event'), T('calendar.name', 'Calendar', 'ref'), T('location_text', 'Where')] },
      { key: 'ideas', label: 'Ideas', kind: 'table', entity: 'idea', table: 'ideas',
        select: 'id,code,title,status,had_on,score_fit,score_money', order: 'had_on.desc.nullslast', search: ['title'],
        columns: [T('code', 'Code'), T('title', 'Idea'), T('status', 'Status', 'badge'), T('had_on', 'Had', 'date')] }
    ]
  },
  {
    key: 'body', label: 'Body', layers: ['workouts'],
    pages: [
      overview,
      { key: 'daily', label: 'Daily', kind: 'table', table: 'daily_metrics',
        select: 'id,on_date,steps,active_kcal,distance_m,resting_hr_bpm,hrv_ms', order: 'on_date.desc',
        columns: [T('on_date', 'Day', 'date'), T('steps', 'Steps', 'num'), T('active_kcal', 'Active kcal', 'num'),
          T('distance_m', 'Distance m', 'num'), T('resting_hr_bpm', 'Resting HR', 'num'), T('hrv_ms', 'HRV', 'num')] },
      { key: 'workouts', label: 'Workouts', kind: 'table', entity: 'workout', table: 'workouts',
        select: 'id,code,activity_type,started_at,duration_s,active_kcal,distance_m,avg_hr_bpm', order: 'started_at.desc', search: ['activity_type'],
        columns: [T('started_at', 'When', 'datetime'), T('activity_type', 'Activity', 'badge'), T('duration_s', 'Seconds', 'num'),
          T('active_kcal', 'kcal', 'num'), T('distance_m', 'Metres', 'num'), T('avg_hr_bpm', 'Avg HR', 'num')] },
      { key: 'sleep', label: 'Sleep', kind: 'table', table: 'sleep_nights',
        select: 'id,night_of,bedtime,wake_at,asleep_min,deep_min,rem_min', order: 'night_of.desc',
        columns: [T('night_of', 'Night of', 'date'), T('bedtime', 'Bed', 'datetime'), T('wake_at', 'Up', 'datetime'),
          T('asleep_min', 'Asleep min', 'num'), T('deep_min', 'Deep', 'num'), T('rem_min', 'REM', 'num')] },
      { key: 'checkins', label: 'Check-ins', kind: 'table', entity: 'checkin', table: 'checkins',
        select: 'id,on_date,mood,energy,highlight', order: 'on_date.desc', search: ['highlight'],
        columns: [T('on_date', 'Day', 'date'), T('mood', 'Mood', 'num'), T('energy', 'Energy', 'num'), T('highlight', 'Highlight')] }
    ]
  },
  {
    key: 'kitchen', label: 'Kitchen', layers: ['meals'],
    pages: [
      overview,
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
      { key: 'meals', label: 'Meals', kind: 'table', entity: 'meal', table: 'meals',
        select: 'id,code,eaten_on,meal_type,kind,title,vendor', order: 'eaten_on.desc', search: ['title', 'vendor'],
        columns: [T('eaten_on', 'Day', 'date'), T('meal_type', 'Meal', 'badge'), T('title', 'What', 'text', { fallback: 'vendor' }), T('kind', 'Kind', 'badge')] },
      { key: 'shopping', label: 'Shopping', kind: 'table', table: 'shopping_list_items',
        select: 'id,label,quantity,unit,needed,est_price_cents,checked', order: 'checked.asc,label.asc', search: ['label'],
        columns: [T('label', 'Item'), T('quantity', 'Qty', 'num'), T('unit', 'Unit'), T('needed', 'For'), T('est_price_cents', 'Est.', 'money'), T('checked', 'Got it', 'bool')] },
      { key: 'foods', label: 'Foods', kind: 'table', entity: 'food', table: 'foods',
        select: 'id,code,name,emoji,store_section,purchase_unit,typical_price_cents,staple', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Food'), T('store_section', 'Aisle'), T('purchase_unit', 'Unit'), T('typical_price_cents', 'Price', 'money'), T('staple', 'Staple', 'bool')] }
    ]
  },
  {
    key: 'things', label: 'Assets', layers: ['things'],
    pages: [
      overview,
      { key: 'all', label: 'All assets', kind: 'table', entity: 'thing', table: 'v_assets',
        select: 'id,code,name,asset_group,asset_type,brand,model,status,estimated_value_cents,place_name',
        order: 'asset_group.asc,asset_type.asc,name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'brand', 'model', 'asset_type'],
        filterBy: { key: 'asset_group_id', label: 'Asset group', table: 'asset_groups', title: 'name' },
        columns: [T('name', 'Asset'), T('asset_group', 'Group', 'badge'), T('asset_type', 'Type'), T('brand', 'Brand'), T('model', 'Model'),
          T('place_name', 'Where'), T('estimated_value_cents', 'Value', 'money'), T('status', 'Status', 'badge')] },
      { key: 'types', label: 'Groups & types', kind: 'table', entity: 'asset_type', table: 'asset_types',
        select: 'id,code,name,group:asset_groups(name)', order: 'sort.asc,name.asc', filter: { archived_at: 'is.null' }, search: ['name'],
        filterBy: { key: 'group_id', label: 'Asset group', table: 'asset_groups', title: 'name' },
        columns: [T('group.name', 'Group', 'ref'), T('name', 'Asset type'), T('code', 'Code')] },
      { key: 'vehicle', label: 'Vehicle log', kind: 'table', entity: 'vehicle_log', table: 'vehicle_logs',
        select: 'id,code,on_date,kind,odometer_mi,cost_cents,shop,thing:things(name),transaction:transactions(amount_cents)', order: 'on_date.desc', search: ['shop', 'description'],
        columns: [T('on_date', 'Date', 'date'), T('thing.name', 'Vehicle', 'ref'), T('kind', 'Kind', 'badge'), T('odometer_mi', 'Odometer', 'num'),
          T('cost_cents', 'Cost', 'money', { fallback: 'transaction.amount_cents', negateFallback: true }), T('shop', 'Shop')] },
      { key: 'closet', label: 'Closet', kind: 'table', entity: 'thing', table: 'v_assets',
        select: 'id,code,name,asset_type,brand,color,garment:garments(laundry_status,last_worn_on,wears_since_wash)',
        order: 'name.asc', filter: { asset_group: 'eq.Clothing', archived_at: 'is.null' }, search: ['name', 'brand', 'asset_type'],
        columns: [T('name', 'Piece'), T('asset_type', 'Type'), T('brand', 'Brand'), T('color', 'Color'), T('garment.laundry_status', 'Laundry', 'ref'),
          T('garment.last_worn_on', 'Last worn', 'ref')] }
    ]
  },
  {
    key: 'people', label: 'People', layers: ['people'],
    pages: [
      overview,
      { key: 'people', label: 'People', kind: 'table', entity: 'person', table: 'people',
        select: 'id,code,name,relationship,circle,birthday,last_seen_on,place:places(name)', order: 'name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'relationship'],
        columns: [T('name', 'Name'), T('relationship', 'Who'), T('circle', 'Circle', 'badge'), T('birthday', 'Birthday', 'date'),
          T('last_seen_on', 'Last seen', 'date'), T('place.name', 'Place', 'ref')] },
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
    key: 'places', label: 'Places', layers: ['places', 'zones', 'visits'],
    pages: [
      overview,
      { key: 'places', label: 'Places', kind: 'table', entity: 'place', table: 'places',
        select: 'id,code,name,kind,address,lat,lng,radius_m', order: 'name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'address'],
        columns: [T('name', 'Place'), T('kind', 'Kind', 'badge'), T('address', 'Address'), T('radius_m', 'Radius m', 'num')] },
      { key: 'visits', label: 'Visits', kind: 'table', entity: 'visit', table: 'visits',
        select: 'id,code,arrived_at,left_at,status,place_name,place:places(name)', order: 'arrived_at.desc',
        columns: [T('arrived_at', 'Arrived', 'datetime'), T('left_at', 'Left', 'datetime'), T('place.name', 'Place', 'ref', { fallback: 'place_name' }), T('status', 'Status', 'badge')] },
      { key: 'zones', label: 'Zones', kind: 'table', entity: 'zone', table: 'zones',
        select: 'id,code,name,kind,notes', order: 'name.asc', search: ['name'],
        columns: [T('name', 'Zone'), T('kind', 'Kind', 'badge'), T('notes', 'Notes')] }
    ]
  },
  {
    key: 'docs', label: 'Docs',
    pages: [
      overview,
      { key: 'documents', label: 'Documents', kind: 'table', entity: 'document', table: 'documents',
        select: 'id,code,name,kind,issuer,expires_on,tags', order: 'name.asc', filter: { archived_at: 'is.null' }, search: ['name', 'issuer'],
        columns: [T('name', 'Document'), T('kind', 'Kind', 'badge'), T('issuer', 'Issuer'), T('expires_on', 'Expires', 'date')] }
    ]
  },
  {
    key: 'more', label: 'More', layers: ['trips', 'listings', 'flights'],
    pages: [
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
      { key: 'asset-types', label: 'Asset types', kind: 'admin', view: 'library', library: 'asset' },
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
