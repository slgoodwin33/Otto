// Bank connections (Plaid), the card on Money › Accounts: each linked bank with its sync state,
// Connect a bank, Reconnect (Plaid update mode), Sync now. Uses the live Edge Functions
// plaid-link-token, plaid-exchange and plaid-sync (unchanged; the daily 7 AM sync keeps running).
// OAuth banks (Discover…) leave for their own site and come back to Otto with ?oauth_state_id=…;
// resumeBankLink() picks Plaid Link up again from there.
import { h, clear, toast, icon } from '../util.js';
import { select, callFunction, signedIn } from '../api.js';

const PENDING = 'otto.next.plaidPending';
const PLAID_JS = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
export const ago = t => { const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

// ───────────── sync ─────────────
// One sync at a time, whoever asks. When it is done, 'otto:synced' tells the open page (detail.changed = rows touched).
let syncing = null;
export function syncBanks() {
  syncing ||= callFunction('plaid-sync', {}).then(r => {
    const results = r.results || [], total = k => results.reduce((a, x) => a + (x[k] || 0), 0);
    const out = { added: total('added'), changed: total('added') + total('modified') + total('removed'), bad: results.filter(x => !x.ok) };
    window.dispatchEvent(new CustomEvent('otto:synced', { detail: out }));
    return out;
  }).finally(() => { syncing = null; });
  return syncing;
}
/** Run fn after each sync for as long as el is on the page. */
export function onSynced(el, fn) {
  let seen = false;
  const run = e => {
    if (el.isConnected) seen = true; else if (seen) { window.removeEventListener('otto:synced', run); return; }
    fn(e.detail);
  };
  window.addEventListener('otto:synced', run);
  el.addEventListener('page:leave', () => window.removeEventListener('otto:synced', run));
}
// Sync on login (Samuel, Dec 22): right after signing in, and when Otto is opened or comes back with a saved sign-in and the
// last sync is over 30 minutes old. Quiet unless something new came in or a bank needs him.
const STALE = 30 * 60e3, RETRY = 5 * 60e3;
let lastTry = 0;
export async function autoSync({ login = false } = {}) {
  if (!signedIn() || (!login && Date.now() - lastTry < RETRY)) return;
  lastTry = Date.now();
  try {
    const { data } = await select('v_bank_connections', { select: 'last_synced_at' });
    const last = Math.max(0, ...data.map(b => Date.parse(b.last_synced_at) || 0));
    if (!data.length || (!login && Date.now() - last < STALE)) return;
    const { added, bad } = await syncBanks();
    if (bad.length) toast(`${bad.map(b => b.institution || 'A bank').join(', ')} didn't sync. See Money › Accounts.`, { error: true });
    else if (added) toast(`${added} new transaction${added === 1 ? '' : 's'}`);
  } catch (e) { console.warn('bank sync', e.message); }
}

let plaidLoading = null;
function loadPlaid() {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  plaidLoading ||= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = PLAID_JS; s.onload = () => ok(window.Plaid); s.onerror = () => { plaidLoading = null; fail(new Error('Plaid didn\'t load. Check your connection and try again.')); };
    document.head.append(s);
  });
  return plaidLoading;
}

async function finish(publicToken, meta, itemId, onChange) {
  try {
    const r = itemId ? await syncBanks()
      : await callFunction('plaid-exchange', { public_token: publicToken, institution_id: meta?.institution?.institution_id, institution_name: meta?.institution?.name });
    try { localStorage.removeItem(PENDING); } catch { /* ignore */ }
    toast(itemId ? 'Reconnected' : `Connected${r?.sync ? `. ${r.sync.added} transactions pulled in.` : ''}`);
    onChange?.();
  } catch (e) { toast(e.message, { error: true }); }
}

/** Open Plaid Link: a new bank, or (itemId) log in again to an existing one. */
export async function connectBank(itemId, onChange, status) {
  const say = t => { if (status) status.textContent = t; };
  try {
    say('Opening…');
    const Plaid = await loadPlaid();
    const { link_token } = await callFunction('plaid-link-token', itemId ? { item_id: itemId } : {});
    try { localStorage.setItem(PENDING, JSON.stringify({ token: link_token, itemId: itemId || null, at: Date.now() })); } catch { /* ignore */ }
    Plaid.create({ token: link_token, onSuccess: (pt, meta) => { say('Connecting…'); finish(pt, meta, itemId, onChange).finally(() => say('')); },
      onExit: err => say(err ? (err.display_message || err.error_message || 'Plaid closed') : '') }).open();
    say('');
  } catch (e) { say(e.message); toast(e.message, { error: true }); }
}

/** Back from a bank's own sign-in page (OAuth): reopen Plaid Link where it left off. */
export async function resumeBankLink(onChange) {
  if (!/[?&]oauth_state_id=/.test(location.search)) return false;
  const returned = location.href;
  let pending = null; try { pending = JSON.parse(localStorage.getItem(PENDING) || 'null'); } catch { /* ignore */ }
  history.replaceState(null, '', location.pathname + (location.hash || '#/money/accounts'));
  if (!pending || Date.now() - pending.at > 30 * 60 * 1000) { toast('The bank sign-in expired. Press Connect a bank again.', { error: true }); return true; }
  try {
    const Plaid = await loadPlaid();
    Plaid.create({ token: pending.token, receivedRedirectUri: returned,
      onSuccess: (pt, meta) => finish(pt, meta, pending.itemId, onChange),
      onExit: err => { if (err) toast(err.display_message || err.error_message || 'Plaid closed', { error: true }); } }).open();
  } catch (e) { toast(e.message, { error: true }); }
  return true;
}

export function bankCard(onChange) {
  const body = h('div.bank-list', h('p.muted', 'Loading banks…'));
  const status = h('span.bank-status', { role: 'status' });
  const changed = () => { load(); onChange?.(); };
  const syncBtn = h('button.btn.ghost.sm', { type: 'button', hidden: true, onClick: async () => {
    syncBtn.disabled = true; status.textContent = 'Syncing…';
    try {
      const { added, bad } = await syncBanks();   // the page refreshes itself on 'otto:synced'
      status.textContent = bad.length ? bad[0].error : `${added} new transaction${added === 1 ? '' : 's'}`;
    } catch (e) { status.textContent = e.message; }
    finally { syncBtn.disabled = false; }
  } }, icon('bolt', 14), 'Sync now');
  async function load() {
    try {
      const { data } = await select('v_bank_connections', { select: 'item_id,institution_name,status,last_error,last_synced_at', order: 'created_at.asc' });
      syncBtn.hidden = !data.length;
      clear(body, data.length ? h('ul.bank-rows', data.map(c => {
        const bad = c.status !== 'good';
        return h('li.bank-row',
          h('div', h('strong', c.institution_name || 'Bank'),
            h('div', { class: bad ? 'small bank-bad' : 'small muted' },
              bad ? (c.status === 'login_required' ? 'Needs you to log in again' : (c.last_error || c.status)) : c.last_synced_at ? `Synced ${ago(c.last_synced_at)}` : 'Not synced yet')),
          h('button.btn.ghost.sm', { type: 'button', 'aria-label': `Reconnect ${c.institution_name || 'bank'}`, title: 'Log in to the bank again',
            onClick: () => connectBank(c.item_id, changed, status) }, 'Reconnect'));
      })) : h('p.muted', 'No bank connected yet. Connect one and its accounts and transactions come in on their own, every morning at 7.'));
    } catch (e) { clear(body, h('p.error', 'Could not load bank connections.'), h('p.muted.small', e.message)); }
  }
  load();
  onSynced(body, load);
  return h('section.block.bank-card', { 'aria-labelledby': 'bankHead' },
    h('h3#bankHead', 'Banks'), body,
    h('div.row-actions', h('button.btn.primary.sm', { type: 'button', onClick: () => connectBank(null, changed, status) }, icon('plus', 14), 'Connect a bank'), syncBtn, status));
}
