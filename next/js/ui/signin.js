// Sign-in over the map. The new database has its own accounts: the first time, create the
// account here (or in the Supabase dashboard), then turn off sign-ups (see next/README.md).
import { h, clear } from '../util.js';
import { signIn, signUp } from '../api.js';

export function showSignIn(host) {
  host.hidden = false;
  let mode = 'in';
  const msg = h('p.form-msg', { role: 'alert' });
  const email = h('input', { type: 'email', id: 'si-email', autocomplete: 'username', required: true });
  const pass = h('input', { type: 'password', id: 'si-pass', autocomplete: 'current-password', required: true, minlength: 8 });
  const submit = h('button.btn.primary', { type: 'submit' }, 'Sign in');
  const toggle = h('button.link', { type: 'button' }, 'First time? Create the account');
  const title = h('h1', 'Sign in to Otto');
  toggle.addEventListener('click', () => {
    mode = mode === 'in' ? 'up' : 'in';
    title.textContent = mode === 'in' ? 'Sign in to Otto' : 'Create your Otto account';
    submit.textContent = mode === 'in' ? 'Sign in' : 'Create account';
    toggle.textContent = mode === 'in' ? 'First time? Create the account' : 'Have an account? Sign in';
    pass.autocomplete = mode === 'in' ? 'current-password' : 'new-password';
    msg.textContent = '';
  });
  const form = h('form.signin-card', { onSubmit: async e => {
    e.preventDefault();
    submit.disabled = true; msg.textContent = '';
    try {
      if (mode === 'in') await signIn(email.value.trim(), pass.value);
      else {
        const r = await signUp(email.value.trim(), pass.value);
        if (!r.confirmed) msg.textContent = 'Check your email to confirm the account, then sign in.';
      }
    } catch (err) { msg.textContent = err.message; }
    finally { submit.disabled = false; }
  } },
    h('div.brand-mark', { 'aria-hidden': 'true' }),
    title,
    h('p.muted', 'The new Otto: a map with everything on it.'),
    h('label', { for: 'si-email' }, 'Email'), email,
    h('label', { for: 'si-pass' }, 'Password'), pass,
    submit, msg, toggle);
  clear(host, form);
  setTimeout(() => email.focus(), 50);
}

export function hideSignIn(host) { host.hidden = true; host.replaceChildren(); }
