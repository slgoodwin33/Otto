// Otto (new) — runtime config. The publishable key is safe in a public repo only because every
// table has row-level security keyed on auth.uid() (see next/docs/DATABASE.md).
export const SUPABASE_URL = 'https://wjopvobliryldmnavwho.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_IM-qGPozlIbjn3pYbLUkAQ_8BflQh7-';

export const APP_BUILD = 'next-2026-12-19.2';

// Layers start fresh (Samuel, Dec 19): the earlier layers (map_layers rows and the asset-group layers) are left out of
// the Layers panel and off the map. Nothing is deleted: set this to false to bring them back
// (or, on one device, localStorage 'otto.next.earlierLayers' = '1'; the shell test uses that to keep testing the layer engine).
export const LAYERS_FRESH_START = (() => { try { return localStorage.getItem('otto.next.earlierLayers') !== '1'; } catch { return true; } })();

export const MAPLIBRE_VERSION = '5.24.0';
// Google <model-viewer> (Three.js inside): the 3D viewer, loaded the first time a model opens.
export const MODEL_VIEWER_URL = 'https://unpkg.com/@google/model-viewer@4.4.0/dist/model-viewer.min.js';
export const BASEMAPS = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/positron',
  streets: 'https://tiles.openfreemap.org/styles/liberty',
  satellite: {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      imagery: {
        type: 'raster', tileSize: 256, maxzoom: 19,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics'
      }
    },
    layers: [{ id: 'imagery', type: 'raster', source: 'imagery' }]
  }
};

// Beverly, MA until the profile has its own map center.
export const DEFAULT_VIEW = { center: [-70.880, 42.558], zoom: 12 };
export const TIME_ZONE = 'America/New_York';

// The Basemaps chooser, in order.
export const BASEMAP_LIST = [
  { key: 'dark', label: 'Dark gray', sub: 'Canvas' },
  { key: 'light', label: 'Light gray', sub: 'Canvas' },
  { key: 'streets', label: 'Streets', sub: 'OpenStreetMap' },
  { key: 'satellite', label: 'Imagery', sub: 'Esri World Imagery' }
];
