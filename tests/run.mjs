// OTTO browser test runner (old app, old/index.html). Fake test account + tests/fixtures.json only: every request
// outside localhost is answered by the harness or blocked, so nothing touches the real database.
//
//   node tests/run.mjs quick            Level 1, after each change: smoke test (sign-in, map loads, add a task)
//                                       + a click-through of only the modules the change touched + their feature tests
//   node tests/run.mjs quick --since origin/main   what "changed" means (default: uncommitted changes, else the last commit)
//   node tests/run.mjs full             Level 2, nightly / before a big release: smoke + click-through of every page
//                                       + every feature test, on phone (390×844) and iPad landscape (1180×820)
//   node tests/run.mjs quick --dry      print the plan without running it
//
// Failure screenshots: tests/__failures__/ (cleared at the start of each run). Exit code 1 if anything failed.
import { spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const args = process.argv.slice(2), level = args[0] || 'quick', dry = args.includes('--dry');
const since = args.includes('--since') ? args[args.indexOf('--since') + 1] : null;
if(!['quick', 'full'].includes(level)){ console.log('usage: node tests/run.mjs quick|full [--since <git ref>] [--dry]'); process.exit(2); }

// module key (as in GX_MODS / GX_MORE) → words in a changed line that mean "this module's pages were touched"
const MODULES = {
  today:     /renderHome|ia2Home|home2|\bHome\b|readings|toReview|highlights/,
  map:       /WORLD|world[A-Z]|maplibre|basemap|\blayer|gis\b/i,
  money:     /money|txn|transaction|budget|recurring|account|plaid|spend|balance|net ?worth|cash ?flow/i,
  todos:     /\bplan\b|PLAN_TABS|todo|task|quickAdd|project|backlog|upcoming/i,
  health:    /\bbody\b|BODY_TABS|health|sleep|mood|workout|steps|weight/i,
  food:      /kitchen|\bfood|pantry|recipe|grocer|receipt/i,
  assets:    /places|panelAssets|\basset|assetMap|location|timeline/i,
  people:    /people|person|contact|gift|birthday/i,
  documents: /DOC_TABS|document|\bdocs?\b|vault|passkey/i,
  closet:    /closet|wardrobe|outfit|laundry|clothing/i,
  car:       /\bcar\b|car[A-Z]|vehicle|fuel|jetta|odometer|\bvin\b/i,
  trips:     /\btrips?\b|vacation/i,
  school:    /school|course|transfer|deadline|education/i,
  apartments:/apartment|\bapt[A-Z]|aptMap|listing/i,
  drone:     /drone|flight|part ?107/i,
};
// feature tests and the words that should trigger them (they always run in full)
const FEATURES = [
  ['shell_test.mjs',            /\bgx[A-Z]|GX_|#gx|OTTO_GX|routeParts|navigateTo|applyRoute/],
  ['gis_test.mjs',              /WORLD|world[A-Z]|worldPanel|\blayer/i],
  ['map2d_test.mjs',            /WORLD|basemap|world[A-Z]/],
  ['d3_test.mjs',               /pitch|3D|extrusion|building/],
  ['ar_test.mjs',               /\bAR\b|camera|compass|radar/],
  ['nav_test.mjs',              /osrm|directions|turn|reroute|wakeLock|navStart/i],
  ['home_test.mjs',             /renderHome|ia2Home|home2/],
  ['review_test.mjs',           /review|replan|re-plan|deck/i],
  ['sources_test.mjs',          /source ?health|sourceHealth|stale/i],
  ['linked_test.mjs',           /linked|lnk[A-Z]/i],
  ['components_test.mjs',       /swipe|longPress|long press|sheet|drag/i],
  ['models_test.mjs',           /mdl[A-Z]|model-viewer|\.glb|models/i],
  ['apartments_layer_test.mjs', /apartment|\bapt[A-Z]|listing/i],
];
// changing these means anything could break: run the whole click-through
const EVERYTHING = /^(tests\/harness\.mjs|tests\/fixtures_gen\.py|tests\/setup\.sh)$/;

const git = (...a) => { try{ return execFileSync('git', a, { cwd:root, encoding:'utf8' }); }catch(e){ return ''; } };
function changes(){
  let base = since, diffArgs;
  if(!base){ const dirty = git('status', '--porcelain', '--', 'old', 'tests', 'index.html').trim(); base = dirty ? 'HEAD' : 'HEAD~1'; }
  diffArgs = ['diff', '-U0', base, '--', 'old', 'tests', 'index.html'];
  const diff = git(...diffArgs), files = [...new Set([...git('diff', '--name-only', base, '--', 'old', 'tests', 'index.html').split('\n'),
    ...git('ls-files', '--others', '--exclude-standard', '--', 'old', 'tests').split('\n')].filter(Boolean))];
  // changed lines plus each hunk's enclosing-function header
  const lines = diff.split('\n').filter(l=>/^[+-](?![+-])|^@@/.test(l)).join('\n');
  return { base, files, lines };
}

function plan(){
  const sizes = level === 'full' ? ['phone', 'wide'] : ['phone'];
  const steps = [];
  for(const s of sizes) steps.push({ file:'smoke_test.mjs', env:{ WIDE: s === 'wide' ? '1' : '' }, why:'essentials' });
  if(level === 'full'){
    for(const s of sizes) steps.push({ file:'clickthrough_test.mjs', env:{ WIDE: s === 'wide' ? '1' : '' }, why:'every page' });
    for(const [f] of FEATURES) steps.push({ file:f, env:{}, why:'feature' });
    return { steps };
  }
  const c = changes();
  const testFiles = c.files.filter(f=>/^tests\/[a-z0-9_]+_test\.mjs$/.test(f)).map(f=>path.basename(f)).filter(f=>FEATURES.some(x=>x[0] === f));
  const all = c.files.some(f=>EVERYTHING.test(f)) || /\bgx[A-Z]|GX_|OTTO_GX/.test(c.lines);
  const mods = all ? ['*'] : Object.keys(MODULES).filter(k=>MODULES[k].test(c.lines));
  if(mods.length) steps.push({ file:'clickthrough_test.mjs', env:{ ONLY: mods[0] === '*' ? '' : mods.join(',') }, why: mods[0] === '*' ? 'shell or harness changed: every page' : 'touched: ' + mods.join(', ') });
  const feats = new Set([...testFiles, ...FEATURES.filter(([, re])=>re.test(c.lines)).map(([f])=>f)]);
  for(const f of feats) if(f !== 'smoke_test.mjs' && f !== 'clickthrough_test.mjs') steps.push({ file:f, env:{}, why:'feature' });
  return { steps, c };
}

const P = plan();
if(P.c) console.log(`changes vs ${P.c.base}: ${P.c.files.join(', ') || 'none'}`);
console.log(`${level}: ${P.steps.length} step(s)\n` + P.steps.map(s=>`  ${s.file}${s.env.WIDE ? ' (iPad)' : ''}${s.env.ONLY ? ' ONLY=' + s.env.ONLY : ''}  — ${s.why}`).join('\n'));
if(dry) process.exit(0);

fs.rmSync(path.join(here, '__failures__'), { recursive:true, force:true });
const results = [], t0 = Date.now();
for(const s of P.steps){
  const t = Date.now(); process.stdout.write(`\n▶ ${s.file}${s.env.WIDE ? ' (iPad)' : ''}${s.env.ONLY ? ' ONLY=' + s.env.ONLY : ''}\n`);
  const r = spawnSync(process.execPath, [path.join(here, s.file)], { cwd:root, env:{ ...process.env, ...s.env }, encoding:'utf8', timeout:15 * 60 * 1000 });
  const out = (r.stdout || '') + (r.stderr || '');
  // older feature tests print results instead of asserting: treat FAIL lines, an "errors:" line that isn't "none" and a crash as failures
  const bad = r.status !== 0 || /^FAIL\b/m.test(out) || /^errors?:\s*(?!none\b)\S/im.test(out) || /\bpage errors?:\s*\[(?!\])/i.test(out);
  const fails = out.split('\n').filter(l=>/^FAIL\b|^errors?:\s*(?!none)\S|Error:/i.test(l)).slice(0, 8);
  console.log(bad ? fails.join('\n') || out.trim().split('\n').slice(-8).join('\n') : (/^PASS/m.test(out) ? out.split('\n').filter(l=>/^PASS/.test(l)).length + ' checks passed' : 'ran clean (no errors or FAIL lines)'));
  results.push({ ...s, ok:!bad, sec:Math.round((Date.now() - t) / 1000) });
}
const failed = results.filter(r=>!r.ok);
const shots = fs.existsSync(path.join(here, '__failures__')) ? fs.readdirSync(path.join(here, '__failures__')) : [];
console.log(`\n${'='.repeat(60)}\n${level.toUpperCase()}: ${results.length - failed.length}/${results.length} passed in ${Math.round((Date.now() - t0) / 1000)} s`);
for(const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'}  ${r.file}${r.env.WIDE ? ' (iPad)' : ''}${r.env.ONLY ? ' ONLY=' + r.env.ONLY : ''}  ${r.sec}s`);
if(shots.length) console.log(`failure screenshots (tests/__failures__/):\n` + shots.map(f=>'  ' + f).join('\n'));
process.exitCode = failed.length ? 1 : 0;
