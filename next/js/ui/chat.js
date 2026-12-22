// Ask Otto: the assistant (Edge Function otto-chat, streaming). Opens from the button panel on the map or the header button
// anywhere, as a panel flush on the right (iPhone: full screen). Every change Otto makes shows with an Undo button.
// The conversation is kept for this browser session.
import { h, clear, icon, toast } from '../util.js';
import { streamFunction, callFunction, signedIn } from '../api.js';
import * as M from '../map.js';

const LS = 'otto.next.chat';
let msgs = [];
try { msgs = JSON.parse(sessionStorage.getItem(LS) || '[]'); } catch { msgs = []; }
const keep = () => { try { sessionStorage.setItem(LS, JSON.stringify(msgs.slice(-30))); } catch { /* ignore */ } };
let busy = false, ctl = null;

const panel = () => document.getElementById('chatPanel');
const setButtons = open => document.querySelectorAll('[data-chat]').forEach(b => b.setAttribute('aria-expanded', String(open)));

export function toggleChat(force) {
  const p = panel();
  const open = force ?? p.hidden;
  if (!open) { p.hidden = true; document.body.classList.remove('chat-open'); setButtons(false); ctl?.abort(); return; }
  if (!signedIn()) { toast('Sign in first'); return; }
  p.hidden = false; document.body.classList.add('chat-open'); setButtons(true);
  draw();
  p.querySelector('textarea')?.focus();
}

function bubble(m, i) {
  if (m.role === 'user') return h('li.msg.me', h('p', m.content));
  return h('li.msg.otto',
    m.status && !m.content ? h('p.msg-status', { role: 'status' }, h('span.dots', { 'aria-hidden': 'true' }), m.status) : null,
    m.content ? h('div.msg-text', m.content.split(/\n{2,}/).map(par => h('p', par))) : null,
    (m.actions || []).map(a => h('div.msg-action', icon('bolt', 14), h('span', a.summary),
      a.undone ? h('span.muted.small', 'Undone') : h('button.btn.ghost.sm', { type: 'button', onClick: async () => {
        try { const r = await callFunction('otto-chat', { undo: a.id }); if (r?.ok === false) throw new Error(r.error || 'Could not undo'); a.undone = true; keep(); draw(); toast('Undone'); M.refresh(); }
        catch (e) { toast(e.message, { error: true }); }
      } }, 'Undo'))),
    m.error ? h('p.msg-error', m.error) : null,
    (m.sources || []).length ? h('p.msg-sources', 'Sources: ', m.sources.map((s, k) => [k ? ' · ' : '', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title || new URL(s.url).host)])) : null);
}

function draw() {
  const p = panel();
  const list = h('ol.chat-list', { 'aria-live': 'polite', 'aria-label': 'Conversation' },
    msgs.length ? msgs.map(bubble) : h('li.chat-empty',
      h('p', 'Ask about your money, tasks, things you own, places… or tell Otto to add or change something.'),
      h('div.chat-sugs', ['What did I spend on dining out this month?', 'What is overdue?', 'When is the Jetta due for service?'].map(q =>
        h('button.chip', { type: 'button', onClick: () => send(q) }, q)))));
  const ta = h('textarea', { rows: 1, placeholder: 'Ask Otto…', 'aria-label': 'Message to Otto', disabled: busy,
    onKeydown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(ta.value); } if (e.key === 'Escape') { e.stopPropagation(); toggleChat(false); document.querySelector('[data-chat]')?.focus(); } },
    onInput: () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`; } });
  clear(p,
    h('div.chat-head', icon('sparkle', 18), h('h2', 'Ask Otto'), h('span.spacer'),
      msgs.length ? h('button.btn.ghost.sm', { type: 'button', onClick: () => { msgs = []; keep(); draw(); } }, 'New chat') : null,
      h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close Ask Otto', onClick: () => { toggleChat(false); document.querySelector('[data-chat]')?.focus(); } }, icon('close', 18))),
    list,
    h('form.chat-form', { onSubmit: e => { e.preventDefault(); send(ta.value); } }, ta,
      h('button.icon-btn.chat-send', { type: 'submit', 'aria-label': 'Send', disabled: busy }, icon('send', 18))));
  list.scrollTop = list.scrollHeight;
}

async function send(text) {
  text = String(text || '').trim();
  if (!text || busy) return;
  msgs.push({ role: 'user', content: text });
  const reply = { role: 'assistant', content: '', status: 'Thinking', actions: [] };
  msgs.push(reply);
  busy = true; draw();
  ctl = new AbortController();
  try {
    const history = msgs.filter(m => m !== reply && m.content).map(m => ({ role: m.role, content: m.content }));
    await streamFunction('otto-chat', { messages: history, stream: true }, ev => {
      if (ev.t === 'status') reply.status = ev.s;
      else if (ev.t === 'action') reply.actions.push({ id: ev.id, summary: ev.summary });
      else if (ev.t === 'done') { reply.content = ev.text || ''; reply.sources = ev.sources || []; if (ev.actions?.length && !reply.actions.length) reply.actions = ev.actions; }
      draw();
    }, { signal: ctl.signal });
    if (reply.actions.length) M.refresh();   // Otto changed something: redraw the map
  } catch (e) {
    if (e.name !== 'AbortError') reply.error = `Otto could not answer: ${e.message}`;
  } finally {
    reply.status = null; busy = false; keep(); if (!panel().hidden) { draw(); panel().querySelector('textarea')?.focus(); }
  }
}
