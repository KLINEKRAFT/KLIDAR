import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { AppState, Store } from '../state/store';
import { THEMES } from '../theme/themes';
import { exportImageTileUrl, createTileHealth, canadaTileUrl, BASE_TILES } from './terrain';
import { mountLoadingGrid } from './loadingGrid';
import { isLikelyCovered } from './coverage';
import { addDesktopChrome } from './scale';

// Terrain is drawn gray, darkened, at 90% over the theme background, which tints it to the theme.

// The cached base is a little dimmer so the lidar reads as the sharper layer when it lands.
const BASE_PAINT = { 'raster-saturation': -1, 'raster-contrast': 0.1, 'raster-brightness-min': 0.03, 'raster-brightness-max': 0.5, 'raster-opacity': 0.9, 'raster-fade-duration': 0 };
const LIDAR_FADE = { 'raster-fade-duration': 400 };

const TERRAIN_PAINT = { 'raster-saturation': -1, 'raster-contrast': 0.2, 'raster-brightness-min': 0.03, 'raster-brightness-max': 0.62, 'raster-opacity': 0.9 };

export function createMap(container: HTMLElement, store: Store<AppState>): maplibregl.Map {
  const s = store.get();
  const map = new maplibregl.Map({
    container,
    center: [s.center.lng, s.center.lat],
    zoom: 14,
    attributionControl: false,
    // Keep the drawn frame readable so snapshots can copy it.
    canvasContextAttributes: { preserveDrawingBuffer: true },
    style: {
      version: 8,
      sources: {
        base: { type: 'raster', tiles: [BASE_TILES], tileSize: 256, maxzoom: 16 },
        terrain: { type: 'raster', tiles: [exportImageTileUrl(s.view)], tileSize: 256, maxzoom: 18 },
        // Canada: NRCan HRDEM; clear outside Canada.
        'terrain-ca': { type: 'raster', tiles: [canadaTileUrl(s.view)], tileSize: 256, maxzoom: 18, bounds: [-141, 41.6, -52.6, 84] },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': THEMES[s.theme].bg } },
        { id: 'base', type: 'raster', source: 'base', paint: BASE_PAINT },
        { id: 'terrain', type: 'raster', source: 'terrain', paint: { ...TERRAIN_PAINT, ...LIDAR_FADE } },
        { id: 'terrain-ca', type: 'raster', source: 'terrain-ca', paint: TERRAIN_PAINT },
      ],
    },
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'USGS 3DEP · NRCan HRDEM · Esri' }), 'top-left');
  addDesktopChrome(map);
  mountLoadingGrid(map, store);

  const health = createTileHealth(store);
  map.on('error', e => {
    if ((e as unknown as { sourceId?: string }).sourceId === 'terrain') health.error();
  });
  map.on('sourcedata', e => {
    if (e.sourceId === 'terrain' && e.tile) health.load();
  });

  const checkCoverage = () => {
    const c = map.getCenter();
    store.set({ center: { lng: c.lng, lat: c.lat } });
    const covered = isLikelyCovered(c.lng, c.lat);
    const status = store.get().terrainStatus;
    if (!covered && status !== 'no-coverage') store.set({ terrainStatus: 'no-coverage' });
    if (covered && status === 'no-coverage') store.set({ terrainStatus: 'loading' });
  };
  map.on('moveend', checkCoverage);

  let view = s.view;
  let theme = s.theme;
  store.subscribe(next => {
    if (next.view !== view) {
      view = next.view;
      (map.getSource('terrain') as maplibregl.RasterTileSource).setTiles([exportImageTileUrl(view)]);
      (map.getSource('terrain-ca') as maplibregl.RasterTileSource).setTiles([canadaTileUrl(view)]);
    }
    if (next.theme !== theme) {
      theme = next.theme;
      map.setPaintProperty('bg', 'background-color', THEMES[theme].bg);
    }
  });
  return map;
}
