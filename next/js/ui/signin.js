// Sign-in over the map, with the same account as before (Personal Database). One user: no sign-up here.
// "Forgot password?" emails a reset link; the link comes back with a short sign-in to set a new password.
import { h, clear } from '../util.js';
import { signIn, sendPasswordReset, setPassword } from '../api.js';

export function showSignIn(host, { recovering = false, onPasswordSet } = {}) {
  host.hidden = false;
  if (recovering) return newPasswordForm(host, onPasswordSet);
  let mode = 'in';
  const msg = h('p.form-msg', { role: 'alert' });
  const email = h('input', { type: 'email', id: 'si-email', autocomplete: 'username', required: true });
  const pass = h('input', { type: 'password', id: 'si-pass', autocomplete: 'current-password', required: true });
  const passLabel = h('label', { for: 'si-pass' }, 'Password');
  const submit = h('button.btn.primary', { type: 'submit' }, 'Sign in');
  const title = h('h1', 'Sign in to Otto');
  const sub = h('p.muted', 'Use the email and password you sign in to Otto with.');
  const toggle = h('button.link', { type: 'button' }, 'Forgot password?');
  toggle.addEventListener('click', () => {
    mode = mode === 'in' ? 'forgot' : 'in';
    const forgot = mode === 'forgot';
    title.textContent = forgot ? 'Reset your password' : 'Sign in to Otto';
    sub.textContent = forgot ? 'Otto emails you a link. Open it on this device to choose a new password.' : 'Use the email and password you sign in to Otto with.';
    submit.textContent = forgot ? 'Email me a link' : 'Sign in';
    toggle.textContent = forgot ? 'Back to sign in' : 'Forgot password?';
    pass.hidden = passLabel.hidden = forgot; pass.required = !forgot;
    msg.textContent = '';
  });
  const form = h('form.signin-card', { onSubmit: async e => {
    e.preventDefault();
    submit.disabled = true; msg.textContent = '';
    try {
      if (mode === 'in') await signIn(email.value.trim(), pass.value);
      else { await sendPasswordReset(email.value.trim()); msg.textContent = 'If that email has an Otto account, a reset link is on its way. Check your inbox (and spam).'; }
    } catch (err) { msg.textContent = err.message; }
    finally { submit.disabled = false; }
  } },
    h('div.brand-mark', { 'aria-hidden': 'true' }), title, sub,
    h('label', { for: 'si-email' }, 'Email'), email, passLabel, pass,
    submit, msg, toggle);
  clear(host, form);
  setTimeout(() => email.focus(), 50);
}

function newPasswordForm(host, onDone) {
  const msg = h('p.form-msg', { role: 'alert' });
  const p1 = h('input', { type: 'password', id: 'np-1', autocomplete: 'new-password', required: true, minlength: 8 });
  const p2 = h('input', { type: 'password', id: 'np-2', autocomplete: 'new-password', required: true, minlength: 8 });
  const submit = h('button.btn.primary', { type: 'submit' }, 'Save new password');
  const form = h('form.signin-card', { onSubmit: async e => {
    e.preventDefault();
    if (p1.value !== p2.value) { msg.textContent = 'The two passwords don\'t match.'; return; }
    submit.disabled = true; msg.textContent = '';
    try { await setPassword(p1.value); onDone?.(); }
    catch (err) { msg.textContent = err.message; submit.disabled = false; }
  } },
    h('div.brand-mark', { 'aria-hidden': 'true' }), h('h1', 'Choose a new password'),
    h('p.muted', 'At least 8 characters. Your password manager can suggest one.'),
    h('label', { for: 'np-1' }, 'New password'), p1, h('label', { for: 'np-2' }, 'Type it again'), p2, submit, msg);
  clear(host, form);
  setTimeout(() => p1.focus(), 50);
}

export function hideSignIn(host) { host.hidden = true; host.replaceChildren(); }
