// The map at the center of Otto. One MapLibre map lives for the whole session.
// Layers are saved in public.map_sets (Layers panel: kind 'layer'; Work panel: kind 'work_layer'): each is a
// source from sources.js + conditions + a style. Rows are read with the user's session and turned into
// GeoJSON here in the browser (Personal Database stores plain lat/lng columns).
// Split on Dec 31 (TD-00198) into js/map/: core, layers, load, select, locate. This file only re-exports them, so
// every `import * as M from './map.js'` keeps working.
export * from './map/core.js';
export * from './map/layers.js';
export * from './map/load.js';
export * from './map/select.js';
export * from './map/locate.js';
