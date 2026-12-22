// Read design tokens (css/tokens.css) from JavaScript: the map, canvas drawings and three.js need real colour values,
// so they read them here instead of holding their own (docs/DESIGN.md: no one-off values, in CSS or JS).
const root = () => getComputedStyle(document.documentElement);
export function token(name) { return root().getPropertyValue(name).trim(); }
export function tokens(...names) { const cs = root(); return names.map(n => cs.getPropertyValue(n).trim()); }
