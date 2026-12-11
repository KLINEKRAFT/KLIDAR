import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { territoriesAt, type TerritoryResult } from '../geo/territories';
import { whenStyleReady } from './ready';

const SRC = 'territories';
const FILL = 'territories-fill';
const LINE = 'territories-line';
const ATTRIBUTION = '<a href="https://native-land.ca" target="_blank" rel="noopener">Native Land Digital</a>';
const FALLBACK = '#D9E8FF';

/**
 * Native Land territory outlines at the map centre. Looks up only while the layer is on,
 * keeps the answer in memory only, and drops it when the layer is turned off.
 */
export function mountTerritoryLayer(
  map: maplibregl.Map,
  store: Store<AppState>,
  lookup: (lat: number, lng: number) => Promise<TerritoryResult> = territoriesAt,
  debounceMs = 500,
): void {
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wasOn = false;

  const remove = () => {
    if (map.getLayer(LINE)) map.removeLayer(LINE);
    if (map.getLayer(FILL)) map.removeLayer(FILL);
    if (map.getSource(SRC)) map.removeSource(SRC);
  };

  const draw = (data: GeoJSON.FeatureCollection) => whenStyleReady(map, () => {
    if (!store.get().territories.on) return;
    const src = map.getSource(SRC) as maplibregl.GeoJSONSource | undefined;
    if (src) { src.setData(data); return; }
    map.addSource(SRC, { type: 'geojson', data, attribution: ATTRIBUTION });
    const color: maplibregl.ExpressionSpecification = ['coalesce', ['get', 'color'], FALLBACK];
    map.addLayer({ id: FILL, type: 'fill', source: SRC, paint: { 'fill-color': color, 'fill-opacity': 0.12 } });
    map.addLayer({ id: LINE, type: 'line', source: SRC, paint: { 'line-color': color, 'line-width': 1.5, 'line-opacity': 0.9 } });
  });

  const look = async () => {
    const mine = ++seq;
    const c = map.getCenter();
    store.set({ territories: { ...store.get().territories, status: 'loading' } });
    const r = await lookup(c.lat, c.lng);
    if (mine !== seq || !store.get().territories.on) return;
    if ('error' in r) {
      remove();
      store.set({ territories: { on: true, status: r.error, names: [] } });
      return;
    }
    draw(r.data as unknown as GeoJSON.FeatureCollection);
    const names = [...new Set(r.data.features.map(f => f.properties.name))];
    store.set({ territories: { on: true, status: 'ready', names } });
  };

  const schedule = () => {
    clearTimeout(timer);
    if (debounceMs === 0) void look();
    else timer = setTimeout(() => void look(), debounceMs);
  };

  map.on('moveend', () => { if (store.get().territories.on) schedule(); });
  store.subscribe(s => {
    if (s.territories.on === wasOn) return;
    wasOn = s.territories.on;
    if (wasOn) { void look(); return; }
    seq++;
    clearTimeout(timer);
    whenStyleReady(map, remove);
    if (s.territories.status !== 'idle' || s.territories.names.length) store.set({ territories: { on: false, status: 'idle', names: [] } });
  });
}
