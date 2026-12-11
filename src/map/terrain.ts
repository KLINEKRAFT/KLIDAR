import type { AppState, Store, TerrainView } from '../state/store';

const IMAGE_SERVER = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';

// The service ignores a custom sun azimuth, so the base map uses its
// multidirectional hillshade. Relief, sky view and a custom sun or exaggeration
// are computed on the phone (src/map/computedLayer.ts) and drawn over it.
const RENDERING: Record<TerrainView, string> = {
  hillshade: 'Hillshade Multidirectional',
  relief: 'Hillshade Multidirectional',
  slope: 'Slope Degrees',
  sky: 'Hillshade Multidirectional',
};

export function exportImageTileUrl(view: TerrainView, opts: { viaProxy: boolean }): string {
  const rule = encodeURIComponent(JSON.stringify({ rasterFunction: RENDERING[view] }));
  const query = `bboxSR=3857&imageSR=3857&size=256,256&format=png&f=image&renderingRule=${rule}`;
  if (opts.viaProxy) {
    return `/api/proxy?u=${encodeURIComponent(`${IMAGE_SERVER}?${query}`)}&bbox={bbox-epsg-3857}`;
  }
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
