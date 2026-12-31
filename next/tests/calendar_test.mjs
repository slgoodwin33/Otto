// Calendar (TD-00161): List, Week, Day and Month; a weekday repeat, an all-day event, a timed task, a task due; making, editing and
// deleting events (one day of a repeat); hiding, renaming and adding calendars; New York time across the clock change.
//   node next/tests/calendar_test.mjs     (WIDE=1 for desktop: also dragging an event)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, axe, calls, fixtures, calendarEvent } from './harness.mjs';

const WIDE = process.env.WIDE === '1', tag = WIDE ? 'wide' : 'phone';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
fs.mkdirSync(shots, { recursive: true });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); if (!cond) failures++; };
const PORT = Number(process.env.PORT) || 8765;

// New York dates and times, as the app works them out
const TZ = 'America/New_York';
const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const zoned = t => { const p = Object.fromEntries(parts.formatToParts(new Date(t)).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute }; };
const wall = (d, min) => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd, 0, min); };
const at = (d, min = 0) => { const g = wall(d, min), off = t => { const z = zoned(t); return wall(z.date, z.min) - t; }; let t = g - off(g); t = g - off(t); return new Date(t).toISOString(); };
const add = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const today = zoned(Date.now()).date;
const mon = add(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
const [tue, wed, thu, fri, sat] = [1, 2, 3, 4, 5].map(n => add(mon, n));

// ZZ test data: a weekday stand-up that started last week, an all-day birthday, one appointment, a timed task due another day, a task due
fixtures.calendar_events.push(
  calendarEvent({ id: 1, title: 'ZZ Standup', calendar_id: 1, calendar_name: 'ZZ Work', starts_at: at(add(mon, -7), 540), ends_at: at(add(mon, -7), 570), recurrence: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', is_recurring: true }),
  calendarEvent({ id: 2, title: 'ZZ Hannah birthday', calendar_id: 3, calendar_name: 'ZZ Birthdays', all_day: true, starts_at: at(wed), ends_at: at(add(wed, 1)) }),
  calendarEvent({ id: 3, title: 'ZZ Dentist', calendar_id: 2, calendar_name: 'ZZ Home', starts_at: at(thu, 840), ends_at: at(thu, 900), location: 'ZZ Main St' }));
fixtures.todos.push(
  { id: 20, code: 'TD-00020', title: 'ZZ Write report', status: 'open', priority: null, due_date: fri, category: null, scheduled_start: at(tue, 780), scheduled_end: at(tue, 840), effort_minutes: null,
    project_id: null, asset_id: null, activity_id: null, automation_id: null, details: {}, created_at: '2026-12-20T00:00:00Z', project: null, asset: null, activity: null },
  { id: 21, code: 'TD-00021', title: 'ZZ Pay rent', status: 'open', priority: null, due_date: wed, category: null, scheduled_start: null, scheduled_end: null, effort_minutes: null,
    project_id: null, asset_id: null, activity_id: null, automation_id: null, details: {}, created_at: '2026-12-20T00:00:00Z', project: null, asset: null, activity: null });

const server = await serve(PORT);
const { browser, page, errors } = await launch({ signedIn: true, ...(WIDE ? { viewport: { width: 1440, height: 900 }, mobile: false } : {}) });
const shot = name => page.screenshot({ path: path.join(shots, `${tag}-calendar-${name}.png`) });
const scan = async name => { const v = await axe(page); if (v) ok(v.length === 0, `axe ${name}: ${v.length ? JSON.stringify(v) : 'no violations'}`); };
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 6000 });
const writes = (t, m) => calls.filter(c => c.path.endsWith(`/${t}`) && (m ? c.method === m : ['POST', 'PATCH', 'DELETE'].includes(c.method)));
const count = sel => page.$$eval(sel, els => els.length);
const view = async v => { await page.click(`.cal-views [data-view=${v}]`); await page.waitForSelector(v === 'list' ? '.cal-list' : v === 'month' ? '.cal-mgrid' : `.cal-grid.is-${v}`); };
page.setDefaultTimeout(8000);
try {
  console.log(`Otto calendar test (${tag})`);

  // New York time and repeats, worked out the same on any device
  const unit = await (async () => { await page.goto(`http://localhost:${PORT}/index.html#/plan/calendar`); return page.evaluate(async () => {
    const m = await import('./js/ui/calendar.js');
    return { winter: m.instant('2027-03-13', 540), summer: m.instant('2027-03-14', 540), back: m.zoned('2027-11-07T06:30:00Z'), allDay: m.zoned(m.instant('2027-07-04')).date,
      weekdays: m.occurrences('2026-12-21', 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', ['2026-12-30'], '2026-12-28', '2027-01-04'),
      monthly: m.occurrences('2026-01-31', 'FREQ=MONTHLY', [], '2026-01-01', '2026-06-01'),
      until: m.occurrences('2026-12-01', 'FREQ=DAILY;UNTIL=20261203', [], '2026-11-01', '2027-01-01'),
      count: m.occurrences('2026-12-01', 'FREQ=WEEKLY;COUNT=3', [], '2026-12-10', '2027-02-01'),
      rule: m.ruleOf('weekly', [0, 2], '2027-02-01') };
  }); })();
  ok(unit.winter === '2027-03-13T14:00:00.000Z' && unit.summer === '2027-03-14T13:00:00.000Z', `9 AM New York before and after the clocks change: ${unit.winter}, ${unit.summer}`);
  ok(unit.back.date === '2027-11-07' && unit.back.min === 90 && unit.allDay === '2027-07-04', 'an instant reads back as New York time; an all-day date does not shift');
  ok(unit.weekdays.join() === '2026-12-28,2026-12-29,2026-12-31,2027-01-01', `a weekday repeat, less a skipped day: ${unit.weekdays}`);
  ok(unit.monthly.join() === '2026-01-31,2026-03-31,2026-05-31' && unit.until.length === 3 && unit.count.join() === '2026-12-15', `monthly skips short months; until and count stop it: ${unit.monthly} · ${unit.until.length} · ${unit.count}`);
  ok(unit.rule === 'FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270201', `the rule written for weekly on chosen days: ${unit.rule}`);

  // ── List (the phone's view) / Week (the desktop's)
  await page.waitForSelector(WIDE ? '.cal-grid.is-week' : '.cal-list');
  ok(true, `it opens on ${WIDE ? 'Week' : 'List'}`);
  await view('list');
  const day = d => page.$eval(`.cal-aday[data-date="${d}"]`, e => e.textContent);
  ok(await count('.cal-list [data-key^="e1:"]') === 5, 'the weekday stand-up shows Monday to Friday');
  ok((await day(wed)).includes('All day') && (await day(wed)).includes('ZZ Hannah birthday'), 'the all-day birthday is on its day');
  ok((await day(wed)).match(/Tasks due.*ZZ Pay rent/) !== null, 'a task with only a due date is under Tasks due');
  const tueText = await day(tue);
  ok(tueText.includes('ZZ Write report') && /1 PM/.test(tueText) && tueText.includes(`Due ${new Date(`${fri}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })}`), `a timed task is on its scheduled day with its due date: ${tueText}`);
  ok(await count('.cal-list [data-key="t20"]') === 1 && !(await day(fri)).includes('ZZ Write report'), 'and only there (not again on the day it is due)');
  ok((await page.textContent('.cal-title')).includes(String(Number(mon.slice(8)))), 'the title is this week');
  await scan('list'); await shot('1-list');

  await view('week');
  ok(await count('.cal-cols [data-key^="e1:"]') === 5, 'Week: the stand-up Monday to Friday');
  ok(await count('.cal-strip.is-allDay [data-key^="e2:"]') === 1 && await count('.cal-strip.is-due [data-key="d21"]') === 1, 'Week: the birthday in the all-day strip, the rent in Due');
  ok(await count('.cal-cols [data-key="t20"]') === 1, 'Week: one block for the timed task');
  ok(await count(`.cal-col[data-date="${today}"] .cal-now`) === 1, 'Week: the current time line on today');
  const sameLane = await page.$eval(`.cal-col[data-date="${thu}"] [data-key="e3:${thu}"]`, e => e.style.top);
  ok(/14/.test(sameLane), `the dentist starts at 2 PM: ${sameLane}`);
  await scan('week'); await shot('2-week');

  // ── Previous / Today / Next
  const t0 = await page.textContent('.cal-title');
  await page.click('button[aria-label="Next week"]');
  await until(t => document.querySelector('.cal-title').textContent !== t, t0);
  await page.waitForSelector(`.cal-col[data-date="${add(mon, 7)}"]`);
  ok(await count('.cal-cols [data-key^="e1:"]') === 5 && await count('[data-key^="e2:"]') === 0 && await count('.cal-now') === 0, 'next week: the stand-up repeats, the birthday and the time line are not there');
  await page.click('button[aria-label="Previous week"]'); await page.click('button[aria-label="Previous week"]');
  await page.waitForSelector(`.cal-col[data-date="${add(mon, -7)}"]`);
  ok(await count('.cal-cols [data-key^="e1:"]') === 5, 'the week before: the stand-up started then');
  await page.click('.cal-nav button:has-text("Today")');
  await page.waitForSelector(`.cal-col[data-date="${mon}"]`);
  ok(await page.textContent('.cal-title') === t0, 'Today comes back to this week');

  // ── a new event: tapping an empty hour, then New event
  const box = await page.$eval(`.cal-col[data-date="${sat}"]`, e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y }; });
  await page.$eval('.cal-scroll', e => { e.scrollTop = e.querySelector('.cal-cols').getBoundingClientRect().height / 24 * 9; });
  const hourPx = await page.$eval('.cal-cols', e => e.getBoundingClientRect().height / 24);
  const colTop = await page.$eval(`.cal-col[data-date="${sat}"]`, e => e.getBoundingClientRect().y);
  await page.mouse.click(box.x, colTop + hourPx * 10 + 2);
  await page.waitForSelector('dialog.cal-editor[open]');
  ok(await page.inputValue('dialog [name=start_date]') === sat && await page.inputValue('dialog [name=start_time]') === '10:00' && await page.inputValue('dialog [name=end_time]') === '11:00', 'tapping an empty hour starts a new event there');
  await page.click('dialog button:has-text("Cancel")');
  await page.waitForSelector('dialog.cal-editor', { state: 'detached' });

  await page.click('.cal-tools button:has-text("New event")');
  await page.waitForSelector('dialog.cal-editor[open]');
  await scan('new event'); await shot('3-new');
  await page.click('dialog button[type=submit]');
  ok((await page.textContent('dialog .form-msg')).includes('title') && !writes('calendar_events').length, 'an event needs a title');
  await page.fill('dialog [name=title]', 'ZZ Lunch with Sam');
  await page.selectOption('dialog [name=calendar]', '2');
  await page.fill('dialog [name=start_date]', fri); await page.fill('dialog [name=start_time]', '12:00');
  await page.fill('dialog [name=end_date]', fri); await page.fill('dialog [name=end_time]', '11:00');
  await page.click('dialog button[type=submit]');
  ok((await page.textContent('dialog .form-msg')).includes('ends before') && !writes('calendar_events').length, 'an end before the start is caught');
  await page.fill('dialog [name=end_time]', '13:15');
  await page.fill('dialog [name=location]', 'ZZ Cafe');
  await page.click('dialog button[type=submit]');
  await page.waitForSelector('dialog.cal-editor', { state: 'detached' });
  const made = writes('calendar_events', 'POST')[0]?.body || {};
  ok(made.source === 'otto' && made.calendar_id === 2 && made.calendar_name === 'ZZ Home' && made.starts_at === at(fri, 720) && made.ends_at === at(fri, 795) && made.all_day === false && made.recurrence === null && made.location === 'ZZ Cafe',
    `the new event is saved as OTTO's, on its calendar, in New York time: ${JSON.stringify(made)}`);
  await page.waitForSelector('.cal-cols .cal-item:has-text("ZZ Lunch with Sam")');
  ok(true, 'and shows in the week');

  // an all-day event that repeats every week on two days, ending on a date
  await page.click('.cal-tools button:has-text("New event")');
  await page.fill('dialog [name=title]', 'ZZ Trash day');
  await page.check('dialog [name=all_day]');
  ok(await page.isHidden('dialog [name=start_time]'), 'all day hides the times');
  await page.fill('dialog [name=start_date]', mon); await page.fill('dialog [name=end_date]', mon);
  await page.selectOption('dialog [name=repeat]', 'weekly');
  await page.check('dialog .cal-daybox:has(input[value="3"]) input', { force: true });
  await page.fill('dialog [name=until]', add(mon, 20));
  await scan('repeat'); await shot('4-repeat');
  await page.click('dialog button[type=submit]');
  await page.waitForSelector('dialog.cal-editor', { state: 'detached' });
  const trash = writes('calendar_events', 'POST')[1]?.body || {};
  ok(trash.all_day === true && trash.starts_at === at(mon) && trash.ends_at === at(tue) && trash.recurrence === `FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=${add(mon, 20).replace(/-/g, '')}`,
    `all day, New York midnight to midnight, every Monday and Thursday until a date: ${JSON.stringify(trash)}`);
  await until(() => document.querySelectorAll('.cal-strip.is-allDay .cal-item').length === 3);
  ok(true, 'it shows on Monday and Thursday beside the birthday');

  // ── editing an event
  await page.click(`[data-key="e3:${thu}"]`);
  await page.waitForSelector('dialog.cal-editor[open]');
  ok(await page.inputValue('dialog [name=title]') === 'ZZ Dentist' && await page.inputValue('dialog [name=start_time]') === '14:00' && await page.inputValue('dialog [name=calendar]') === '2', 'tapping an event opens it');
  await page.fill('dialog [name=title]', 'ZZ Dentist checkup');
  await page.fill('dialog [name=start_time]', '15:00'); await page.fill('dialog [name=end_time]', '16:00');
  await page.click('dialog button[type=submit]');
  await page.waitForSelector('dialog.cal-editor', { state: 'detached' });
  const ed = writes('calendar_events', 'PATCH').at(-1);
  ok(ed.query.id === 'eq.3' && ed.body.title === 'ZZ Dentist checkup' && ed.body.starts_at === at(thu, 900) && ed.body.ends_at === at(thu, 960) && !('source' in ed.body), `the edit is saved: ${JSON.stringify(ed.body)}`);
  await page.waitForSelector('.cal-item:has-text("ZZ Dentist checkup")');

  // ── deleting one day of the repeat, then a whole event
  await page.click(`[data-key="e1:${wed}"]`);
  await page.waitForSelector('dialog.cal-editor[open]');
  ok((await page.textContent('dialog')).includes('every event in the series'), 'a repeat says changes apply to the series');
  await page.click('dialog .cal-del');
  await page.waitForSelector('dialog .cal-confirm:not([hidden])');
  await scan('delete one'); await shot('5-delete');
  await page.click('dialog .cal-confirm button:has-text("This event")');
  await page.waitForSelector('dialog.cal-editor', { state: 'detached' });
  const ex = writes('calendar_events', 'PATCH').at(-1);
  ok(ex.query.id === 'eq.1' && JSON.stringify(ex.body.recurrence_exceptions) === JSON.stringify([wed]) && !writes('calendar_events', 'DELETE').length, `only that day is skipped: ${JSON.stringify(ex.body)}`);
  await until(() => document.querySelectorAll('.cal-cols [data-key^="e1:"]').length === 4);
  ok(true, 'the stand-up shows on the other four days');
  // editing a repeat from one of its days changes the whole series (its first day stays where it was)
  await page.click(`[data-key="e1:${thu}"]`);
  await page.waitForSelector('dialog.cal-editor[open]');
  ok(await page.inputValue('dialog [name=start_date]') === thu && await page.inputValue('dialog [name=repeat]') === 'weekdays', 'a repeat opens on the day tapped, with its repeat');
  await page.fill('dialog [name=start_time]', '08:30'); await page.fill('dialog [name=end_time]', '09:00');
  await page.click('dialog button[type=submit]');
  await page.waitForSelector('dialog.cal-editor', { state: 'detached' });
  const series = writes('calendar_events', 'PATCH').at(-1);
  ok(series.query.id === 'eq.1' && series.body.starts_at === at(add(mon, -7), 510) && series.body.ends_at === at(add(mon, -7), 540) && series.body.recurrence === 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
    `the series moves to 8:30 from its first day: ${JSON.stringify(series.body)}`);
  await until(() => document.querySelectorAll('.cal-cols [data-key^="e1:"]').length === 4);
  await page.click('.cal-item:has-text("ZZ Lunch with Sam")');
  await page.click('dialog .cal-del');
  await page.click('dialog .cal-confirm button:has-text("Delete")');
  await page.waitForSelector('dialog.cal-editor', { state: 'detached' });
  ok(writes('calendar_events', 'DELETE').length === 1, 'an event that does not repeat is deleted after asking');
  await until(() => !document.querySelector('.cal-body').textContent.includes('ZZ Lunch with Sam'));

  // dragging (wide screens): an hour later
  if (WIDE) {
    const b = await page.$eval(`[data-key="e3:${thu}"]`, e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 6 }; });
    await page.mouse.move(b.x, b.y); await page.mouse.down();
    await page.mouse.move(b.x, b.y + hourPx / 2, { steps: 4 }); await page.mouse.move(b.x, b.y + hourPx, { steps: 4 }); await page.mouse.up();
    await until(() => document.querySelector('dialog.cal-editor') === null);
    await page.waitForTimeout(300);
    const mv = writes('calendar_events', 'PATCH').at(-1);
    ok(mv.query.id === 'eq.3' && mv.body.starts_at === at(thu, 960) && mv.body.ends_at === at(thu, 1020) && await count('dialog.cal-editor') === 0, `dragging moves it an hour, without opening it: ${JSON.stringify(mv.body)}`);
  }

  // ── a task opens its own record
  await page.click('.cal-cols [data-key="t20"]');
  await until(() => location.hash.includes('task:20'));
  await page.waitForSelector('#recordPanel .record-title');
  ok((await page.textContent('#recordPanel .record-title')).includes('ZZ Write report'), 'tapping a task opens the task');
  await page.goto(`http://localhost:${PORT}/index.html#/plan/calendar`);
  await page.waitForSelector('.cal-grid.is-week');

  // ── Month, Day
  await view('month');
  ok(await count('.cal-mday') === 42 && await count('.cal-mday.is-today') === 1, 'Month: six weeks, today marked');
  const wedCell = await page.$eval(`.cal-mday[data-date="${wed}"]`, e => e.textContent);
  ok(wedCell.includes('ZZ Hannah birthday') && wedCell.includes('ZZ Pay rent'), `Month: a day lists what is on it: ${wedCell}`);
  await scan('month'); await shot('6-month');
  await page.click(`.cal-mday[data-date="${thu}"]`);
  await page.waitForSelector('.cal-grid.is-day');
  ok(await page.getAttribute('.cal-views [data-view=day]', 'aria-pressed') === 'true' && await count(`.cal-col[data-date="${thu}"] [data-key="e1:${thu}"]`) === 1, 'tapping a day opens it in Day');
  await scan('day'); await shot('7-day');
  await page.click('button[aria-label="Next day"]');
  await page.waitForSelector(`.cal-col[data-date="${fri}"]`);
  ok(true, 'Day: next goes a day on');

  // ── calendars: hide one, rename and recolour one, add one
  await view('week');
  await page.click('.cal-tools button:has-text("Calendars")');
  await page.waitForSelector('dialog.cal-calsdlg[open]');
  await scan('calendars'); await shot('8-calendars');
  await page.uncheck('dialog label:has-text("ZZ Work") input');
  await until(() => !document.querySelector('.cal-cols [data-key^="e1:"]'));
  const hid = writes('calendars', 'PATCH').at(-1);
  ok(hid.query.id === 'eq.1' && hid.body.visible === false, 'unticking a calendar hides its events and is saved');
  await page.click('dialog button[aria-label="Edit ZZ Home"]');
  await page.fill('dialog form[aria-label="Edit ZZ Home"] [name=name]', 'ZZ House');
  await page.selectOption('dialog form[aria-label="Edit ZZ Home"] [name=color]', 'teal');
  await page.click('dialog form[aria-label="Edit ZZ Home"] button[type=submit]');
  await page.waitForSelector('dialog label:has-text("ZZ House")');
  const ren = writes('calendars', 'PATCH').at(-1);
  ok(ren.query.id === 'eq.2' && ren.body.name === 'ZZ House' && ren.body.color === 'teal', `renamed and recoloured: ${JSON.stringify(ren.body)}`);
  await page.click('dialog button:has-text("Add calendar")');
  await page.fill('dialog form[aria-label="Add calendar"] [name=name]', 'ZZ house');
  await page.click('dialog form[aria-label="Add calendar"] button[type=submit]');
  ok((await page.textContent('dialog .form-msg')).includes('already'), 'a second calendar with the same name is refused');
  await page.fill('dialog form[aria-label="Add calendar"] [name=name]', 'ZZ Gym');
  await page.selectOption('dialog form[aria-label="Add calendar"] [name=color]', 'amber');
  await page.click('dialog form[aria-label="Add calendar"] button[type=submit]');
  await page.waitForSelector('dialog label:has-text("ZZ Gym")');
  const nc = writes('calendars', 'POST')[0]?.body || {};
  ok(nc.name === 'ZZ Gym' && nc.color === 'amber' && nc.visible === true && nc.source === 'otto', `a calendar is added: ${JSON.stringify(nc)}`);
  await scan('calendars edited');
  await page.click('dialog button:has-text("Done")');
  const dentistCal = await page.$eval(`[data-key="e3:${thu}"]`, e => e.dataset.accent);
  ok(dentistCal === 'teal', 'its events take the new colour');

  // ── an empty week says nothing is scheduled (never that it is free because of a sync)
  for (let i = 0; i < 6; i++) await page.click('button[aria-label="Next week"]');
  await page.waitForSelector(`.cal-col[data-date="${add(mon, 42)}"]`);
  await page.waitForSelector('.cal-empty');
  const empty = await page.textContent('.cal-empty');
  ok(/^Nothing scheduled/.test(empty) && !/sync|apple|connect/i.test(empty), `an empty week: "${empty}"`);
  await view('list');
  await scan('empty list'); await shot('9-empty');

  // dark theme
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.click('.cal-nav button:has-text("Today")');
  await page.waitForSelector(`.cal-aday[data-date="${mon}"]`);
  await view('week');
  await scan('week dark'); await shot('10-week-dark');

  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  console.log('  ✗ test crashed:', e.message);
  failures++;
  await shot('crash').catch(() => {});
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
