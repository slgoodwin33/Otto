// flights-live: pulls live aircraft positions from the OpenSky Network into aircraft_states (OTTO › Live flights).
// POST { bbox?: [lamin, lomin, lamax, lomax] } with the signed-in user's token (verify_jwt true).
//  • A box of 400 square degrees or less is pulled as a box (1–3 credits); anything bigger, or no box, pulls the world (4 credits).
//  • A pull that already covers the box and is fresh enough is shared: no new credits (15 s for boxes ≤ 25 sq deg, else 90 s).
//  • Stops at DAILY_BUDGET credits (OpenSky gives a free account 4,000 a day, reset at 00:00 UTC).
//  • aircraft_states is a cache: one row per plane, upserted on icao24; planes not heard from for 10 minutes are cleared.
// Permission: the pull is logged in flight_pulls with the caller's own token, and that table's RLS lets only the owner insert.
// Secrets: OPENSKY_CLIENT_ID, OPENSKY_CLIENT_SECRET (OpenSky account page › API client), as Edge Function secrets.
const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SRH = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
const TOKEN_URL = "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token";
const API = "https://opensky-network.org/api/states/all";
const DAILY_BUDGET = 3800;   // of 4,000: leaves room for a few manual checks
const STALE_MIN = 10;

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// OpenSky's credit cost by box size (square degrees): ≤25 → 1, ≤100 → 2, ≤400 → 3, bigger or world → 4.
function plan(bbox: unknown) {
  const b = Array.isArray(bbox) && bbox.length === 4 && bbox.every((v) => typeof v === "number" && isFinite(v)) ? bbox as number[] : null;
  if (!b || b[0] >= b[2] || b[1] >= b[3]) return { area: "world" as const, credits: 4, fresh: 90 };
  const pad = 0.25;   // a little beyond the screen so planes don't pop in at the edges
  const box = [Math.max(-90, b[0] - pad), Math.max(-180, b[1] - pad), Math.min(90, b[2] + pad), Math.min(180, b[3] + pad)];
  const sq = (box[2] - box[0]) * (box[3] - box[1]);
  if (sq > 400) return { area: "world" as const, credits: 4, fresh: 90 };
  return { area: "box" as const, box, credits: sq <= 25 ? 1 : sq <= 100 ? 2 : 3, fresh: sq <= 25 ? 15 : 45 };
}

let token: { value: string; until: number } | null = null;
async function openskyToken() {
  if (token && token.until > Date.now() + 60_000) return token.value;
  const id = Deno.env.get("OPENSKY_CLIENT_ID"), secret = Deno.env.get("OPENSKY_CLIENT_SECRET");
  if (!id || !secret) throw Object.assign(new Error("OpenSky isn't connected yet: add OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET as Edge Function secrets"), { status: 503 });
  const r = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }) });
  if (!r.ok) throw Object.assign(new Error(`OpenSky sign-in failed (${r.status})`), { status: 502 });
  const t = await r.json();
  token = { value: t.access_token, until: Date.now() + (Number(t.expires_in) || 1800) * 1000 };
  return token.value;
}

const rest = (path: string, init: RequestInit = {}) => fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...SRH, ...(init.headers || {}) } });
const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null);
const at = (s: unknown) => (typeof s === "number" && s > 0 ? new Date(s * 1000).toISOString() : null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const auth = req.headers.get("authorization") ?? "";
  let body: any = {}; try { body = await req.json(); } catch { /* no body: the world */ }
  const p = plan(body?.bbox);
  const now = Date.now();

  // 1. A fresh pull that already covers this view? Share it.
  const since = new Date(now - p.fresh * 1000).toISOString();
  const recent = await (await rest(`flight_pulls?select=pulled_at,area,lamin,lomin,lamax,lomax,aircraft&ok=is.true&pulled_at=gte.${since}&order=pulled_at.desc&limit=20`)).json();
  const covers = (r: any) => r.area === "world" || (p.area === "box" && r.lamin <= p.box![0] && r.lomin <= p.box![1] && r.lamax >= p.box![2] && r.lomax >= p.box![3]);
  const hit = Array.isArray(recent) ? recent.find(covers) : null;
  if (hit) return json({ shared: true, pulled_at: hit.pulled_at, aircraft: hit.aircraft, area: hit.area });

  // 2. Inside today's budget?
  const day = new Date(now); day.setUTCHours(0, 0, 0, 0);
  const spent = await (await rest(`flight_pulls?select=credits&pulled_at=gte.${day.toISOString()}&limit=5000`)).json();
  const used = Array.isArray(spent) ? spent.reduce((s: number, r: any) => s + (r.credits || 0), 0) : 0;
  if (used + p.credits > DAILY_BUDGET) return json({ error: "Today's OpenSky credits are used up; live flights resume after 7 PM (midnight UTC)", used, budget: DAILY_BUDGET }, 429);

  // 3. Log the pull as the caller: RLS lets only the owner, so this is the permission check.
  const log = await fetch(`${URL_}/rest/v1/flight_pulls?select=id`, { method: "POST",
    headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ area: p.area, credits: p.credits, ...(p.area === "box" ? { lamin: p.box![0], lomin: p.box![1], lamax: p.box![2], lomax: p.box![3] } : {}) }) });
  if (!log.ok) return json({ error: "Not allowed" }, 403);
  const pullId = (await log.json())[0]?.id;
  const finish = (patch: Record<string, unknown>) => rest(`flight_pulls?id=eq.${pullId}`, { method: "PATCH", body: JSON.stringify(patch) });

  try {
    // 4. Pull from OpenSky.
    const q = new URLSearchParams({ extended: "1" });
    if (p.area === "box") { q.set("lamin", String(p.box![0])); q.set("lomin", String(p.box![1])); q.set("lamax", String(p.box![2])); q.set("lomax", String(p.box![3])); }
    const r = await fetch(`${API}?${q}`, { headers: { Authorization: `Bearer ${await openskyToken()}` } });
    if (r.status === 429) throw Object.assign(new Error("OpenSky says the credits are used up for now"), { status: 429 });
    if (!r.ok) throw Object.assign(new Error(`OpenSky answered ${r.status}`), { status: 502 });
    const data = await r.json();
    const pulledAt = new Date().toISOString();
    // state vector: icao24, callsign, origin_country, time_position, last_contact, lon, lat, baro_alt, on_ground,
    //               velocity, true_track, vertical_rate, sensors, geo_alt, squawk, spi, position_source, category
    const rows = (data.states || []).filter((s: any[]) => s?.[0] && n(s[5]) != null && n(s[6]) != null).map((s: any[]) => ({
      icao24: s[0], callsign: (s[1] || "").trim() || null, origin_country: s[2] || null, position_at: at(s[3]), contact_at: at(s[4]),
      lon: s[5], lat: s[6], baro_altitude_m: n(s[7]), on_ground: !!s[8], velocity_ms: n(s[9]), track_deg: n(s[10]), vertical_rate_ms: n(s[11]),
      geo_altitude_m: n(s[13]), squawk: s[14] || null, category: n(s[17]), pulled_at: pulledAt }));

    // 5. Replace each plane's row (upsert on icao24), in batches.
    for (let i = 0; i < rows.length; i += 2000) {
      const up = await rest("aircraft_states?on_conflict=icao24", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows.slice(i, i + 2000)) });
      if (!up.ok) throw Object.assign(new Error(`saving planes failed (${up.status})`), { status: 500 });
    }
    // 6. Clear planes not heard from for STALE_MIN minutes (landed, or out of coverage). The table is a cache.
    await rest(`aircraft_states?pulled_at=lt.${new Date(now - STALE_MIN * 60_000).toISOString()}`, { method: "DELETE" });
    await finish({ ok: true, aircraft: rows.length, pulled_at: pulledAt });
    return json({ shared: false, pulled_at: pulledAt, aircraft: rows.length, area: p.area, credits: p.credits, used: used + p.credits, budget: DAILY_BUDGET });
  } catch (e: any) {
    await finish({ ok: false, error: String(e?.message ?? e).slice(0, 300), credits: e?.status === 503 ? 0 : p.credits });
    return json({ error: String(e?.message ?? e) }, e?.status ?? 500);
  }
});
