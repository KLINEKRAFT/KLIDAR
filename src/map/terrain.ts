import type { AppState, Store, TerrainView } from '../state/store';

/**
 * Esri's pre-made world hillshade, served from a cache. It is softer than the
 * lidar but arrives in a fraction of a second, so it sits under the 3DEP layer
 * and the screen is never empty while the lidar is drawn on demand.
 */
export const BASE_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}';

const IMAGE_SERVER = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';

// The service ignores a custom sun azimuth, so the base map uses its
// multidirectional hillshade. Relief, sky view, openness, micro-contours and a custom sun or exaggeration
// are computed on the phone (src/map/computedLayer.ts) and drawn over it.
const RENDERING: Record<TerrainView, string> = {
  hillshade: 'Hillshade Multidirectional',
  relief: 'Hillshade Multidirectional',
  slope: 'Slope Degrees',
  sky: 'Hillshade Multidirectional',
  open: 'Hillshade Multidirectional',
  contours: 'Hillshade Multidirectional',
};

/**
 * Pixel size to ask the services for. Tiles always fill 256 px slots on the map, so on
 * a retina screen a 512 px image gives each screen pixel its own terrain pixel
 * instead of stretching one across three.
 */
export const tilePx = (dpr: number = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1): 256 | 512 => (dpr >= 1.5 ? 512 : 256);

export function exportImageTileUrl(view: TerrainView, opts: { px?: number } = {}): string {
  const px = opts.px ?? tilePx();
  const rule = encodeURIComponent(JSON.stringify({ rasterFunction: RENDERING[view] }));
  const query = `bboxSR=3857&imageSR=3857&size=${px},${px}&format=png&f=image&renderingRule=${rule}`;
  return `${IMAGE_SERVER}?bbox={bbox-epsg-3857}&${query}`;
}

export interface TileHealth {
  error(): void;
  load(): void;
}

export function createTileHealth(store: Store<AppState>, limit = 3): TileHealth {
  let fails = 0;
  return {
    error() {
      fails += 1;
      const s = store.get().terrainStatus;
      if (fails >= limit && s !== 'no-coverage' && s !== 'unavailable') store.set({ terrainStatus: 'unavailable' });
    },
    load() {
      fails = 0;
      const s = store.get().terrainStatus;
      if (s === 'unavailable' || s === 'loading') store.set({ terrainStatus: 'ok' });
    },
  };
}

const HRDEM_WMS = 'https://datacube.services.geo.ca/wrapper/ogc/elevation-hrdem-mosaic';

/**
 * NRCan's HRDEM 1 m WMS for the base map in Canada. It answers with a clear
 * tile outside Canada, so it can sit over the 3DEP layer everywhere.
 */
export function canadaTileUrl(view: TerrainView, px: number = tilePx()): string {
  const [layer, style] = view === 'slope' ? ['dtm-slope', 'slope_grey'] : ['dtm-hillshade', ''];
  return `${HRDEM_WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=${style}&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=${px}&HEIGHT=${px}&FORMAT=image/png&TRANSPARENT=true`;
}
