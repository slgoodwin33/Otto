// Otto (new) — runtime config. Since Dec 20 the new app runs on Personal Database, the same project as the
// old Otto (Samuel, Dec 19: the move to a new database is off). The publishable key is safe in a public repo
// only because every table has an owner-only row-level security policy.
export const SUPABASE_URL = 'https://qqsexwiqhaaimxuswsei.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_sP5r-i7mnqziZGqalP_M2A_XekLpolS';

export const APP_BUILD = 'next-2026-12-28.10';

// Layers start fresh (Samuel, Dec 19): the Layers panel lists only layers he adds (public.map_sets);
// nothing from the old Otto map is drawn until he adds it.

export const MAPLIBRE_VERSION = '5.24.0';
// Google <model-viewer> (Three.js inside): the 3D viewer, loaded the first time a model opens.
export const MODEL_VIEWER_URL = 'https://unpkg.com/@google/model-viewer@4.4.0/dist/model-viewer.min.js';
export const BASEMAPS = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/positron',
  streets: 'https://tiles.openfreemap.org/styles/liberty',
  // Imagery (Samuel, Dec 28: "better quality base maps"). Checked on a 3× iPhone screen at Beverly and Acworth:
  // - tileSize 128 asks for tiles one zoom deeper than the screen's CSS zoom, so each photo pixel is ~1 screen pixel on a
  //   phone instead of stretched (clearly sharper at street zooms);
  // - Esri World Imagery stops at zoom 19 in most of New England (zoom 20 is a grey "Map data not yet available" tile in
  //   NH, RI, NY), so its source stops at 19;
  // - in Massachusetts, MassGIS 2025 imagery (15 cm, spring 2025, tiles to zoom 20; free, credit MassGIS) draws over it
  //   from zoom 18. Outside MA its tiles are missing (404) and nothing is drawn, so Esri shows through.
  //   (NH GRANIT's 2021-22 imagery needs a token: not used.)
  satellite: {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      imagery: {
        type: 'raster', tileSize: 128, maxzoom: 19,
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics'
      },
      massgis: {
        type: 'raster', tileSize: 128, minzoom: 17, maxzoom: 20, bounds: [-73.52, 41.23, -69.91, 42.89],
        tiles: ['https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/Massachusetts_Aerial_Imagery_2025/MapServer/tile/{z}/{y}/{x}'],
        attribution: 'MassGIS 2025 aerial imagery'
      }
    },
    layers: [{ id: 'imagery', type: 'raster', source: 'imagery' }, { id: 'imagery-massgis', type: 'raster', source: 'massgis', minzoom: 18 }]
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
