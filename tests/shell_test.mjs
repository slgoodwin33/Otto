// .119 GIS shell (TD-00183): global header, module tabs, page tabs, pages docked under the header.
//   node tests/shell_test.mjs          (WIDE=1 for iPad landscape 1180×820)
import { launch } from './harness.mjs';
const WIDE = !!process.env.WIDE, tag = process.env.TAG || (WIDE ? 'wide' : 'phone');
const T = await launch({ dsf: Number(process.env.DSF || 1), ...(WIDE ? { viewport:{ width:1180, height:820 }, mobile:false } : {}) });
const { page } = T, out = (...a) => console.log(...a);
const go = async (h, ms = 1400) => { await page.evaluate(h=>navigateTo(h), h); await page.waitForTimeout(ms); };
for(const [h, n] of [['#/today', 'home'], ['#/money', 'money'], ['#/money/txns', 'txns'], ['#/plan/today', 'plan'], ['#/people', 'people'], ['#/map', 'map']]){
  await go(h, h === '#/map' ? 3000 : 1400); await T.shot(`shell_${tag}_${n}`);
  out(n, '| hash', await page.evaluate(()=>location.hash), '| gx:', await page.evaluate(()=>{ const g = document.getElementById('gx'); if(!g) return 'none';
    const on = g.querySelector('[aria-current="page"]'), pg = g.querySelector('.gx-pages [aria-current="page"]'); return (on ? on.textContent.trim() : '-') + ' / ' + (pg ? pg.textContent.trim() : '-'); }));
  if(process.env.AXE) out('  axe:', JSON.stringify(await T.axe('#gx')));
}
await go('#/today', 800); await page.click('[data-gxmore]'); await page.waitForTimeout(300); await T.shot(`shell_${tag}_more`);
out('more menu:', await page.$$eval('#gxMenu button', b=>b.map(x=>x.textContent.trim()).join(', ')), '| axe:', JSON.stringify(await T.axe('#gx')));
await page.click('#gxMenu [data-gxgo="#/car"]'); await page.waitForTimeout(1200); out('car →', await page.evaluate(()=>location.hash), '| more tab:', await page.$eval('[data-gxmore]', e=>e.textContent.trim() + ' ' + e.getAttribute('aria-current')));
await page.click('[data-gxmore]'); await page.waitForTimeout(200); await page.click('#gxMenu [data-gxacct]'); await page.waitForTimeout(900); out('settings:', await page.$eval('[data-gxmore]', e=>e.textContent.trim()), '| hash', await page.evaluate(()=>location.hash));
await page.click('#gx .gx-mod[data-gxgo="#/money"]'); await page.waitForTimeout(900); out('money from settings:', await page.evaluate(()=>location.hash + ' sheet=' + sheetArea));
await page.keyboard.press('Escape'); await page.waitForTimeout(300); out('escape keeps page:', await page.evaluate(()=>location.hash));
out('errors:', T.errors.length ? JSON.stringify(T.errors.slice(0, 5), null, 1) : 'none');
await T.close();
