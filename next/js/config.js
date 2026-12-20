// Otto (new) — runtime config. Since Dec 20 the new app runs on Personal Database, the same project as the
// old Otto (Samuel, Dec 19: the move to a new database is off). The publishable key is safe in a public repo
// only because every table has an owner-only row-level security policy.
export const SUPABASE_URL = 'https://qqsexwiqhaaimxuswsei.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_sP5r-i7mnqziZGqalP_M2A_XekLpolS';

export const APP_BUILD = 'next-2026-12-20.7';

// Layers start fresh (Samuel, Dec 19): the Layers panel lists only layers he adds (public.map_sets);
// nothing from the old Otto map is drawn until he adds it.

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
