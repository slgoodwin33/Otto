// Theme + accent from the design tokens (css/tokens.css): <html data-theme="light|dark"> (none = follow the device)
// and data-accent (blue · teal · green · amber · violet · rose, and since Dec 21 indigo · sky · red · orange · fuchsia · olive · brown · graphite). index.html applies the saved choice before first paint.
const LS_THEME = 'otto.next.theme', LS_ACCENT = 'otto.next.accent';
export const THEMES = [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']];
// [key, name]; each swatch shows its colour from tokens.css by carrying data-accent="key" (see .ac-dot / .accent-dot)
export const ACCENTS = [['blue', 'Blue'], ['teal', 'Teal'], ['green', 'Green'],
  ['amber', 'Amber'], ['violet', 'Violet'], ['rose', 'Rose'],
  ['indigo', 'Indigo'], ['sky', 'Sky'], ['red', 'Red'], ['orange', 'Orange'], ['fuchsia', 'Fuchsia'], ['lime', 'Olive'], ['brown', 'Brown'], ['slate', 'Graphite']];
const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const media = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set();

export const getTheme = () => read(LS_THEME, 'system');
export const getAccent = () => read(LS_ACCENT, 'blue');
/** 'light' or 'dark', after following the device for 'system'. */
export const effectiveTheme = () => { const t = getTheme(); return t === 'system' ? (media.matches ? 'dark' : 'light') : t; };
export const onThemeChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };

export function applyTheme() {
  const el = document.documentElement, t = getTheme();
  if (t === 'system') delete el.dataset.theme; else el.dataset.theme = t;
  el.dataset.accent = getAccent();
  const bg = getComputedStyle(el).getPropertyValue('--bg-surface').trim();
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg || getComputedStyle(el).getPropertyValue(effectiveTheme() === 'dark' ? '--chrome-dark' : '--chrome-light').trim());
  listeners.forEach(fn => fn(effectiveTheme()));
}
export function setTheme(t) { try { localStorage.setItem(LS_THEME, t); } catch { /* ignore */ } applyTheme(); }
export function setAccent(a) { try { localStorage.setItem(LS_ACCENT, a); } catch { /* ignore */ } applyTheme(); }
media.addEventListener?.('change', () => { if (getTheme() === 'system') applyTheme(); });
