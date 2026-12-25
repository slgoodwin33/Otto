// Record layouts (Samuel, Dec 25): the record panel's Details are drawn from a layout, so every record of a kind looks the same
// ("every vehicle has the same layout"). One format for assets (by asset class, later per asset type) and, once approved,
// for tasks (by activity). One renderer reads it (js/ui/layout-view.js): a new layout is data, not code.
//
// A layout = { title, sections: [{ title, fields: [field] }] }
// A field  = { path, label, type?, unit?, cols? }
//   path:  where the value lives: '<source>.<column>' or '<source>.<column>.<key>…' for JSON (e.g. 'vehicle.specs.engine.horsepower')
//          sources: asset = the assets row, vehicle = its asset_vehicles row
//   type:  text (default) · int · num · year (no thousands comma) · date · bool · list (strings, one per line) · records (rows of `cols`)
//   unit:  shown after the value ("hp", "in", "gal"); digits: decimals always shown (2.0 L)
// Every field shows even when it is empty, so gaps are visible. Anything stored that no field names shows under "Other specs".
//
// For now the layouts live here; the plan (docs/proposals/record-layouts.md) moves them into the database once Samuel approves.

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

// The layout for an asset class (later: an asset type's own layout, falling back to its class).
export const CLASS_LAYOUTS = { Vehicle: VEHICLE_LAYOUT };
export const layoutForAsset = row => CLASS_LAYOUTS[row?.asset_class] || null;
