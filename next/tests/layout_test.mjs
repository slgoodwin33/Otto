// Record layouts (Samuel, Dec 25): a vehicle's Details show every spec, grouped, with units, empty ones as "—", and each group editable.
// Make / model come from one place (asset_vehicles), not twice.
//   node next/tests/layout_test.mjs     (WIDE=1 for desktop)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, fixtures, calls } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const server = await serve(8765);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-layout-${name}.png`), fullPage: false });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const sec = t => `.lv-section:has(h3:text-is("${t}"))`;

try {
  console.log(`Otto record layout test (${tag})`);
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:1');
  await page.waitForSelector('.lv-section');
  const heads = await page.$$eval('.lv-section h3', a => a.map(x => x.textContent));
  ok(['Identity', 'Engine', 'Fluids', 'Tires and wheels', 'Dimensions', 'Equipment', 'Recalls to check'].every(t => heads.includes(t)), `the vehicle layout's sections: ${heads.join(', ')}`);
  const engine = await page.textContent(sec('Engine'));
  ok(engine.includes('115 hp') && engine.includes('2.0 L') && engine.includes('ZZ 2.0L inline-4'), `specs show with their units: ${engine.replace(/\s+/g, ' ').slice(0, 120)}`);
  ok(engine.includes('Torque—') || /Torque\s*—/.test(engine), 'an empty spec shows as "—", so the gap is visible');
  const ident = await page.textContent(sec('Identity'));
  ok(ident.includes('ZZ Volkswagen') && ident.includes('ZZ Jetta') && ident.includes('2014'), 'make, model and year come from the vehicle record');
  const general = await page.$eval('.record-panel section.block:not(.lv-section) dl.fields', d => [...d.querySelectorAll('dt')].map(x => x.textContent));
  ok(!general.includes('Model') && !general.includes('Brand'), `make / model aren't shown twice: ${general.join(', ')}`);
  ok((await page.textContent(sec('Equipment'))).includes('ZZ Cruise control'), 'lists show (equipment)');
  ok((await page.textContent(sec('Recalls to check'))).includes('ZZ-001'), 'recalls to check show');
  ok((await page.textContent(sec('Other specs'))).includes('Oddities › cup holders'), 'a stored spec no field names still shows, under Other specs');
  await page.waitForTimeout(300);
  await scan('layout');
  await page.$eval(sec('Engine'), e => e.scrollIntoView());
  await shot('1-specs');

  // edit Engine: horsepower 115 → 120; the rest of specs is kept
  await page.click(`${sec('Engine')} button:has-text("Edit")`);
  await page.waitForSelector('form.lv-form');
  await page.fill('form.lv-form input[id$="engine-horsepower"]', '120');
  await scan('layout-edit');
  await shot('2-edit');
  await page.click('form.lv-form button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('form.lv-form'));
  const patch = calls.filter(c => c.method === 'PATCH' && c.path === '/rest/v1/asset_vehicles').at(-1);
  ok(patch?.body?.specs?.engine?.horsepower === 120 && patch.body.specs.engine.name === 'ZZ 2.0L inline-4' && patch.body.specs.equipment?.length === 2,
    `saving writes the one change into specs and keeps the rest: ${JSON.stringify(patch?.body?.specs?.engine)}`);
  ok((await page.textContent(sec('Engine'))).includes('120 hp'), 'the section shows the new value');

  // edit a list: one per line
  await page.click(`${sec('Equipment')} button:has-text("Edit")`);
  await page.fill('form.lv-form textarea', 'ZZ Sunroof\nZZ Cruise control\nZZ Heated seats');
  await page.click('form.lv-form button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('form.lv-form'));
  ok(fixtures.asset_vehicles[0].specs.equipment.length === 3, 'a list edits one item per line');

  // a column (not JSON): odometer
  await page.click(`${sec('Registration and odometer')} button:has-text("Edit")`);
  await page.fill('form.lv-form input[id$="vehicle-mileage"]', '121500');
  await page.click('form.lv-form button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('form.lv-form'));
  ok(fixtures.asset_vehicles[0].mileage === 121500, 'a column field saves to its column');

  // ── a layout saved in the database wins over the starter (Furniture), and the general list doesn't repeat its fields
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:2');
  await page.waitForSelector(sec('ZZ Stored section'));
  const stored = await page.textContent(sec('ZZ Stored section'));
  ok(stored.includes('Maker') && stored.includes('$450.00') && stored.includes('Good'), `the class's saved layout is used, with money and choices: ${stored.replace(/\s+/g, ' ').slice(0, 90)}`);
  const gen2 = await page.$eval('.record-panel section.block:not(.lv-section) dl.fields', d => [...d.querySelectorAll('dt')].map(x => x.textContent));
  ok(!gen2.includes('Condition') && !gen2.includes('Purchase price'), `fields the layout shows aren't listed twice: ${gen2.join(', ')}`);

  // ── a class's side table row is made on the first save (the guitar has no asset_instruments row)
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:3');
  await page.waitForSelector(sec('Serial'));
  ok((await page.textContent(sec('Identity'))).includes('Body wood'), 'the instrument layout shows (starter, from js/layouts.js)');
  await page.click(`${sec('Serial')} button:has-text("Edit")`);
  await page.fill('form.lv-form input', 'ZZSN123');
  await page.click('form.lv-form button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('form.lv-form'));
  const made = (fixtures.asset_instruments || []).find(r => r.asset_id === 3);
  ok(made?.serial_number === 'ZZSN123', `saving makes the asset_instruments row: ${JSON.stringify(made)}`);

  // ── a task: its activity, the activity's fields, what it needs from the car
  await page.goto('http://localhost:8765/index.html#/plan/tasks/task:5');
  await page.waitForSelector('#task-activity');
  ok(await page.$eval('#task-activity', s => s.selectedOptions[0].textContent) === 'Repair', 'the task shows its activity');
  ok(await page.isVisible(sec('Repair')), 'the Repair layout shows');
  await page.click(`${sec('Repair')} button:has-text("Edit")`);
  await page.fill('form.lv-form input[id$="details-what"]', 'ZZ New door handle');
  await page.fill('form.lv-form input[id$="details-cost_cents"]', '64.99');
  await page.click('form.lv-form button[type=submit]');
  await page.waitForFunction(() => !document.querySelector('form.lv-form'));
  const t5 = fixtures.todos.find(t => t.id === 5);
  ok(t5.details.what === 'ZZ New door handle' && t5.details.cost_cents === 6499, `the activity's fields save into todos.details (cost in cents): ${JSON.stringify(t5.details)}`);
  ok((await page.textContent(sec('Repair'))).includes('$64.99'), 'cost shows as money');
  await page.selectOption('#task-activity', { label: 'Oil change' });
  await page.waitForSelector(sec('From the car'));
  ok(t5.activity_id === 2, 'changing the activity saves it');
  const fromCar = await page.textContent(sec('From the car'));
  ok(fromCar.includes('ZZ 5W-30') && !(await page.$(`${sec('From the car')} button`)), `an oil change shows the car's oil spec, read-only: ${fromCar.replace(/\s+/g, ' ').slice(0, 80)}`);
  ok((await page.textContent('.activity-block')).includes('service history'), 'it says finishing adds it to the service history');
  ok((await page.textContent(sec('Other details'))).includes('ZZ New door handle'), 'details the new activity has no field for still show (Other details)');
  await page.waitForTimeout(300);
  await scan('task-activity');
  await shot('3-task');

  // ── edit in place: tap a value, type, Enter saves; Esc cancels; a task's own fields too
  await page.goto('http://localhost:8765/index.html#/assets/all/asset:1');
  await page.waitForSelector(sec('Engine'));
  const hp = page.locator(`${sec('Engine')} button.lv-value[aria-label="Horsepower: edit"]`);
  await hp.click();
  await page.fill(`${sec('Engine')} .ip-edit input`, '131');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.ip-edit'));
  ok(fixtures.asset_vehicles[0].specs.engine.horsepower === 131 && fixtures.asset_vehicles[0].specs.engine.name === 'ZZ 2.0L inline-4', 'tap a value, type, Enter: saved in place, the rest of specs kept');
  ok((await page.textContent(sec('Engine'))).includes('131 hp'), 'the new value shows');
  await page.locator(`${sec('Engine')} button.lv-value[aria-label="Torque: edit"]`).click();
  await page.fill(`${sec('Engine')} .ip-edit input`, '999');
  await page.keyboard.press('Escape');
  ok(!(await page.$('.ip-edit')) && fixtures.asset_vehicles[0].specs.engine.torque_lb_ft === undefined, 'Esc cancels without saving');

  await page.goto('http://localhost:8765/index.html#/plan/tasks/task:7');
  await page.waitForSelector('button.lv-value[aria-label="Priority: edit"]');
  await page.click('button.lv-value[aria-label="Priority: edit"]');
  await page.selectOption('.ip-edit select', 'high');
  await page.waitForFunction(() => !document.querySelector('.ip-edit'));
  const t7 = fixtures.todos.find(t => t.id === 7);
  ok(t7.priority === 'high', 'a choice saves when picked (task priority)');
  await page.click('button.lv-value[aria-label="Notes: edit"]');
  await page.fill('.ip-edit textarea', 'ZZ call before noon');
  await page.click('.record-title, .record-head h2').catch(() => page.keyboard.press('Tab'));   // tap away
  if (await page.$('.ip-edit')) await page.keyboard.press('Tab');
  await page.waitForFunction(() => !document.querySelector('.ip-edit'));
  ok(t7.notes === 'ZZ call before noon', 'an empty field can be filled in, and tapping away saves (task notes)');
  await page.click('button.lv-value[aria-label="Due date: edit"]');
  await page.fill('.ip-edit input', '2027-01-15');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.ip-edit'));
  ok(t7.due_date === '2027-01-15', 'a date saves (task due date)');
  ok(!(await page.$('button.lv-value[aria-label="Created at: edit"]')), 'timestamps are not editable');
  await scan('edit-in-place');
  await shot('5-in-place');

  // ── Admin › Layouts: arrange (drag / arrows / add / caption), live preview, JSON for typing; checked before it saves
  await page.goto('http://localhost:8765/index.html#/admin/layouts');
  await page.waitForSelector('#layout-pick');
  await page.selectOption('#layout-pick', { label: 'Vehicle (starter)' });
  await page.waitForSelector('.le-section');
  await page.waitForFunction(() => /Shown on/.test(document.querySelector('.le-preview')?.previousElementSibling?.textContent || ''));
  ok(/\d+ hp/.test(await page.textContent('.le-preview')) && (await page.textContent('.le-preview')).includes('ZZ 5W-30'), 'the preview shows a real car with the layout');
  const leEngine = '.le-section:has(.le-title[value="Engine"])';
  const names = async () => page.$$eval(`${leEngine} .le-field .le-name > span`, l => l.map(x => x.textContent));
  const before = await names();
  // drag the 3rd field (Displacement) above the 1st, by its grip
  await page.locator(`${leEngine} .le-field >> nth=0`).scrollIntoViewIfNeeded();
  const g = await page.locator(`${leEngine} .le-field >> nth=2`).locator('.le-grip').boundingBox();
  const t = await page.locator(`${leEngine} .le-field >> nth=0`).boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2, t.y + 4, { steps: 8 }); await page.mouse.up();
  const after = await names();
  ok(after[0] === before[2] && after[1] === before[0], `dragging by the grip moves a field: ${after.slice(0, 3).join(', ')}`);
  ok((await page.textContent('.layout-editor > p.muted')).includes('not saved'), 'says when there are unsaved changes');
  const prevEngine = await page.$eval('.le-preview section:has(h3:text-is("Engine")) dt', d => d.textContent);
  ok(prevEngine === before[2], `the preview follows at once (${prevEngine})`);
  await page.click(`${leEngine} button[aria-label="Move ${before[2]} down"]`);
  ok((await names())[1] === before[2], 'the arrow buttons move it too');
  await page.click(`${leEngine} button[aria-label="Take ${before[1]} out of this layout (it stays in Structure)"]`);
  ok(!(await names()).includes(before[1]), 'a field can be taken out of the layout');
  await scan('admin-layouts-arrange');
  await shot('4-admin');

  // JSON: a wrong path is refused
  await page.click('.le-json summary');
  await page.waitForFunction(() => document.querySelector('#layout-json')?.value.length > 0);   // filled when it opens
  await page.fill('#layout-json', '{"sections": [{"title": "X", "fields": [{"path": "nowhere.x", "label": "X"}]}]}');
  await page.click('.le-json button:has-text("Use this JSON")');
  ok((await page.textContent('.layout-editor .form-msg')).includes('a path starts with'), 'a wrong path is refused before saving');
  await page.click('.le-json summary');
  await page.click('.layout-editor button:has-text("Start from the starter")');
  await page.click('.layout-editor button:has-text("Save")');
  await page.waitForFunction(() => document.querySelector('.layout-editor > p.muted')?.textContent.includes('Saved in the database'));
  const shown = await page.$eval('#layout-pick', s => s.selectedOptions[0].textContent.replace(' (starter)', ''));
  const saved = fixtures.asset_classes.find(c => c.name === shown);
  const call = calls.filter(c => c.method === 'PATCH' && c.path === '/rest/v1/asset_classes').at(-1);
  ok(saved?.layout?.sections?.length === 14 && call?.body?.layout?.title === 'Vehicle', `the starter is saved into ${shown}: ${call?.body?.layout?.title}`);
  const hpField = fixtures.fields.find(f => f.key === 'vehicle.specs.engine.horsepower');
  ok(hpField?.type === 'int' && hpField.unit === 'hp' && hpField.scope === 'asset_class' && hpField.asset_class_id === saved?.id,
    `a field new to the fields table is added there once, with its type and unit (${JSON.stringify(hpField)?.slice(0, 120)})`);
  const hpUse = saved?.layout?.sections.flatMap(s => s.fields).find(f => f.path === 'vehicle.specs.engine.horsepower');
  ok(JSON.stringify(hpUse) === '{"path":"vehicle.specs.engine.horsepower"}', `the layout then only points at it: ${JSON.stringify(hpUse)}`);
  ok(fixtures.fields.filter(f => f.key === 'asset.brand').length === 1, 'a field already in the table is not added again');
  ok(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  ok(false, 'crashed: ' + e.message.split('\n')[0]);
  await shot('crash').catch(() => {});
  if (errors.length) console.error('  page errors:', errors.join(' | '));
}
await browser.close(); server.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
