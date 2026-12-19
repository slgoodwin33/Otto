// Shared Playwright harness (repo-relative; replaces the old chat-sandbox paths). Node + the preinstalled Chromium.
//   node tests/plan_test.mjs        (each *_test.mjs imports { launch } from here)
// - serves old/index.html (the old app) from http://localhost:8765 (passkeys need a secure origin), with iPhone safe areas 47/34 px
// - routes Supabase REST to tests/fixtures.json (python3 tests/fixtures_gen.py), honouring eq/gte/lte/gt/lt/is/in filters
//   and select=… is ignored (fixtures already mirror the real selects); PATCH/POST/DELETE are recorded in `writes`
// - Leaflet and axe-core come from tests/.cache (npm pack, see setup.sh)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const cache = path.join(here, '.cache'), shots = path.join(here, '__screens__'), fails = path.join(here, '__failures__');
fs.mkdirSync(shots, { recursive:true });
// test account: only this fake login works, and every request outside localhost is answered here or aborted,
// so no test can reach the real Supabase project or touch Samuel's records
export const TEST_LOGIN = { email:'zz-test@example.com', password:'ZZ-test-password' };

function ensureDeps(){
  const lf = path.join(cache, 'leaflet-1.9.4/package/dist/leaflet.js'), axe = path.join(cache, 'axe-core-4.10.2/package/axe.min.js');
  if(!fs.existsSync(lf) || !fs.existsSync(axe) || !fs.existsSync(path.join(cache, 'maplibre-gl-5.24.0/package/dist/maplibre-gl.js')) || !fs.existsSync(path.join(cache, 'model-viewer-4.4.0/package/dist/model-viewer.min.js'))) execFileSync('sh', [path.join(here, 'setup.sh')], { stdio:'inherit' });
  return { lfDir: path.dirname(lf), axe: fs.readFileSync(axe, 'utf8') };
}

function serve(port = 8765){
  let html = fs.readFileSync(path.join(root, 'old', 'index.html'), 'utf8');
  html = html.replace(/env\(safe-area-inset-top(?:,\s*0px)?\)/g, '47px').replace(/env\(safe-area-inset-bottom(?:,\s*0px)?\)/g, '34px')
             .replace('<script src="https://cdn.plaid.com/link/v2/stable/link-initialize.js"></script>', '');
  const srv = http.createServer((req, res)=>{
    const u = req.url.split('?')[0];
    if(u === '/' || u === '/index.html'){ res.writeHead(200, { 'content-type':'text/html; charset=utf-8' }); return res.end(html); }
    const f = path.join(root, decodeURIComponent(u)); if(f.startsWith(root) && fs.existsSync(f) && fs.statSync(f).isFile()){ res.writeHead(200); return res.end(fs.readFileSync(f)); }
    res.writeHead(404); res.end();
  });
  return new Promise(r=>srv.listen(port, ()=>r(srv)));
}

// minimal PostgREST filter emulation
function filterRows(rows, params){
  let out = rows;
  for(const [k, v] of params){
    if(['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) continue;
    const m = /^(not\.)?(eq|neq|gte|lte|gt|lt|is|in|like|ilike)\.(.*)$/s.exec(v); if(!m) continue;
    const [, neg, op, raw] = m; const get = r => k.split('->')[0] in r ? r[k] : undefined;
    const test = r => { const x = get(r); if(x === undefined) return true;
      switch(op){ case 'eq': return String(x) === raw; case 'neq': return String(x) !== raw;
        case 'gte': return String(x) >= raw; case 'lte': return String(x) <= raw; case 'gt': return String(x) > raw; case 'lt': return String(x) < raw;
        case 'is': return raw === 'null' ? x == null : raw === 'true' ? x === true : raw === 'false' ? x === false : true;
        case 'in': return raw.replace(/^\(|\)$/g, '').split(',').map(s=>s.replace(/^"|"$/g, '')).includes(String(x));
        default: return true; } };
    out = out.filter(r => neg ? !test(r) : test(r));
  }
  const order = params.get('order');
  if(order){ const [col, dir] = order.split(',')[0].split('.'); out = [...out].sort((a, b)=>{ const x = a[col], y = b[col]; if(x == y) return 0; if(x == null) return 1; if(y == null) return -1; return (x < y ? -1 : 1) * (dir === 'desc' ? -1 : 1); }); }
  const lim = Number(params.get('limit')); if(lim) out = out.slice(0, lim);
  return out;
}

export async function launch({ dsf = 1, fixtures = null, today = null, reducedMotion = false, viewport = null, mobile = true, signedIn = true } = {}){
  const { lfDir, axe } = ensureDeps();
  execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { env:{ ...process.env, ...(today ? { OTTO_TODAY: today } : {}) }, stdio:'ignore' });
  const fx = fixtures || JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
  const srv = await serve();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: viewport || { width:390, height:844 }, deviceScaleFactor:dsf, isMobile:mobile, hasTouch:mobile, timezoneId:'America/New_York', reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errors = [], writes = [];
  // any script error in any test saves a screenshot of that moment: tests/__failures__/<test>-pageerror-<n>.png
  const testName = path.basename(process.argv[1] || 'test', '.mjs') + (process.env.WIDE ? '-wide' : '');
  page.on('pageerror', e=>{ errors.push(String(e).slice(0, 300)); if(errors.length <= 3){ fs.mkdirSync(fails, { recursive:true }); page.screenshot({ path:path.join(fails, `${testName}-pageerror-${errors.length}.png`) }).catch(()=>{}); } });
  page.on('console', m=>{ if(m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push('console: ' + m.text().slice(0, 300)); });
  page.on('dialog', d=>d.accept());
  await page.route('**/*', async r=>{
    const u = r.request().url();
    if(u.startsWith('http://localhost:8765') || u.startsWith('data:')) return r.continue();
    if(u.includes('unpkg.com/maplibre-gl')){ const f = path.join(cache, 'maplibre-gl-5.24.0/package/dist', u.split('/dist/')[1].split('?')[0]); return fs.existsSync(f) ? r.fulfill({ path:f, contentType: f.endsWith('.css') ? 'text/css' : 'application/javascript' }) : r.abort(); }
    if(/tiles\.openfreemap\.org\/styles\//.test(u)) return r.fulfill({ status:200, contentType:'application/json', body:JSON.stringify({ version:8, glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources:{}, layers:[{ id:'background', type:'background', paint:{ 'background-color':'#111' } }] }) });
    if(/openfreemap|elevation-tiles|open-meteo|nominatim/.test(u)) return r.fulfill({ status:404, body:'' });
    if(u.includes('unpkg.com/leaflet')){ const f = path.join(lfDir, u.split('/dist/')[1].split('?')[0]); return r.fulfill({ path:f, contentType: f.endsWith('.css') ? 'text/css' : 'application/javascript' }); }
    if(!u.includes('supabase.co')) return r.abort();
    if(u.includes('/functions/v1/')) return r.fulfill({ status:200, contentType:'application/json', body:JSON.stringify({ text:'Briefing.' }) });
    if(u.includes('/auth/v1/token')){
      let b = {}; try{ b = JSON.parse(r.request().postData() || '{}'); }catch(e){}
      const ok = /grant_type=refresh_token/.test(u) ? !!b.refresh_token : b.email === TEST_LOGIN.email && b.password === TEST_LOGIN.password;
      return r.fulfill(ok ? { status:200, contentType:'application/json', body:JSON.stringify({ access_token:'zz-test-token', refresh_token:'zz-test-refresh', expires_in:3600, expires_at:Math.floor(Date.now()/1000) + 3600, token_type:'bearer', user:{ email:TEST_LOGIN.email } }) }
                         : { status:400, contentType:'application/json', body:JSON.stringify({ error:'invalid_grant', error_description:'Invalid login credentials' }) });
    }
    if(u.includes('/auth/v1/')) return r.fulfill({ status:200, contentType:'application/json', body:'{}' });
    const url = new URL(u), m = /\/rest\/v1\/(?:rpc\/)?([a-z_0-9]+)/.exec(url.pathname), t = m ? m[1] : '', method = r.request().method();
    if(method !== 'GET' && method !== 'HEAD'){
      let body = null; try{ body = JSON.parse(r.request().postData() || 'null'); }catch(e){}
      writes.push({ method, table:t, query:url.search, body });
      if(method === 'POST'){ const rows = (Array.isArray(body) ? body : [body]).map((x, i)=>({ id:900 + writes.length + i, ...x })); return r.fulfill({ status:201, contentType:'application/json', body:JSON.stringify(rows) }); }
      return r.fulfill({ status:204, body:'' });
    }
    return r.fulfill({ status:200, contentType:'application/json', body:JSON.stringify(filterRows(fx[t] || [], url.searchParams)) });
  });
  await page.goto('http://localhost:8765/');
  if(signedIn){
    await page.evaluate(()=>{ session = { access_token:'t', refresh_token:'r', expires_at:Math.floor(Date.now()/1000) + 3600, user:{ email:'owner@example.com' } }; showApp(); });
    await page.waitForTimeout(1800);
  } else await page.waitForTimeout(600);
  const failures = [];
  const api = {
    page, ctx, browser, errors, writes, fx, failures,
    // check(name, ok, detail): records a pass/fail line; a failure saves a screenshot to tests/__failures__/<name>.png
    async check(name, ok, detail = ''){
      const line = `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + String(detail).slice(0, 300) + ')' : ''}`; console.log(line);
      if(!ok){ fs.mkdirSync(fails, { recursive:true }); const f = path.join(fails, name.replace(/[^a-z0-9._-]+/gi, '_').slice(0, 80) + '.png');
        try{ await page.screenshot({ path:f }); }catch(e){} failures.push({ name, detail, shot:path.relative(root, f) }); }
      return ok;
    },
    // end of a test file: print the summary and set the exit code (1 if anything failed)
    async finish(){
      await browser.close(); srv.close();
      console.log(failures.length ? `\n${failures.length} failed; screenshots:\n` + failures.map(f=>'  ' + f.shot).join('\n') : '\nall checks passed');
      process.exitCode = failures.length ? 1 : 0;
    },
    async shot(name){ const f = path.join(shots, name + '.png'); await page.screenshot({ path:f }); return f; },
    async axe(include = 'body'){
      await page.addScriptTag({ content:axe });
      return page.evaluate(async inc=>{ const r = await axe.run(inc, { runOnly:{ type:'tag', values:['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
        return r.violations.map(v=>({ id:v.id, impact:v.impact, n:v.nodes.length, help:v.help, nodes:v.nodes.slice(0, 4).map(n=>n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\n').slice(1, 2).join(' ')) })); }, include);
    },
    // touch gestures through CDP (Playwright has no touch-move API)
    async touch(points, { hold = 0, step = 16 } = {}){
      const cdp = await ctx.newCDPSession(page);
      const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x:p[0], y:p[1] }] : [] });
      await send('touchStart', points[0]); if(hold) await page.waitForTimeout(hold);
      for(let i = 1; i < points.length; i++){ await send('touchMove', points[i]); await page.waitForTimeout(step); }
      await send('touchEnd'); await cdp.detach();
    },
    async close(){ await browser.close(); srv.close(); }
  };
  return api;
}
// interpolate a straight drag into n points
export const path2 = (a, b, n = 12) => Array.from({ length:n + 1 }, (_, i)=>[a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
