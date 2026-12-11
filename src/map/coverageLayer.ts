import type maplibregl from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { AppState, Store } from '../state/store';
import type { Box } from '../elevation/coverage';
import { whenStyleReady } from './ready';

export function coverageFeatures(boxes: Box[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: boxes.map((b) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[b.w, b.s], [b.e, b.s], [b.e, b.n], [b.w, b.n], [b.w, b.s]]] } })),
  };
}

/** The 1 m coverage outline found by the no-coverage screen. */
export function mountCoverageLayer(map: maplibregl.Map, store: Store<AppState>): void {
  let last: Box[] | null = null;
  const render = (s: AppState) => {
    if (s.coverageBoxes === last) return;
    last = s.coverageBoxes;
    const apply = () => {
      const data = coverageFeatures(s.coverageBoxes);
      const src = map.getSource('coverage') as maplibregl.GeoJSONSource | undefined;
      if (src) { src.setData(data); return; }
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#D9E8FF';
      map.addSource('coverage', { type: 'geojson', data });
      map.addLayer({ id: 'coverage-fill', type: 'fill', source: 'coverage', paint: { 'fill-color': accent, 'fill-opacity': 0.08 } });
      map.addLayer({ id: 'coverage-line', type: 'line', source: 'coverage', paint: { 'line-color': accent, 'line-width': 1, 'line-opacity': 0.6 } });
    };
    whenStyleReady(map, apply);
  };
  store.subscribe(render);
  render(store.get());
}
