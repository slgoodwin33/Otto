// A made-up drive, for tests and the "Try it with fake data" button. drive(t) is what the car reads t seconds in;
// asPost() wraps it the way a WiCAN Pro sends it (names and shape from its firmware). Every post says simulated: true, and
// the database refuses those for a real car's reader.
const wave = (t, every, size) => Math.sin(t * 2 * Math.PI / every) * size;
export const DRIVE_S = 600;   // 10 minutes: warm up, town, main road, stop, park

export function drive(t) {
  const legs = [[0, 0], [20, 0], [45, 48], [150, 50], [165, 0], [195, 0], [230, 88], [480, 92], [510, 40], [570, 35], [585, 0], [600, 0]];
  const i = Math.max(1, legs.findIndex(([at]) => at >= Math.min(t, DRIVE_S)));
  const [a, va] = legs[i - 1], [b, vb] = legs[i];
  const base = va + (vb - va) * Math.min(1, Math.max(0, (Math.min(t, DRIVE_S) - a) / (b - a)));
  const kmh = base < 1 ? 0 : Math.max(0, Math.round(base + wave(t, 17, 2)));
  const gear = kmh < 20 ? 95 : kmh < 40 ? 52 : kmh < 65 ? 34 : 24;
  return {
    speed_kmh: kmh, rpm: Math.round((kmh ? Math.max(900, kmh * gear) : 720) + wave(t, 7, 25)), throttle_pct: Math.round(kmh ? 18 + wave(t, 11, 5) : 12),
    load_pct: Math.round(kmh ? 38 + wave(t, 13, 9) : 22), coolant_c: Math.round(Math.min(92, 8 + t * 0.35)), intake_c: Math.round(6 + wave(t, 60, 2)),
    ambient_c: 3, fuel_pct: Math.round((62 - t / 300) * 10) / 10, battery_v: Math.round((14.2 + wave(t, 9, 0.08)) * 100) / 100, mil_on: false, dtc_count: 0
  };
}

const NAMES = { speed_kmh: ['0D-VehicleSpeed', 'km/h'], rpm: ['0C-EngineRPM', 'rpm'], throttle_pct: ['11-ThrottlePosition', '%'], load_pct: ['04-CalcEngineLoad', '%'],
  coolant_c: ['05-EngineCoolantTemp', 'degC'], intake_c: ['0F-IntakeAirTemperature', 'degC'], ambient_c: ['46-AmbientAirTemp', 'degC'],
  fuel_pct: ['2F-FuelTankLevel', '%'], battery_v: ['42-ControlModuleVolt', 'V'] };

export function asPost(r, { first = false, at = Date.now() } = {}) {
  const data = { '01-MonitorStatus': ((r.mil_on ? 128 : 0) + (r.dtc_count || 0)) * 0x1000000 + 0x076500, '06-ShortFuelTrimBank1': 1.56 };
  for (const [k, [name]] of Object.entries(NAMES)) if (r[k] != null) data[name] = r[k];
  const post = { autopid_data: { ...data, timestamp: Math.floor(at / 1000) }, simulated: true };
  if (first) Object.assign(post, {
    config: Object.fromEntries(Object.values(NAMES).map(([name, unit]) => [name, { class: 'none', unit }])),
    status: { device_id: 'zz-sim', fw_version: 'ZZ-SIM', hw_version: 'WiCAN-OBD-PRO', ecu_status: 'online', sta_ip: '192.0.2.10', batt_alert_ssid: 'ZZ-WIFI-NAME', batt_alert_pass: 'ZZ-WIFI-PASS', mqtt_pass: 'ZZ-MQTT-PASS' } });
  return post;
}
