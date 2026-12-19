// Level 1 smoke test: the essentials, run after every change (node tests/run.mjs quick runs it for you).
//   node tests/smoke_test.mjs            (WIDE=1 for iPad landscape)
// Uses only the fake test account (TEST_LOGIN) and tests/fixtures.json: nothing reaches the real database.
// 1. sign in through the real login form (a wrong password is refused first)
// 2. the map loads (MapLibre ready, layers panel listed)
// 3. add a task from Plan › Today (the app POSTs a todos row with that title and shows it)
import { launch, TEST_LOGIN } from './harness.mjs';
const WIDE = !!process.env.WIDE;
const T = await launch({ signedIn:false, ...(WIDE ? { viewport:{ width:1180, height:820 }, mobile:false } : {}) });
const { page } = T, tag = WIDE ? 'wide' : 'phone';
const go = async (h, ms = 1400) => { await page.evaluate(h=>navigateTo(h), h); await page.waitForTimeout(ms); };

// 1. sign-in
await T.check(`smoke_${tag}_login_screen`, await page.isVisible('#loginForm'), 'login form shown when signed out');
await page.fill('#loginEmail', TEST_LOGIN.email); await page.fill('#loginPassword', 'wrong-password'); await page.click('#loginBtn');
await page.waitForTimeout(600);
const err = await page.textContent('#loginError');
await T.check(`smoke_${tag}_bad_password`, /invalid/i.test(err) && await page.isVisible('#loginForm'), `error: "${err}"`);
await page.fill('#loginPassword', TEST_LOGIN.password); await page.click('#loginBtn');
await page.waitForSelector('#appWrap', { state:'visible', timeout:8000 }).catch(()=>{});
await page.waitForTimeout(1800);
const signed = await page.evaluate(()=>({ app: getComputedStyle(document.getElementById('appWrap')).display !== 'none', token: session && session.access_token, gx: !!document.querySelector('#gx .gx-mod') }));
await T.check(`smoke_${tag}_signed_in`, signed.app && signed.token === 'zz-test-token' && signed.gx, JSON.stringify(signed));

// 2. map
await go('#/map', 500);
const ready = await page.waitForFunction(()=>WORLD.ready, null, { timeout:15000 }).then(()=>true, ()=>false);
const map = await page.evaluate(()=>({ on: document.body.classList.contains('world-on'), canvas: !!document.querySelector('.maplibregl-canvas'), layers: document.querySelectorAll('input[data-layer], .w-grp-all').length }));
await T.check(`smoke_${tag}_map_loads`, ready && map.on && map.canvas && map.layers > 0, JSON.stringify({ ready, ...map }));

// 3. add a task
await go('#/plan/today', 1600);
const title = 'ZZ smoke task ' + Date.now().toString(36);
const before = T.writes.length;
const hasForm = await page.isVisible('#quickAddInput');
if(hasForm){ await page.fill('#quickAddInput', title); await page.press('#quickAddInput', 'Enter'); await page.waitForTimeout(1500); }
const post = T.writes.slice(before).find(w=>w.method === 'POST' && w.table === 'todos' && JSON.stringify(w.body).includes(title));
await T.check(`smoke_${tag}_add_task_posts`, hasForm && !!post, post ? JSON.stringify(post.body).slice(0, 160) : `form visible: ${hasForm}; writes: ${JSON.stringify(T.writes.slice(before)).slice(0, 200)}`);
await T.check(`smoke_${tag}_add_task_clears_input`, hasForm && (await page.inputValue('#quickAddInput')) === '');

await T.check(`smoke_${tag}_no_page_errors`, T.errors.length === 0, T.errors.slice(0, 3).join(' | '));
await T.finish();
