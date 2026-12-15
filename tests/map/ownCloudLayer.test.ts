import { mountOwnCloudLayer } from '../../src/map/ownCloudLayer';
import { createStore, initialState, type AppState } from '../../src/state/store';
import type { OwnCloud } from '../../src/pointcloud/ownFile';

function fakeMap() {
  const sources: Record<string, { data: { geometry: { coordinates: number[][] } } }> = {};
  const layers: string[] = [];
  const paint: Record<string, Record<string, unknown>> = {};
  return {
    sources, layers, paint,
    isStyleLoaded: () => true, once: () => {},
    getSource: (id: string) => sources[id],
    addSource: (id: string, s: never) => { sources[id] = s; },
    removeSource: (id: string) => { delete sources[id]; },
    addLayer: (l: { id: string; paint: Record<string, unknown> }) => { layers.push(l.id); paint[l.id] = l.paint; },
    removeLayer: (id: string) => { layers.splice(layers.indexOf(id), 1); },
    getLayer: (id: string) => (layers.includes(id) ? { id } : undefined),
  };
}

const cloud = (name: string, b: [number, number, number, number]): OwnCloud => ({ name, bounds: b, points: 10, wkt: 'W' });
const setup = () => {
  const store = createStore<AppState>(initialState());
  const map = fakeMap();
  mountOwnCloudLayer(map as never, store);
  return { store, map };
};

test('no outline until a file is chosen', () => {
  const { map } = setup();
  expect(map.layers).toEqual([]);
  expect(Object.keys(map.sources)).toEqual([]);
});

test('choosing a file adds one dashed outline at its bounds', () => {
  const { store, map } = setup();
  store.set({ ownCloud: cloud('a', [-96, 36, -95.9, 36.1]) });
  expect(map.layers).toEqual(['own-cloud-outline']);
  const ring = map.sources['own-cloud-outline'].data.geometry.coordinates;
  expect(ring).toEqual([[-96, 36], [-95.9, 36], [-95.9, 36.1], [-96, 36.1], [-96, 36]]);
  expect(map.paint['own-cloud-outline']).toMatchObject({ 'line-color': '#D9E8FF', 'line-width': 1, 'line-dasharray': [3, 2] });
});

test('a second file replaces it', () => {
  const { store, map } = setup();
  store.set({ ownCloud: cloud('a', [-96, 36, -95.9, 36.1]) });
  store.set({ ownCloud: cloud('b', [-94, 35, -93.9, 35.1]) });
  expect(map.layers).toEqual(['own-cloud-outline']);
  expect(map.sources['own-cloud-outline'].data.geometry.coordinates[0]).toEqual([-94, 35]);
});

test('removing the file removes it', () => {
  const { store, map } = setup();
  store.set({ ownCloud: cloud('a', [-96, 36, -95.9, 36.1]) });
  store.set({ ownCloud: null });
  expect(map.layers).toEqual([]);
  expect(Object.keys(map.sources)).toEqual([]);
});

test('unrelated state changes do not redraw it', () => {
  const { store, map } = setup();
  store.set({ ownCloud: cloud('a', [-96, 36, -95.9, 36.1]) });
  const add = vi.spyOn(map, 'addSource');
  store.set({ exaggeration: 3 });
  expect(add).not.toHaveBeenCalled();
});
