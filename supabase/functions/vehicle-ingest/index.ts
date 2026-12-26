// vehicle-ingest: takes the posts of a WiCAN Pro reader in a car (TD-00189) and stores them with vehicle_feed_ingest().
// Deploy with verify_jwt = false: the reader can only send "Authorization: Bearer <key>", and that key is OTTO's own, not a
// Supabase sign-in. It is checked here against vehicle_feeds.key_hash. The body is never logged: the reader's first post
// holds network names and passwords.
import { type FieldMap, readPost, readStart } from "./readings.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json" };
const MAX_BYTES = 64 * 1024;
const say = (status: number, text: string) => new Response(text, { status });

type Feed = { field_map: FieldMap; reader_fields: Record<string, string> | null };
const feeds = new Map<string, { at: number; feed: Feed }>();   // saves a lookup per post; the key itself is checked on every post
async function feedFor(hash: string): Promise<Feed | null> {
  const hit = feeds.get(hash);
  if (hit && Date.now() - hit.at < 60_000) return hit.feed;
  const r = await fetch(`${URL_}/rest/v1/vehicle_feeds?key_hash=eq.${hash}&select=field_map,reader_fields`, { headers: H });
  if (!r.ok) throw new Error(`feed lookup ${r.status}`);
  const feed = (await r.json())[0] ?? null;
  if (feed) feeds.set(hash, { at: Date.now(), feed });
  return feed;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return say(405, "POST only");
  const key = /^Bearer\s+([0-9a-f]{64})\s*$/i.exec(req.headers.get("authorization") ?? "")?.[1]?.toLowerCase();
  if (!key) return say(401, "Unauthorized");
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const feed = await feedFor(hash);
    if (!feed) return say(401, "Unauthorized");

    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return say(413, "Too large");
    const text = await req.text();
    if (text.length > MAX_BYTES) return say(413, "Too large");
    let body: Record<string, unknown>;
    try { body = JSON.parse(text); } catch { return say(400, "Body must be JSON"); }
    if (!body || typeof body !== "object" || !body.autopid_data || typeof body.autopid_data !== "object") return say(400, "No autopid_data");

    const start = readStart(body);
    if (start.fields) feed.reader_fields = start.fields;
    const { readings, extra } = readPost(body.autopid_data, feed.field_map, feed.reader_fields ?? {});
    const r = await fetch(`${URL_}/rest/v1/rpc/vehicle_feed_ingest`, { method: "POST", headers: H, body: JSON.stringify({
      p_key_hash: hash, p_readings: readings, p_extra: extra, p_fields: start.fields, p_version: start.version, p_simulated: body.simulated === true }) });
    if (!r.ok) throw new Error(`store ${r.status}`);
    const result = await r.json();
    if (result === "ok") return say(200, "ok");
    feeds.delete(hash);
    return result === "unknown" ? say(401, "Unauthorized") : result === "off" ? say(403, "This reader is turned off")
      : say(409, "Simulated data only goes to the simulated reader, and real data only to a real one");
  } catch (e) {
    console.error("vehicle-ingest", e instanceof Error ? e.message : "failed");   // status codes only, never the post
    return say(500, "Not stored");
  }
});
