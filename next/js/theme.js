// Theme + accent from the design tokens (css/tokens.css): <html data-theme="light|dark"> (none = follow the device)
// and data-accent (blue · teal · green · amber · violet · rose, and since Dec 21 indigo · sky · red · orange · fuchsia · olive · brown · graphite). index.html applies the saved choice before first paint.
const LS_THEME = 'otto.next.theme', LS_ACCENT = 'otto.next.accent';
export const THEMES = [['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']];
export const ACCENTS = [['blue', 'Blue', '#2563EB', '#6FA8FF'], ['teal', 'Teal', '#0F766E', '#3CC7B8'], ['green', 'Green', '#15803D', '#5CCB82'],
  ['amber', 'Amber', '#B45309', '#F2B54A'], ['violet', 'Violet', '#6D4AE0', '#A992FF'], ['rose', 'Rose', '#C0265A', '#FF85A8'],
  ['indigo', 'Indigo', '#4338CA', '#8B93FF'], ['sky', 'Sky', '#0369A1', '#5CC3F5'], ['red', 'Red', '#C42B2B', '#FF8A80'], ['orange', 'Orange', '#C2410C', '#FF9F5A'], ['fuchsia', 'Fuchsia', '#A21CAF', '#EE8BFF'], ['lime', 'Olive', '#4D7C0F', '#A3D65C'], ['brown', 'Brown', '#8A4B26', '#D9A27A'], ['slate', 'Graphite', '#475569', '#A7B4C6']];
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
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg || (effectiveTheme() === 'dark' ? '#15181D' : '#FFFFFF'));
  listeners.forEach(fn => fn(effectiveTheme()));
}
export function setTheme(t) { try { localStorage.setItem(LS_THEME, t); } catch { /* ignore */ } applyTheme(); }
export function setAccent(a) { try { localStorage.setItem(LS_ACCENT, a); } catch { /* ignore */ } applyTheme(); }
media.addEventListener?.('change', () => { if (getTheme() === 'system') applyTheme(); });
