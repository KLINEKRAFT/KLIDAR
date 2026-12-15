import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { whenStyleReady } from './ready';

const ID = 'own-cloud-outline';

/** A dashed hairline box where the user's own point cloud file lies. It exists only on this device. */
export function mountOwnCloudLayer(map: maplibregl.Map, store: Store<AppState>): void {
  let drawn: AppState['ownCloud'] = null;
  const draw = (c: AppState['ownCloud']) => {
    whenStyleReady(map, () => {
      if (map.getLayer(ID)) map.removeLayer(ID);
      if (map.getSource(ID)) map.removeSource(ID);
      if (!c) return;
      const [w, s, e, n] = c.bounds;
      map.addSource(ID, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] } } });
      map.addLayer({ id: ID, type: 'line', source: ID, paint: { 'line-color': '#D9E8FF', 'line-width': 1, 'line-opacity': 0.8, 'line-dasharray': [3, 2] } });
    });
  };
  store.subscribe((s) => {
    if (s.ownCloud === drawn) return;
    drawn = s.ownCloud;
    draw(drawn);
  });
}
