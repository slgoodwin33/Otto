// Otto (new) — runtime config. The publishable key is safe in a public repo only because every
// table has row-level security keyed on auth.uid() (see next/docs/DATABASE.md).
export const SUPABASE_URL = 'https://wjopvobliryldmnavwho.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_IM-qGPozlIbjn3pYbLUkAQ_8BflQh7-';

export const APP_BUILD = 'next-2026-12-16.1';

export const MAPLIBRE_VERSION = '5.24.0';
export const BASEMAPS = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/positron',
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
