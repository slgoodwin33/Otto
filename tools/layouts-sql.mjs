// Prints the seed SQL for the starter layouts and activities in next/js/layouts.js (the part of migration
// 20261226100000_record_layouts after "-- B/C seed"). It fills only what is empty: a class's layout where it has none,
// an activity that doesn't exist yet by name. It never overwrites.
//   node tools/layouts-sql.mjs
import { CLASS_LAYOUTS, ACTIVITIES, slimLayout as slim } from '../next/js/layouts.js';

const q = v => v == null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const j = v => `${q(JSON.stringify(slim(v)))}::jsonb`;
const out = ['-- B. starter layouts per asset class (only where a class has none)'];
const byLayout = new Map();   // classes that share a layout (General) get it in one statement
for (const [name, layout] of Object.entries(CLASS_LAYOUTS)) byLayout.set(layout, [...(byLayout.get(layout) || []), name]);
for (const [layout, names] of byLayout)
  out.push(`update public.asset_classes set layout = ${j(layout)} where name in (${names.map(q).join(', ')}) and layout is null;`);
out.push('', '-- C. starter activities (only ones that do not exist yet)');
out.push('insert into public.activities (name, description, default_every_months, default_every_miles, service_kind, layout, sort, active) values');
out.push(ACTIVITIES.map((a, i) => `  (${q(a.name)}, ${q(a.description)}, ${q(a.default_every_months ?? null)}, ${q(a.default_every_miles ?? null)}, ${q(a.service_kind ?? null)}, ${j(a.layout)}, ${i}, true)`).join(',\n'));
out.push('on conflict (name) do nothing;');
console.log(out.join('\n'));
