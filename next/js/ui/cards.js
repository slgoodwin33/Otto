// Money › Cards and Money › Credit score.
// A card is its name, last four digits and rewards. Never a full number, security code or expiry date: the form refuses them,
// and so does the database (migration 20261223020000_money_cards_credit_score).
// A credit score is typed in once a month from the Discover app (credit_snapshots, source 'Discover').
import { h, clear, date, icon, localToday, toast } from '../util.js';
import { select, insert, update, remove } from '../api.js';
import { line, kpis } from './charts.js';
import { card, cents0 } from './dashboards.js';

const CARDS_CHANGED = 'otto:cards';
const SOURCE = 'Discover';
const isMissing = e => /does not exist|schema cache|could not find the/i.test(e?.message || '');
const problem = (box, what) => e => clear(box, isMissing(e)
  ? h('p.muted', 'Cards need a database update that has not been applied yet.')
  : [h('p.error', `Could not load ${what}.`), h('p.muted', e.message)]);

// ───────────── form ─────────────
// fields: { key, label, type: text|number|date|money|check|choice, value, required, min, max, step, values: [[value, label]], hint, digits }
// check(values) returns what is wrong, or nothing.
let formSeq = 0;
function form(label, fields, { check, save, cancel }) {
  const n = ++formSeq, inputs = {}, msg = h('p.form-msg', { role: 'alert' });
  const field = f => {
    const id = `mf${n}-${f.key}`, hint = f.hint ? h('span.form-hint', { id: `${id}-h` }, f.hint) : null;
    const common = { id, name: f.key, required: !!f.required, 'aria-describedby': hint ? `${id}-h` : null };
    if (f.type === 'check') {
      inputs[f.key] = h('input', { ...common, type: 'checkbox', checked: !!f.value });
      return h('label.check-field', { for: id }, inputs[f.key], f.label);
    }
    const num = ['number', 'money'].includes(f.type);
    inputs[f.key] = f.type === 'choice'
      ? h('select', common, f.values.map(([v, l]) => h('option', { value: v, selected: String(v) === String(f.value ?? '') }, l)))
      : h('input', { ...common, type: num ? 'number' : f.type || 'text', value: (f.type === 'money' && f.value != null ? f.value / 100 : f.value) ?? '',
        min: f.min, max: f.max, step: f.type === 'money' ? '0.01' : f.step, inputmode: f.digits ? 'numeric' : num ? 'decimal' : null, autocomplete: 'off' });
    return h('div.form-field', h('label.form-label', { for: id }, f.label), inputs[f.key], hint);
  };
  const btn = h('button.btn.primary', { type: 'submit' }, 'Save');
  return h('form.vehicle-form', { 'aria-label': label, onSubmit: async e => {
    e.preventDefault();
    const out = {};
    for (const f of fields) {
      const raw = inputs[f.key].value.trim();
      out[f.key] = f.type === 'check' ? inputs[f.key].checked : raw === '' ? null : f.type === 'money' ? Math.round(Number(raw) * 100) : f.type === 'number' ? Number(raw) : raw;
    }
    msg.textContent = check?.(out) || '';
    if (msg.textContent) return;
    btn.disabled = true;
    try { await save(out); } catch (err) { msg.textContent = `Not saved: ${err.message}`; btn.disabled = false; }
  } }, h('h3', label), h('div.form-grid', fields.filter(f => f.type !== 'check').map(field)), fields.filter(f => f.type === 'check').map(field),
  msg, h('div.row-actions', btn, h('button.btn.ghost', { type: 'button', onClick: cancel }, 'Cancel')));
}

// One place on a page where a form opens and closes; focus goes in, and back to the button that opened it.
function formSlot() {
  const el = h('div');
  let from = null;
  const close = () => { clear(el); if (from?.isConnected) from.focus(); from = null; };
  const open = (label, fields, { check, save }) => {
    from = document.activeElement;
    clear(el, form(label, fields, { check, cancel: close, save: async v => { await save(v); close(); } }));
    el.querySelector('input, select').focus();
    el.scrollIntoView({ block: 'nearest' });
  };
  return { el, open, close };
}

// ───────────── cards ─────────────
const cardFields = (c, accounts) => [
  { key: 'name', label: 'Card name', required: true, value: c?.name },
  { key: 'last4', label: 'Last four digits', required: true, value: c?.last4, digits: true, hint: 'Only these four. Never the full number or security code.' },
  { key: 'kind', label: 'Kind', type: 'choice', value: c?.kind || 'credit', values: [['credit', 'Credit'], ['debit', 'Debit']] },
  { key: 'account_id', label: 'Account it uses', type: 'choice', value: c?.account_id, values: [['', 'None'], ...accounts.map(a => [a.id, a.name])] },
  ...(c ? [{ key: 'status', label: 'Status', type: 'choice', value: c.status, values: [['active', 'Active'], ['closed', 'Closed']] }] : [])];
function checkCard(v) {
  if (!/^\d{4}$/.test(v.last4 || '')) return 'Enter just the last four digits of the card.';
  if (v.name.replace(/\D/g, '').length >= 7) return 'That name looks like it has a card number in it. Use a name such as “Discover It”.';
  return '';
}
const cardRow = v => ({ ...v, account_id: v.account_id == null ? null : Number(v.account_id) });
const accountList = () => select('accounts', { select: 'id,name', status: 'neq.closed', order: 'name.asc' }).then(r => r.data);
const changed = () => window.dispatchEvent(new Event(CARDS_CHANGED));

const REWARD_COLS = 'id,card_id,account_id,category_name,cashback_rate,spending_cap_cents,period_start,period_end,activated,notes';
const isCurrent = (r, today) => (!r.period_start || r.period_start <= today) && (!r.period_end || r.period_end >= today);
const rate = r => `${Number(r.cashback_rate)}%`;
// A reward written before cards existed (or by the assistant) may only name the account.
const belongs = (r, c) => (r.card_id != null ? r.card_id === c.id : c.account_id != null && r.account_id === c.account_id);

export function cardsPage(nav) {
  const list = h('div.acct-cards', { role: 'group', 'aria-label': 'Cards' }, h('p.muted', 'Loading cards…'));
  const slot = formSlot();
  const add = h('button.btn.primary.sm', { type: 'button', disabled: true, onClick: async () => {
    const accounts = await accountList().catch(() => []);
    slot.open('Add card', cardFields(null, accounts), { check: checkCard, save: async v => { await insert('cards', cardRow(v)); toast('Card saved.'); load(); } });
  } }, icon('plus', 16), 'Add card');
  async function load() {
    try {
      const { data: rows } = await select('cards', { select: 'id,name,last4,kind,status,account_id', order: 'status.asc,name.asc' });
      const { data: rewards } = await select('card_rewards', { select: REWARD_COLS, order: 'cashback_rate.desc,category_name.asc' });
      add.disabled = false;
      const today = localToday();
      clear(list, rows.length ? rows.map(c => {
        const now = rewards.filter(r => belongs(r, c) && isCurrent(r, today));
        return h('button.acct-card', { type: 'button', class: c.status === 'closed' ? 'acct-card closed' : 'acct-card', onClick: () => nav(`#/money/cards/card:${c.id}`) },
          h('span.acct-name', c.name), h('span.acct-meta', `${c.kind} · ••${c.last4}${c.status === 'closed' ? ' · closed' : ''}`),
          h('span.card-now', now.length ? now.map(r => `${rate(r)} ${r.category_name}`).join(', ') : 'No current rewards'));
      }) : h('p.muted', 'No cards yet.'));
    } catch (e) { problem(list, 'your cards')(e); }
  }
  load();
  window.addEventListener(CARDS_CHANGED, load);
  const root = h('div.page.page-cards', h('h2.page-title', 'Cards'), h('p.muted.dash-sub', 'Pick a card to see what it earns right now.'),
    h('div.row-actions', add), slot.el, list);
  root.addEventListener('page:leave', () => window.removeEventListener(CARDS_CHANGED, load));
  return root;
}

// A card in the record panel: what it earns today first, then what's next and what's over.
export function cardDetails(c) {
  const root = h('section.block.card-details'), lists = h('div'), slot = formSlot();
  const editReward = r => slot.open(r ? 'Edit reward' : 'Add reward', [
    { key: 'category_name', label: 'Category', required: true, value: r?.category_name },
    { key: 'cashback_rate', label: 'Cash back (%)', type: 'number', required: true, min: 0, max: 100, step: '0.01', value: r?.cashback_rate },
    { key: 'spending_cap_cents', label: 'Spending cap ($)', type: 'money', min: 0, value: r?.spending_cap_cents, hint: 'Leave empty for no cap' },
    { key: 'period_start', label: 'Starts', type: 'date', value: r?.period_start, hint: 'Leave both dates empty if it always applies' },
    { key: 'period_end', label: 'Ends', type: 'date', value: r?.period_end },
    { key: 'activated', label: 'Activated, or doesn’t need it', type: 'check', value: r ? r.activated !== false : true }],
  { check: v => (v.period_start && v.period_end && v.period_end < v.period_start ? 'It ends before it starts.' : ''),
    save: async v => { await (r ? update('card_rewards', r.id, v) : insert('card_rewards', { ...v, card_id: c.id, account_id: c.account_id })); toast('Reward saved.'); await load(); changed(); } });
  const drop = async r => {
    if (!confirm(`Remove ${rate(r)} ${r.category_name}?`)) return;
    try { await remove('card_rewards', r.id); toast('Reward removed.'); await load(); changed(); } catch (e) { toast(`Not removed: ${e.message}`, { error: true }); }
  };
  const item = r => h('li.reward',
    h('span.reward-rate', rate(r)),
    h('div.reward-main', h('span.reward-name', r.category_name),
      h('span.muted.small', [r.period_start || r.period_end ? [r.period_start && date(r.period_start), r.period_end && date(r.period_end)].map(d => d || '…').join(' – ') : 'Always',
        r.spending_cap_cents != null ? `up to ${cents0(r.spending_cap_cents)} spent` : null].filter(Boolean).join(' · ')),
      r.notes ? h('span.muted.small', r.notes) : null,
      r.activated === false ? h('span.reward-off', 'Not activated') : null),
    h('button.icon-btn', { type: 'button', 'aria-label': `Edit ${r.category_name}`, onClick: () => editReward(r) }, icon('edit', 16)),
    h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${r.category_name}`, onClick: () => drop(r) }, icon('trash', 16)));
  const ul = rows => h('ul.reward-list', rows.map(item));
  async function load() {
    const or = [`card_id.eq.${c.id}`, c.account_id != null ? `account_id.eq.${c.account_id}` : null].filter(Boolean).join(',');
    try {
      const { data } = await select('card_rewards', { select: REWARD_COLS, or: `(${or})`, order: 'period_end.desc.nullsfirst,cashback_rate.desc,category_name.asc' });
      const today = localToday(), mine = data.filter(r => belongs(r, c));
      const now = mine.filter(r => isCurrent(r, today)), next = mine.filter(r => r.period_start > today), past = mine.filter(r => !now.includes(r) && !next.includes(r));
      const ended = past.map(r => r.period_end).filter(Boolean).sort().at(-1);
      clear(lists, h('h3', 'Current rewards'),
        now.length ? ul(now) : h('p.muted', ended ? `None entered for today. The last ones ended ${date(ended)}.` : 'None entered yet.'),
        next.length ? [h('h3', 'Coming up'), ul(next)] : null,
        past.length ? h('details.reward-past', h('summary', `Past rewards (${past.length})`), ul(past)) : null);
    } catch (e) { problem(lists, 'its rewards')(e); }
  }
  const editCard = async () => {
    const accounts = await accountList().catch(() => []);
    slot.open('Edit card', cardFields(c, accounts), { check: checkCard, save: async v => {
      Object.assign(c, await update('cards', c.id, cardRow(v)));
      const title = root.closest('.record-body')?.querySelector('.record-title'); if (title) title.textContent = c.name;
      drawFacts(); toast('Card saved.'); changed(); load();
      accounts.forEach(a => { if (a.id === c.account_id) c.account = { name: a.name }; }); if (c.account_id == null) c.account = null; drawFacts();
    } });
  };
  const facts = h('dl.fields');
  const drawFacts = () => clear(facts, [['Last four', `••${c.last4}`], ['Kind', c.kind === 'debit' ? 'Debit' : 'Credit'], ['Account', c.account?.name || 'None'], ['Status', c.status === 'closed' ? 'Closed' : 'Active']]
    .flatMap(([k, v]) => [h('dt', k), h('dd', v)]));
  drawFacts();
  load();
  return clear(root, lists, h('div.row-actions', h('button.btn.primary.sm', { type: 'button', onClick: () => editReward(null) }, icon('plus', 16), 'Add reward'),
    h('button.btn.ghost.sm', { type: 'button', onClick: editCard }, 'Edit card')), slot.el, h('h3', 'Card'), facts);
}

// ───────────── credit score ─────────────
// FICO's own ranges.
const BANDS = [[800, 'Exceptional'], [740, 'Very good'], [670, 'Good'], [580, 'Fair'], [0, 'Poor']];
const bandOf = v => BANDS.find(([min]) => v >= min)[1];
const words = s => { const t = String(s || '').replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const monthOf = d => new Date(`${d.slice(0, 7)}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

export function creditPage() {
  const body = h('div', h('p.muted', 'Loading…')), slot = formSlot();
  let scores = [];
  const edit = s => slot.open(s ? 'Edit score' : 'Log this month’s score', [
    { key: 'score_value', label: 'FICO score', type: 'number', required: true, min: 300, max: 850, step: 1, value: s?.score_value, hint: 'From the Discover app, 300 to 850' },
    { key: 'captured_on', label: 'Date', type: 'date', required: true, max: localToday(), value: s?.captured_on || localToday() },
    { key: 'notes', label: 'Notes', value: s?.notes }],
  { check: v => { const same = scores.find(x => x.id !== s?.id && x.captured_on.slice(0, 7) === v.captured_on.slice(0, 7)); return same ? `${monthOf(v.captured_on)} already has a score (${same.score_value}). Edit that one instead.` : ''; },
    save: async v => { await (s ? update('credit_snapshots', s.id, v) : insert('credit_snapshots', { ...v, source: SOURCE })); toast('Score saved.'); await load(); } });
  const drop = async s => {
    if (!confirm(`Remove the ${monthOf(s.captured_on)} score?`)) return;
    try { await remove('credit_snapshots', s.id); toast('Score removed.'); await load(); } catch (e) { toast(`Not removed: ${e.message}`, { error: true }); }
  };
  async function load() {
    try {
      const { data } = await select('credit_snapshots', { select: 'id,captured_on,source,score_band,score_value,notes', order: 'captured_on.asc,id.asc' });
      scores = data.filter(s => s.source === SOURCE && s.score_value != null);
      const others = data.filter(s => !scores.includes(s)).reverse();
      const last = scores.at(-1), prev = scores.at(-2), diff = last && prev ? last.score_value - prev.score_value : null;
      const logged = scores.some(s => s.captured_on.slice(0, 7) === localToday().slice(0, 7));
      const every = Math.ceil(scores.length / 6) || 1;
      clear(body,
        kpis([
          { label: 'Latest score', value: last ? String(last.score_value) : '–', sub: last ? `${bandOf(last.score_value)} · ${date(last.captured_on)}` : 'none logged yet' },
          { label: 'Change', value: diff == null ? '–' : diff === 0 ? 'Same' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)}`, sub: prev ? `since ${date(prev.captured_on)}` : 'needs two months', tone: diff > 0 ? 'pos' : diff < 0 ? 'warn' : null },
          { label: 'This month', value: logged ? 'Logged' : 'Not yet', sub: monthOf(localToday()), tone: logged ? null : 'warn' }]),
        h('div.dash-grid',
          scores.length > 1 ? card(null, line('FICO score', scores.map((s, i) => ({ label: date(s.captured_on), value: s.score_value,
            tick: i % every === 0 ? date(s.captured_on, { month: 'short', year: '2-digit' }) : '' })), { color: 'var(--chart-1)' })) : null,
          card('Monthly log', scores.length ? h('ul.reward-list', [...scores].reverse().map(s => h('li.reward',
            h('span.reward-rate', String(s.score_value)),
            h('div.reward-main', h('span.reward-name', monthOf(s.captured_on)), h('span.muted.small', [bandOf(s.score_value), date(s.captured_on), s.notes].filter(Boolean).join(' · '))),
            h('button.icon-btn', { type: 'button', 'aria-label': `Edit ${monthOf(s.captured_on)}`, onClick: () => edit(s) }, icon('edit', 16)),
            h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${monthOf(s.captured_on)}`, onClick: () => drop(s) }, icon('trash', 16)))))
            : h('p.muted', 'Open the Discover app once a month and type the score in here.')),
          others.length ? card('Credit Karma ratings', h('ul.reward-list', others.map(s => h('li.reward', h('div.reward-main', h('span.reward-name', words(s.score_band) || String(s.score_value ?? '–')),
            h('span.muted.small', `${s.source} · ${date(s.captured_on)}`)))))) : null));
    } catch (e) { clear(body, h('p.error', 'Could not load your credit scores.'), h('p.muted', e.message)); }
  }
  load();
  return h('div.page.page-credit', h('h2.page-title', 'Credit score'), h('p.muted.dash-sub', 'Your FICO score from the Discover app, typed in once a month.'),
    h('div.row-actions', h('button.btn.primary.sm', { type: 'button', onClick: () => edit(null) }, icon('plus', 16), 'Log score')), slot.el, body);
}
