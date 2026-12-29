// Supabase access: auth (password grant + refresh), PostgREST reads/writes, RPC.
// No SDK: plain fetch keeps the app dependency-free and easy to stub in tests.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const SESSION_KEY = 'otto.next.session';
let session = load();
const listeners = new Set();

function load() { try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; } catch { return null; } }
function save(s) {
  session = s;
  try { s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); } catch { /* private mode */ }
  listeners.forEach(fn => fn(session));
}
export function onAuth(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function currentUser() { return session?.user || null; }
export function signedIn() { return !!session?.access_token; }

async function authCall(path, body) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.msg || data.message || `Request failed (${res.status})`);
  return data;
}
function fromToken(d) {
  return { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at, user: d.user && { id: d.user.id, email: d.user.email } };
}
export async function signIn(email, password) {
  save(fromToken(await authCall('token?grant_type=password', { email, password })));
}
export async function signUp(email, password) {
  const d = await authCall('signup', { email, password });
  if (d.access_token) { save(fromToken(d)); return { confirmed: true }; }
  return { confirmed: false };   // email confirmation is on: the user confirms, then signs in
}
// Forgot password: Supabase emails a link that comes back here with #access_token=…&type=recovery.
export async function sendPasswordReset(email) {
  const back = location.origin + location.pathname;
  await authCall(`recover?redirect_to=${encodeURIComponent(back)}`, { email });
}
// The recovery link signs you in for a moment so you can set a new password.
export function takeRecoveryFromHash() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (p.get('type') !== 'recovery' || !p.get('access_token')) return false;
  save({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'),
    expires_at: Number(p.get('expires_at')) || Math.floor(Date.now() / 1000) + Number(p.get('expires_in') || 3600), user: null });
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}
export async function setPassword(password) {
  await ensureFresh();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { method: 'PUT', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ password }) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.msg || d.error_description || d.message || `Could not set the password (${res.status})`);
  if (d.email) save({ ...session, user: { id: d.id, email: d.email } });
}

// Edge Functions (bank sync etc.): POST JSON with the signed-in session.
export async function callFunction(name, body = {}) {
  await ensureFresh();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${name} failed (${res.status})`);
  return data;
}

// Streaming Edge Function (otto-chat with stream: true): one JSON object per line → onEvent(obj). Returns the last ("done") event.
export async function streamFunction(name, body, onEvent, { signal } = {}) {
  await ensureFresh();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', signal, headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || `${name} failed (${res.status})`); }
  if (!res.body || !/ndjson/.test(res.headers.get('content-type') || '')) { const d = await res.json(); onEvent({ t: 'done', ...d }); return { t: 'done', ...d }; }
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', last = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try { last = JSON.parse(line); onEvent(last); } catch { /* partial line */ }
    }
  }
  if (buf.trim()) { try { last = JSON.parse(buf); onEvent(last); } catch { /* ignore */ } }
  return last;
}

export function signOut() {
  const token = session?.access_token;
  save(null);
  if (token) fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` } }).catch(() => {});
}

let refreshing = null;
async function ensureFresh() {
  if (!session) return false;
  if (!session.expires_at || Date.now() / 1000 < session.expires_at - 60) return true;
  refreshing ||= (async () => {
    for (let i = 0; i < 3; i++) {
      try {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: session.refresh_token })
        });
        const d = await res.json().catch(() => ({}));
        if (res.ok && d.access_token) { save({ ...fromToken(d), user: fromToken(d).user || session.user }); return true; }
        if ([400, 401, 403].includes(res.status)) { save(null); return false; }
      } catch { /* network blip (iOS app switch): retry */ }
      await new Promise(r => setTimeout(r, 600 * (i + 1)));
    }
    return true;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

function headers(extra) {
  return { apikey: SUPABASE_KEY, Authorization: `Bearer ${session?.access_token || SUPABASE_KEY}`, ...extra };
}

async function request(method, path, { query, body, prefer, signal } = {}) {
  await ensureFresh();
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString() : '';
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}${qs}`, {
    method, signal,
    headers: headers({ ...(body ? { 'Content-Type': 'application/json' } : {}), ...(prefer ? { Prefer: prefer } : {}) }),
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 401) { save(null); throw new Error('Signed out'); }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.message || `${method} ${path} failed (${res.status})`);
  const range = res.headers.get('content-range');
  return { data, total: range && range.includes('/') ? Number(range.split('/')[1]) : null };
}

// select rows: select('transactions', { select: 'id,code', order: 'posted_on.desc', limit: 100, 'merchant': 'ilike.*x*' })
export async function select(table, query = {}, { count = false, signal } = {}) {
  return request('GET', table, { query, prefer: count ? 'count=exact' : undefined, signal });
}
// Every row a query asks for, past the API's limit of 1,000 rows a request: the first page says how many there are, the rest
// are read a few pages at a time (in order, so the pages don't overlap). `limit` in the query is the most wanted.
export const PAGE_ROWS = 1000;
export async function selectAll(table, query = {}, { signal, onProgress, onRows, parallel = 4 } = {}) {
  const want = Number(query.limit) || Infinity;
  const q = { ...query, order: query.order || 'id.asc' };
  const first = await request('GET', table, { query: { ...q, limit: Math.min(want, PAGE_ROWS), offset: 0 }, prefer: 'count=exact', signal });
  const rows = first.data || [];
  const total = Math.min(want, first.total ?? rows.length);
  onProgress?.(rows.length, total);
  if (rows.length < PAGE_ROWS || rows.length >= total) return { data: rows, total };
  const offsets = [];
  for (let off = rows.length; off < total; off += PAGE_ROWS) offsets.push(off);
  const pages = new Array(offsets.length);
  let next = 0, got = rows.length;
  const worker = async () => {
    while (next < offsets.length) {
      const i = next++, off = offsets[i];
      const r = await request('GET', table, { query: { ...q, limit: Math.min(PAGE_ROWS, total - off), offset: off }, signal });
      pages[i] = r.data || []; got += pages[i].length; onProgress?.(got, total);
      onRows?.(rows.concat(...pages.filter(Boolean)));   // what has arrived so far, for drawing early
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, offsets.length) }, worker));
  return { data: rows.concat(...pages), total };
}
export async function countRows(table, filter = {}) {
  const { total } = await request('GET', table, { query: { select: 'id', limit: 1, ...filter }, prefer: 'count=exact' });
  return total ?? 0;
}
export async function rpc(fn, args = {}, { signal } = {}) {
  return (await request('POST', `rpc/${fn}`, { body: args, signal })).data;
}
export async function insert(table, row) {
  return (await request('POST', table, { body: row, prefer: 'return=representation' })).data?.[0];
}
export async function update(table, id, patch) {
  return (await request('PATCH', table, { query: { id: `eq.${id}` }, body: patch, prefer: 'return=representation' })).data?.[0];
}
// Bulk insert (PostgREST takes an array). Returns how many rows went in; batch large loads (~400 rows).
export async function insertMany(table, rows) {
  if (!rows.length) return 0;
  await request('POST', table, { body: rows, prefer: 'return=minimal' });
  return rows.length;
}
export async function remove(table, id) {
  await request('DELETE', table, { query: { id: `eq.${id}` }, prefer: 'return=minimal' });
}
// Remove rows matching PostgREST filters (a link row with a two-column key). Filters are required.
export async function removeWhere(table, filters) {
  if (!filters || !Object.keys(filters).length) throw new Error('removeWhere needs filters');
  await request('DELETE', table, { query: filters, prefer: 'return=minimal' });
}
export async function updateWhere(table, filters, patch) {
  if (!filters || !Object.keys(filters).length) throw new Error('updateWhere needs filters');
  return (await request('PATCH', table, { query: filters, body: patch, prefer: 'return=representation' })).data;
}

// Storage (private buckets, one folder per user id).
export async function uploadFile(bucket, path, file, contentType) {
  await ensureFresh();
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'POST', headers: headers({ 'Content-Type': contentType || file.type || 'application/octet-stream', 'x-upsert': 'false' }), body: file
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.message || d.error || `Upload failed (${res.status})`);
  }
  return path;
}
// A path starting "app:" is a file shipped with the app (next/<rest>), not one in Storage: the stand-in Jetta model
// (Samuel, Dec 22) lives in next/models/ until a better one is uploaded. Replacing it never deletes the app's copy.
const APP_FILE = 'app:';
export async function downloadBlob(bucket, path, { signal } = {}) {
  if (path.startsWith(APP_FILE)) {
    const res = await fetch(new URL(path.slice(APP_FILE.length), document.baseURI), { signal });
    if (!res.ok) throw new Error(`Could not load the file (${res.status})`);
    return res.blob();
  }
  await ensureFresh();
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`, { headers: headers(), signal });
  if (!res.ok) throw new Error(`Could not load the file (${res.status})`);
  return res.blob();
}
export async function removeFile(bucket, path) {
  if (path.startsWith(APP_FILE)) return;
  await ensureFresh();
  await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE', headers: headers() });
}
