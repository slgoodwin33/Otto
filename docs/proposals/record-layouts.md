# Record layouts: one layout per asset type and per activity (proposal, Dec 25)

Samuel, Dec 25: "every asset should have an asset type, and its asset type should be tied to the layout, so every vehicle has the same layout. Same idea for tasks: an activity for each task, and the layout tied to the activity, so every oil change has the same layout." And: the Jetta showing "2.0L" as its model "makes me trust things less".

**Status:** part 1 live in next-2026-12-25.3. **A–G approved by Samuel (Dec 26) and done in next-2026-12-26.2** (migration `20261226100000_record_layouts`; E set 187 tasks to General, logged in change_log). Admin › Layouts edits them. Still waiting on him: H (a type for AS-00052), I (the `block_writes` trigger), J (the old `vehicles` table). Not built yet: Tire pressure check writing `vehicle_tire_readings`, and the Vehicle layout's Service section.

Borrowed:
- Snipe-IT: custom fieldsets attached to an asset model / category, so every asset of a kind has the same fields.
- Salesforce / ServiceNow: page layouts chosen by record type.
- IBM Maximo: job plans per work type, where a work order of a type carries that type's fields.
- LubeLogger: the open-source car maintenance log, for what an oil change records.

## 1. Live now: the vehicle layout (no database change)

An asset of class Vehicle now opens with every spec, grouped, with labels and units:
Identity · Registration and odometer · Inspection · Engine · Drivetrain · Fuel · Fluids · Tires and wheels · Dimensions · Capacity · Service intervals · Equipment · Recalls to check · Where these specs came from.

- Every field shows even when it's empty ("—"), so gaps are visible.
- Anything stored that no field names shows under **Other specs**, so nothing is hidden.
- Each section has **Edit**. Saving writes only the changed values, each to the place it lives: `asset_vehicles` columns, keys inside `asset_vehicles.specs`, or `assets.color`.
- **Make, model and year are read from one place: `asset_vehicles`.** The duplicate Brand / Model rows no longer show for vehicles.

The layout is data, in `next/js/layouts.js`. The renderer is `next/js/ui/layout-view.js`, which knows nothing about vehicles.

## 2. The layout format (shared by asset types and activities)

```js
{ title: 'Vehicle',
  sections: [ { title: 'Engine', fields: [
    { path: 'vehicle.specs.engine.horsepower', label: 'Horsepower', type: 'int', unit: 'hp' },
    { path: 'vehicle.make', label: 'Make' } ] } ] }
```

- `path`: where the value lives: `<source>.<column>[.<json key>…]`.
  - Sources for assets: `asset` (assets), `vehicle` / `electronics` / `instrument` / `clothing` (the class's side table).
  - Sources for tasks: `task` (todos), `asset` / `vehicle` (the task's linked asset), `service` (its `vehicle_services` row).
- `type`: text · int · num · year · date · bool · money (cents) · choice (`values`) · list · records (`cols`).
- `unit`, `digits`, `required`, `hint`.

**Inheritance.** An asset type uses its class's layout. A type can add or replace sections by title, so all 67 clothing types share one layout and "Running shoes" adds a Mileage field. Same for activities: an activity's layout plus, when the task has a vehicle, a read-only "From the car" section (e.g. the oil spec and capacity for an oil change).

## 3. Database changes to approve (all additive: nothing dropped, renamed or deleted)

| # | Change | Why |
|---|---|---|
| A | `asset_classes.layout jsonb`, `asset_types.layout jsonb` (override), `activities.layout jsonb` | Layouts become data in the database, editable in Admin, not code |
| B | Seed the starter layouts below into A | Every class has a layout on day one |
| C | Seed starter activities (below), each with `default_every_months / _miles` where it applies | Activities table is empty today |
| D | `todos.details jsonb` | An activity's own fields (odometer, oil type, quarts…) need a home on the task |
| E | Set `activity_id` = General on the to-dos that have none (185, all of them), only after C | "Every task has an activity". It's an update, not a delete, and can be undone (the change log keeps the old value: null) |
| F | Completing a vehicle activity (oil change, rotation, repair) writes a `vehicle_services` row from the task's fields | One service history, not two |
| G | A trigger that copies `asset_vehicles.make / model` → `assets.brand / model` (one way) | Lists, search and the map keep the right name, while the fact lives in one place |
| H | Asset **AS-00052** has no type. Samuel picks one | Every asset has a type |

Two things that **need Samuel's explicit OK because they remove something**:
- **I.** `asset_vehicles` still has a `block_writes` trigger from when it was marked deprecated. It is canonical again (data_registry, Dec 19), but the trigger still **refuses new rows**, so a newly added car can't get its vehicle record. The fix is to remove that trigger. Nothing else changes.
- **J.** The old `vehicles` table (deprecated Dec 19, the Jetta's copy kept in step by `bridge_vehicles`) is a third place holding make / model. Retiring it would stop the copying. Not now: only when he says so.

**Why "2.0L" happened:** `assets.model` held "2.0L" from before Dec 20, when the change log starts. It was typed or imported separately from `asset_vehicles.model` ("Jetta"), and nothing compared the two. The panel showed `assets.model`. Now the panel reads `asset_vehicles` (part 1), and G keeps `assets` a copy rather than a second source.

## 4. Starter layouts

**Vehicle** (live): as in part 1. Also proposed: a **Service** section pulling the latest `vehicle_services` per kind (last oil change: date, odometer, next due).

**Electronics** (`asset_electronics`): Identity (brand, model, model number, color, manufactured year) · Serial and service (serial number, express service code, warranty expires) · Specs (storage capacity, then `specs` grouped like the car's) · Purchase (bought, price, value, condition).

**Musical instrument** (`asset_instruments`): Identity (brand, model, color, body wood) · Serial (serial number) · Purchase (bought, price, value, condition) · Setup (string gauge, tuning, last setup, as new keys in `assets.attributes`).

**Clothing** (`asset_clothing`): Identity (brand, product title, color, secondary color, pattern) · Fit (size, fit, sleeve length, neckline, material) · Wear (season(s), warmth, formality, favorite) · Care (care, laundry status, wears before wash, wears since wash, last worn) · Value (store, retail price, estimated value and basis, product link).

**General** (Accessory, Jewelry, Furniture, Sporting Goods): Identity (brand, model, color, condition) · Purchase (bought, price, estimated value) · Where (location, note) · the type's own fields (`asset_types.field_defs`).

## 5. Starter activities (each with a layout)

| Activity | Its fields | Every |
|---|---|---|
| General | due, notes (the task as today) | – |
| Oil change | date, odometer, oil type and weight, quarts, filter, cost, shop; from the car: oil spec, capacity | the car's interval (Jeep: 10,000 mi / 12 months) |
| Tire rotation | date, odometer, pressures set (front / rear psi), shop, cost | with each oil change |
| Tire pressure check | four pressures (writes `vehicle_tire_readings`) | 1 month |
| State inspection | date, state, sticker expires, odometer, passed, cost | 12 months |
| Registration renewal | date, state, plate, expires, cost | 12 or 24 months |
| Repair | date, odometer, what, parts, cost, shop, warranty | – |
| Errand · Appointment · School assignment · Bill payment | a small set each (place / time / course and due / amount) | – |

To-dos that fit none of these start as **General**. Samuel can change a task's activity, and its layout follows.

## 6. Order of work once approved

1. Apply A–D, G (one migration), then seed B–C.
2. Move `layouts.js` into the database: the renderer reads `asset_types.layout ?? asset_classes.layout`. Add Admin › Layouts to edit them.
3. Task panel: activity picker, the activity's layout, E (General backfill), F (service rows).
4. I and J only on their own explicit OK.
