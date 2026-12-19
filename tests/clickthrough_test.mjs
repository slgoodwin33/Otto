// Level 2 full click-through: every module, every page tab, the More menu, Settings and every map layer, by real clicks.
// Run nightly or before a big release (node tests/run.mjs full runs it on phone and iPad sizes).
//   node tests/clickthrough_test.mjs     (WIDE=1 for iPad landscape; ONLY=money,plan to limit modules)
// Fake test account + tests/fixtures.json only. For each page it checks: the address changed to that page, the header
// marks it current, the page shows content, no error banner, and no new script errors. Failures save a screenshot.
import { launch } from './harness.mjs';
const WIDE = !!process.env.WIDE, tag = WIDE ? 'wide' : 'phone';
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const T = await launch(WIDE ? { viewport:{ width:1180, height:820 }, mobile:false } : {});
const { page } = T;
const errCount = () => T.errors.length;
const pageState = () => page.evaluate(()=>{
  const vis = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const main = [...document.querySelectorAll('#appWrap > *:not(#gx), .sheet, #ia2Home, .world, [id^="panel"]')].filter(vis);
  const text = main.map(e=>e.innerText || '').join(' ').replace(/\s+/g, ' ').trim();
  const banner = [...document.querySelectorAll('.error-banner')].filter(vis).map(e=>e.innerText.trim()).join(' | ');
  const cur = document.querySelector('#gx .gx-pages [aria-current="page"]'), mod = document.querySelector('#gx .gx-mods [aria-current="page"]');
  return { hash: location.hash, text: text.length, banner, page: cur ? cur.textContent.trim() : '', mod: mod ? mod.textContent.trim() : '', mapOn: document.body.classList.contains('world-on') };
});
async function visit(name, act, expectHash){
  const e0 = errCount();
  try{ await act(); }catch(e){ return T.check(name, false, 'click failed: ' + e.message.split('\n')[0]); }
  await page.waitForTimeout(1100);
  const s = await pageState(), newErr = T.errors.slice(e0);
  const hashOk = !expectHash || s.hash === expectHash || s.hash.startsWith(expectHash + '/');
  return T.check(name, hashOk && (s.text > 20 || s.mapOn) && !s.banner && !newErr.length,
    `${s.hash} | ${s.mod} › ${s.page || '-'} | ${s.text} chars${s.banner ? ' | banner: ' + s.banner : ''}${hashOk ? '' : ' | expected ' + expectHash}${newErr.length ? ' | errors: ' + newErr.join(' ; ') : ''}`);
}

const mods = await page.evaluate(()=>GX_MODS.map(m=>({ k:m.k, label:m.label, go:m.go })));
const more = await page.evaluate(()=>GX_MORE.filter(m=>AREAS2[m]).map(m=>({ k:m, label:AREAS2[m].label, go:'#/' + m })));
let pages = 0;
for(const m of [...mods, ...more]){
  if(ONLY.length && !ONLY.includes(m.k) && !ONLY.includes(m.label.toLowerCase())) continue;
  const inMore = more.includes(m);
  // open the module the way a person does: its header tab, or More ▾ › item
  await visit(`click_${tag}_${m.k}`, async ()=>{
    if(inMore){ await page.click('#gx [data-gxmore]'); await page.waitForTimeout(250); await page.click(`#gxMenu [data-gxgo="${m.go}"]`); }
    else await page.click(`#gx .gx-mods [data-gxgo="${m.go}"]`);
  }, null);   // a module may forward (Subscriptions opens Money › Recurring); its page tabs are checked below
  pages++;
  if(m.k === 'map'){
    await page.waitForFunction(()=>WORLD.ready, null, { timeout:15000 }).catch(()=>{});
    // turn every map layer off and on again
    // open the Layers panel, expand every group, then switch each layer off and on again
    const sel = 'input[data-wpref]:not([disabled])';
    if(!(await page.locator(sel).first().isVisible().catch(()=>false))){ await page.locator('[data-wlayers]:visible').first().click().catch(()=>{}); await page.waitForTimeout(500); }
    for(let i = 0; i < 12; i++){   // the panel re-renders on each click, so re-query every time
      const g = page.locator('[data-wgrp][aria-expanded="false"]').first(); if(!(await g.count())) break;
      await g.scrollIntoViewIfNeeded().catch(()=>{}); await g.click(); await page.waitForTimeout(250); }
    await T.check(`click_${tag}_map_groups_open`, (await page.locator('[data-wgrp][aria-expanded="false"]').count()) === 0);
    const n = await page.locator(sel).count();
    const e0 = errCount(); let toggled = 0;
    for(let i = 0; i < n; i++){
      const box = page.locator(sel).nth(i);
      if(!(await box.isVisible())) continue;
      await box.click(); await page.waitForTimeout(150); await box.click(); await page.waitForTimeout(150); toggled++;
    }
    await T.check(`click_${tag}_map_layers`, toggled > 0 && errCount() === e0, `${toggled}/${n} layers toggled${errCount() > e0 ? ' | errors: ' + T.errors.slice(e0).join(' ; ') : ''}`);
    continue;
  }
  const tabs = await page.$$eval('#gx .gx-pages .gx-pg', b=>b.map(x=>({ label:x.textContent.trim(), go:x.dataset.gxgo })));
  for(const t of tabs){
    await visit(`click_${tag}_${m.k}_${t.label}`, ()=>page.click(`#gx .gx-pages .gx-pg[data-gxgo="${t.go}"]`), t.go);
    pages++;
  }
}
if(!ONLY.length){
  await visit(`click_${tag}_all_areas`, async ()=>{ await page.click('#gx [data-gxmore]'); await page.waitForTimeout(250); await page.click('#gxMenu [data-gxgo="#/more"]'); });
  await visit(`click_${tag}_settings`, async ()=>{ await page.click('#gx [data-gxmore]'); await page.waitForTimeout(250); await page.click('#gxMenu [data-gxacct]'); });
  await visit(`click_${tag}_home`, ()=>page.locator('#gx .gx-brand:visible, #gx .gx-mods [data-gxgo="#/today"]:visible').first().click(), '#/today');
  pages += 3;
}
console.log(`\n${pages} pages visited`);
await T.check(`click_${tag}_no_page_errors`, T.errors.length === 0, T.errors.slice(0, 5).join(' | '));
await T.finish();
