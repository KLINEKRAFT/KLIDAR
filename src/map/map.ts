import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { AppState, Store } from '../state/store';
import { THEMES } from '../theme/themes';
import { exportImageTileUrl, createTileHealth } from './terrain';
import { isLikelyCovered } from './coverage';

// Terrain is drawn gray, darkened, at 90% over the theme background, which tints it to the theme.
// Direct calls pass CORS (docs/endpoint-tests.md); flip to true if that changes.
const VIA_PROXY = false;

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
        terrain: { type: 'raster', tiles: [exportImageTileUrl(s.view, { viaProxy: VIA_PROXY })], tileSize: 256, maxzoom: 18 },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': THEMES[s.theme].bg } },
        { id: 'terrain', type: 'raster', source: 'terrain', paint: { 'raster-saturation': -1, 'raster-contrast': 0.2, 'raster-brightness-min': 0.03, 'raster-brightness-max': 0.62, 'raster-opacity': 0.9 } },
      ],
    },
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'USGS 3DEP' }), 'top-left');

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
      (map.getSource('terrain') as maplibregl.RasterTileSource).setTiles([exportImageTileUrl(view, { viaProxy: VIA_PROXY })]);
    }
    if (next.theme !== theme) {
      theme = next.theme;
      map.setPaintProperty('bg', 'background-color', THEMES[theme].bg);
    }
  });
  return map;
}
