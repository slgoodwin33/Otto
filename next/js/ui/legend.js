// The map legend (Samuel, Dec 27: "a small legend button that's openable on the map where it lists every layer that's on and
// if it's symbolized a certain way the legend would show how"). Opens from the Legend button among the map tools; lists the
// layers that are on and drawn on the map, each with its symbol, or its colour-by steps / values.
import { h, clear, icon } from '../util.js';
import * as M from '../map.js';
import { legend } from './layerpanel.js';
import { liveNote } from '../live.js';

export function legendPanel(onClose) {
  const root = h('div.legend-panel-body');
  const draw = () => {
    const on = M.getCatalog().filter(l => M.isEnabled(l.key) && l.spatial && l.kind !== 'work_layer' || M.isEnabled(l.key) && l.spatial && M.layerData(l.key)?.features?.length);
    clear(root,
      h('div.bm-head', h('h2#legendTitle', 'Legend'),
        h('button.icon-btn.sm', { type: 'button', 'aria-label': 'Close the legend', onClick: onClose }, icon('close', 16))),
      on.length ? h('ul.lg-list', on.map(l => {
        const n = M.layerData(l.key)?.features?.length;
        return h('li.lg-layer',
          h('div.lg-row', l.style.by ? h('span.lg-sym', { 'aria-hidden': 'true' }, icon('legend', 16)) : h('span.lg-sym', M.symbolSwatch(l.style.symbol, l.style.color, 16)),
            h('span.lg-name', l.title), n != null ? h('span.lg-n', n.toLocaleString()) : null),
          liveNote(l.key) ? h('p.lg-note', liveNote(l.key)) : null,   // the radar: which radar and the scan time
          l.style.by ? legend(l) : null);
      })) : h('p.muted.small', 'No layers are on. Turn one on in Layers.'));
  };
  draw();
  const off = M.onLayersChange(draw);
  root.dispose = off;
  return root;
}
