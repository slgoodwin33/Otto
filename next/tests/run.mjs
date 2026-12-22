// Runs the design lint, then every browser test in next/tests on iPhone size and desktop size. Exit code 1 if any fails.
//   node next/tests/run.mjs            (all)      node next/tests/run.mjs bank gis   (just those)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv.slice(2);
const tests = fs.readdirSync(here).filter(f => f.endsWith('_test.mjs') && (!only.length || only.some(o => f.startsWith(o))));
let failed = [];
// design lint first (docs/DESIGN.md): one-off values fail the run like a broken test
{
  const r = spawnSync(process.execPath, [path.join(here, '..', '..', 'tools', 'design-lint.mjs')], { encoding: 'utf8' });
  console.log(`${r.status === 0 ? '✓' : '✗'} design lint: ${(r.stdout || '').trim().split('\n')[0]}`);
  if (r.status !== 0) { failed.push('design lint'); console.log((r.stdout || '').split('\n').slice(1).join('\n')); }
}
for (const t of tests) for (const wide of ['0', '1']) {
  const r = spawnSync(process.execPath, [path.join(here, t)], { env: { ...process.env, WIDE: wide }, encoding: 'utf8', timeout: 600000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const last = out.trim().split('\n').pop();
  console.log(`${r.status === 0 ? '✓' : '✗'} ${t} ${wide === '1' ? 'desktop' : 'phone'}: ${last}`);
  if (r.status !== 0) { failed.push(`${t} (${wide === '1' ? 'desktop' : 'phone'})`); console.log(out.split('\n').filter(l => l.includes('✗')).join('\n')); }
}
console.log(failed.length ? `\n${failed.length} failed: ${failed.join(', ')}` : '\nall passed');
process.exit(failed.length ? 1 : 0);
