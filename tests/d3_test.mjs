// .117 2D ↔ 3D (TD-00178): the 3D button tilts the camera and buildings rise with the tilt (height factor follows pitch),
// gestures unlock only in 3D, 2D flattens and locks north-up again; survives a basemap switch.   node tests/d3_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from './harness.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('python3', [path.join(here, 'fixtures_gen.py')], { stdio:'ignore' });
const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures.json'), 'utf8'));
const T = await launch({ dsf: Number(process.env.DSF || 1), fixtures: fx });
const { page } = T, out = (...a) => console.log(...a);
await page.evaluate(()=>{ try{ localStorage.removeItem('otto.world.layers'); }catch(e){} navigateTo('#/map'); });
await page.waitForFunction(()=>WORLD.ready && WORLD.data, null, { timeout:30000 }); await page.waitForTimeout(800);
const st = () => page.evaluate(()=>{ const m = WORLD.map, h = m.getLayer('w-3d') ? m.getPaintProperty('w-3d', 'fill-extrusion-height') : null;
  return { pitch:+m.getPitch().toFixed(1), bearing:+m.getBearing().toFixed(1), maxPitch:m.getMaxPitch(), k: WORLD._k3 == null ? null : +WORLD._k3.toFixed(2), h: h ? JSON.stringify(h) : null, rotate:m.dragRotate.isEnabled(), touchPitch:m.touchPitch.isEnabled(), btn: document.querySelector('[data-w3d]').innerText + '/' + document.querySelector('[data-w3d]').getAttribute('aria-pressed') }; });
out('2D:', JSON.stringify(await st()));
await page.click('[data-w3d]'); const samples = [];
for(let i = 0; i < 8; i++){ await page.waitForTimeout(200); const s = await st(); samples.push(`${s.pitch}°→${s.k}`); }
out('rising:', samples.join('  ')); await page.waitForTimeout(600);
out('3D:', JSON.stringify(await st())); await T.shot('d3_on'); out('axe rail:', JSON.stringify(await T.axe('#wRail')));
await page.click('[data-wbasemenu]'); await page.waitForTimeout(200); await page.click('[data-wbase="light"]'); await page.waitForTimeout(2000);
out('light keeps 3D:', JSON.stringify(await st()), '| layer', await page.evaluate(()=>!!WORLD.map.getLayer('w-3d')));
await page.click('[data-w3d]'); const s2 = []; for(let i = 0; i < 7; i++){ await page.waitForTimeout(200); const s = await st(); s2.push(`${s.pitch}°→${s.k}`); }
out('flattening:', s2.join('  ')); await page.waitForTimeout(600); out('2D again:', JSON.stringify(await st()));
await page.click('[data-wbasemenu]'); await page.waitForTimeout(200); await page.click('[data-wbase="dark"]'); await page.waitForTimeout(1500);
out('reload remembers:', await page.evaluate(()=>JSON.parse(localStorage.getItem('otto.world.layers')).d3));
out('errors:', T.errors.length ? JSON.stringify(T.errors, null, 1) : 'none');
await T.close();
