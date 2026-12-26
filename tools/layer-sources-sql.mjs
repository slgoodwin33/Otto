// Prints the layer_sources seed in migration 20261226200000_fields_layers_settings (L): one row per source in next/js/sources.js,
// its definition without the code functions (those stay in sources.js). Only adds sources that aren't there yet.
//   node tools/layer-sources-sql.mjs
import { SOURCES } from '../next/js/sources.js';

const q = v => v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`;
const rows = Object.entries(SOURCES).map(([key, s], i) => {
  const { label, group, spatial, ...rest } = s;
  return `  (${q(key)}, ${q(label)}, ${q(group)}, 'table', ${q(JSON.stringify(rest))}::jsonb, ${spatial === false ? 'false' : 'true'}, ${(i + 1) * 10})`;
});
console.log(['insert into public.layer_sources (key, label, folder, kind, definition, spatial, sort) values', rows.join(',\n'), 'on conflict (key) do nothing;', '',
  '-- M backfill: each layer and work layer points at its source',
  "update public.map_sets m set source_key = m.definition ->> 'source' where m.source_key is null and m.kind in ('layer', 'work_layer')",
  "   and exists (select 1 from public.layer_sources s where s.key = m.definition ->> 'source');"].join('\n'));
