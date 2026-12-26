// What the reader's field names mean in OTTO. TO CHANGE A NAME: add it to a list below, or, with no deploy, put it in that
// reader's vehicle_feeds.field_map. Names and units are from the WiCAN firmware (main/obd2_standard_pids.h: two hex digits,
// a dash, a name) and its vehicle profiles (.vehicle_profiles/params.json). Case and punctuation don't matter.
// A field not listed is still kept, under the reader's own name, so nothing the car sends is lost from view.

type Field = { from: string[]; min: number; max: number };
export const FIELDS: Record<string, Field> = {
  speed_kmh:    { from: ["0D-VehicleSpeed", "SPEED"], min: 0, max: 254 },
  rpm:          { from: ["0C-EngineRPM", "ENGINE_RPM"], min: 0, max: 12000 },
  throttle_pct: { from: ["11-ThrottlePosition", "THROTTLE"], min: 0, max: 100 },
  load_pct:     { from: ["04-CalcEngineLoad", "ENGINE_LOAD"], min: 0, max: 100 },
  coolant_c:    { from: ["05-EngineCoolantTemp", "COOLANT_TMP"], min: -39.9, max: 200 },
  intake_c:     { from: ["0F-IntakeAirTemperature", "INTAKE_AIR_TMP"], min: -39.9, max: 200 },
  ambient_c:    { from: ["46-AmbientAirTemp", "OUTSIDE_TEMPERATURE"], min: -39.9, max: 70 },
  oil_c:        { from: ["5C-EngineOilTemp", "ENGINE_OIL_TEMP"], min: -39.9, max: 200 },
  trans_c:      { from: ["TRAN_F_TEMP", "PCM_Transmission_Temp"], min: -39.9, max: 200 },
  fuel_pct:     { from: ["2F-FuelTankLevel", "FUEL"], min: 0, max: 100 },
  battery_v:    { from: ["42-ControlModuleVolt", "LV_V"], min: 5, max: 20 },
  odometer_km:  { from: ["A6-Odometer", "ODOMETER", "ODOMETER_MI"], min: 1, max: 2000000 },
  tire_fl_psi:  { from: ["TYRE_P_FL"], min: 1, max: 120 },
  tire_fr_psi:  { from: ["TYRE_P_FR"], min: 1, max: 120 },
  tire_rl_psi:  { from: ["TYRE_P_RL"], min: 1, max: 120 },
  tire_rr_psi:  { from: ["TYRE_P_RR"], min: 1, max: 120 },
  mil_on:       { from: ["MIL_ON"], min: 0, max: 1 },
  dtc_count:    { from: ["DTC_COUNT"], min: 0, max: 127 },
};
// Outside min..max is not a reading. It is how a missing sensor shows up: raw 0 is -40 °C, raw FF is 215 °C or 255 km/h.

// Check engine: one packed number. Its top byte is the light (highest bit) and how many codes are stored.
const MONITOR = ["01-MonitorStatus"];
const UNITS: Record<string, string> = { ODOMETER_MI: "mi" };   // where a name's unit isn't OTTO's

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const byName = new Map<string, { field: string; rank: number }>();
for (const [field, f] of Object.entries(FIELDS)) f.from.forEach((n, rank) => byName.set(norm(n), { field, rank }));
const monitor = new Set(MONITOR.map(norm)), units = new Map(Object.entries(UNITS).map(([n, u]) => [norm(n), u]));

function convert(field: string, v: number, unit: string): number {
  const u = unit.toLowerCase().replace(/[^a-z/]/g, "");
  if (field === "speed_kmh" && /^(mph|mi\/h)$/.test(u)) return v * 1.609344;
  if (field === "odometer_km" && /^(mi|miles?)$/.test(u)) return v * 1.609344;
  if (field.endsWith("_c") && /^(f|degf)$/.test(u)) return (v - 32) / 1.8;
  if (field.endsWith("_psi") && u === "kpa") return v * 0.1450377;
  if (field.endsWith("_psi") && u === "bar") return v * 14.50377;
  return v;
}

export type FieldMap = Record<string, string | null | { field?: string; unit?: string }>;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// autopid_data → { readings: OTTO's names and units, extra: everything else that is a plain value }
export function readPost(data: unknown, map: FieldMap = {}, announced: Record<string, string> = {}) {
  const readings: Record<string, number | boolean> = {}, extra: Record<string, number | string> = {}, rank: Record<string, number> = {};
  const mine = new Map(Object.entries(isObject(map) ? map : {}).map(([k, v]) => [norm(k), v]));
  const said = new Map(Object.entries(isObject(announced) ? announced : {}).map(([k, v]) => [norm(k), String(v)]));
  for (const [name, raw] of Object.entries(isObject(data) ? data : {}).slice(0, 200)) {
    if (name === "timestamp" || name.length > 64) continue;   // the time it was sent, not a reading
    const key = norm(name), v = raw === "on" ? 1 : raw === "off" ? 0 : raw;
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    if (mine.has(key) && mine.get(key) === null) continue;
    if (monitor.has(key) && !mine.has(key)) {
      const top = Math.floor(v / 0x1000000);
      if (top >= 0 && top <= 255) { readings.mil_on = top >= 128; readings.dtc_count = top % 128; }
      continue;
    }
    const own = mine.get(key), field = own === undefined || own === null ? byName.get(key)?.field : typeof own === "string" ? own : own.field;
    if (!field || !Object.hasOwn(FIELDS, field)) { if (Object.keys(extra).length < 100) extra[name] = raw as number | string; continue; }
    const r = own ? -1 : byName.get(key)!.rank;   // his own mapping first, then the car's standard reading, then a profile's
    if (field in rank && rank[field] <= r) continue;
    const unit = (isObject(own) ? own.unit as string | undefined : undefined) ?? said.get(key) ?? units.get(key) ?? "";
    const x = convert(field, v, unit), f = FIELDS[field];
    if (x < f.min || x > f.max) continue;
    rank[field] = r;
    readings[field] = field === "mil_on" ? x > 0 : Math.round(x * 100) / 100;
  }
  return { readings, extra };
}

// The first post after a start also has "config" (field names and units) and "status" (network names, passwords, tokens).
// Only the units and the firmware version are taken; nothing else in them is stored or logged.
export function readStart(body: Record<string, unknown>) {
  const fields: Record<string, string> = {};
  for (const [name, c] of Object.entries(isObject(body.config) ? body.config : {}).slice(0, 200))
    if (isObject(c) && name.length <= 64) fields[name] = typeof c.unit === "string" ? c.unit.slice(0, 16) : "";
  const v = isObject(body.status) ? body.status.fw_version : null;
  return { fields: Object.keys(fields).length ? fields : null, version: typeof v === "string" ? v.slice(0, 40) : null };
}
