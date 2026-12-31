// The account button (header, top right) opens a small settings card (Samuel, Dec 21: "not straight to admin"):
// who is signed in, theme, accent colour, a link to all settings, sign out.
import { h, clear, icon, toast } from '../util.js';
import { currentUser, signOut } from '../api.js';
import { THEMES, ACCENTS, getTheme, getAccent, setTheme, setAccent, effectiveTheme } from '../theme.js';
import { APP_BUILD } from '../config.js';

let card = null, anchor = null;
const outside = e => { if (card && !card.contains(e.target) && !anchor.contains(e.target)) close(); };
const onKey = e => { if (e.key === 'Escape' && card) { e.preventDefault(); e.stopPropagation(); close(true); } };
function close(focus) {
  card?.remove(); card = null;
  anchor?.setAttribute('aria-expanded', 'false');
  document.removeEventListener('pointerdown', outside, true);
  document.removeEventListener('keydown', onKey, true);
  if (focus) anchor?.focus();
}
export function toggleAccountCard(btn, nav) {
  if (card) return close(true);
  anchor = btn;
  card = h('div.account-card', { role: 'dialog', 'aria-label': 'Account and settings' });
  const draw = () => clear(card,
    h('div.ac-who', h('span.ac-avatar', { 'aria-hidden': 'true' }, icon('user', 18)),
      h('div', h('p.ac-name', 'Signed in'), h('p.ac-mail', currentUser()?.email || '—'))),
    h('p.form-label#acTheme', 'Theme'),
    h('div.seg', { role: 'radiogroup', 'aria-labelledby': 'acTheme' }, THEMES.map(([k, l]) =>
      h('button.seg-opt', { type: 'button', role: 'radio', 'aria-checked': String(getTheme() === k), onClick: () => { setTheme(k); draw(); } }, l))),
    h('p.form-label#acAccent', 'Accent colour'),
    h('div.ac-accents', { role: 'radiogroup', 'aria-labelledby': 'acAccent' }, ACCENTS.map(([k, l]) =>
      h('button.ac-dot', { type: 'button', role: 'radio', 'aria-checked': String(getAccent() === k), 'aria-label': l, title: l,
        'data-accent': k, onClick: () => { setAccent(k); draw(); } }))),
    h('div.ac-links',
      h('a.ac-link', { href: '#/admin/overview', onClick: () => close() }, icon('sliders', 18), 'Administration', icon('right', 16)),
      h('a.ac-link', { href: '#/admin/settings', onClick: () => close() }, icon('settings', 18), 'All settings', icon('right', 16)),
      h('button.ac-link', { type: 'button', onClick: () => { close(); signOut(); toast('Signed out'); } }, icon('left', 18), 'Sign out')),
    h('p.ac-build', APP_BUILD));
  draw();
  document.body.append(card);
  const r = btn.getBoundingClientRect();
  card.style.top = `${Math.round(r.bottom + 6)}px`;
  card.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
  btn.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', onKey, true);
  card.querySelector('[aria-checked=true]')?.focus();
}
