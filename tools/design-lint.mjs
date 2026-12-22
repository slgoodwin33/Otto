#!/usr/bin/env node
// Design lint (docs/DESIGN.md): every screen uses the shared design tokens in next/css/tokens.css, never one-off values.
// Checks next/css/**/*.css (except tokens.css itself) and next/js/**/*.js. Exit code 1 lists every problem with file:line.
//   node tools/design-lint.mjs
// A line that must hold a literal (rare: say why) can end with the comment  design-lint: allow
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'next');
const tokensCss = fs.readFileSync(path.join(root, 'css', 'tokens.css'), 'utf8');
const TOKENS = new Set([...tokensCss.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map(m => m[1]));
// custom properties set per element at run time (a layer's colour on its swatch) or owned by a third-party element
const RUNTIME = new Set(['--c', '--poster-color', '--progress-bar-color']);   // --c set from JS; the others are <model-viewer>'s own
const NAMED = /(?<![\w-])(white|black|red|green|blue|gray|grey|yellow|orange|purple|pink|brown|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|gold|beige|tan|coral|crimson|indigo|violet)(?![\w-])/i;
const problems = [];
const say = (file, line, msg, text) => problems.push(`${path.relative(path.dirname(root), file)}:${line}  ${msg}  ${text.trim().slice(0, 120)}`);

// blank out comments, keeping line numbers
const noComments = src => src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));

function lintCss(file) {
  const src = fs.readFileSync(file, 'utf8'), clean = noComments(src).split('\n'), raw = src.split('\n');
  clean.forEach((line, i) => {
    if (/design-lint: allow/.test(raw[i])) return;
    const n = i + 1;
    for (const m of line.matchAll(/(?<![\w-])([a-z-]+)\s*:\s*([^;{}]+)/g)) {
      const [, prop, val] = m;
      if (/^\s*$/.test(val) || /^(hover|focus|active|not|has|is|where|root|first|last|nth|before|after|checked|disabled|focus-visible|focus-within|placeholder)/.test(prop) && !/;/.test(line.slice(m.index))) continue;
      if (/#[0-9a-fA-F]{3,8}\b/.test(val) || /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/.test(val)) say(file, n, 'colour: use a token', `${prop}: ${val}`);
      else if (/^(color|background|background-color|border|border-[a-z-]*color|border(-top|-right|-bottom|-left)?|outline|outline-color|fill|stroke|box-shadow|text-decoration-color|caret-color|accent-color)$/.test(prop) && NAMED.test(val)) say(file, n, 'colour: use a token', `${prop}: ${val}`);
      if (prop === 'font-size' && !/^\s*(var\(--text-|inherit|var\(--rail-label-size)/.test(val)) say(file, n, 'font-size: use --text-*', `${prop}: ${val}`);
      if (prop === 'font-weight' && !/^\s*(var\(--weight-|inherit)/.test(val)) say(file, n, 'font-weight: use --weight-*', `${prop}: ${val}`);
      if (prop === 'border-radius' && val.split(/\s+/).some(v => v && !/^(0|50%|inherit|var\(--radius[\w-]*\)|var\(--[\w-]+\))$/.test(v))) say(file, n, 'border-radius: use --radius-*', `${prop}: ${val}`);
      if (/^(padding|margin|gap|row-gap|column-gap)(-[a-z-]+)?$/.test(prop)) {
        const bad = [...val.matchAll(/(?<![\w.-])-?\d*\.?\d+(px|rem|em)\b/g)].map(x => x[0]).filter(v => !/^-?1px$/.test(v));
        if (bad.length) say(file, n, `spacing: use --space-* (${bad.join(' ')})`, `${prop}: ${val}`);
      }
      if (/^(transition|animation)(-duration|-delay)?$/.test(prop) && /(?<![\w-])\d*\.?\d+m?s\b/.test(val)) say(file, n, 'motion: use --duration-*', `${prop}: ${val}`);
    }
    for (const m of line.matchAll(/(?<![\w-])(--[a-zA-Z0-9_-]+)\s*:/g)) {
      if (!TOKENS.has(m[1]) && !RUNTIME.has(m[1])) say(file, n, `new custom property ${m[1]}: add it to tokens.css (component tokens) and docs/DESIGN.md`, line);
    }
  });
}

function lintJs(file) {
  const raw = fs.readFileSync(file, 'utf8').split('\n');
  raw.forEach((line, i) => {
    if (/design-lint: allow/.test(line) || /^\s*(\/\/|\*)/.test(line)) return;
    const code = line.replace(/\/\/.*$/, '');
    if (/['"`][^'"`]*#[0-9a-fA-F]{3,8}\b/.test(code) || /['"`][^'"`]*\b(rgba?|hsla?)\(/.test(code)) say(file, i + 1, 'colour in JS: read it with token() from js/tokens.js', line);
  });
}

const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
for (const f of walk(path.join(root, 'css'))) if (f.endsWith('.css') && path.basename(f) !== 'tokens.css') lintCss(f);   // module css files too
for (const f of walk(path.join(root, 'js'))) if (f.endsWith('.js')) lintJs(f);

if (problems.length) {
  console.log(`Design lint: ${problems.length} one-off value${problems.length === 1 ? '' : 's'} (rules: docs/DESIGN.md)`);
  problems.forEach(p => console.log('  ' + p));
  process.exitCode = 1;
} else console.log('Design lint: every value comes from the design tokens');
