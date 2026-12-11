import { mountComputedLayer } from '../../src/map/computedLayer';
import { createStore, initialState, type AppState } from '../../src/state/store';

function fakeMap() {
  const sources: Record<string, unknown> = {};
  const layers: string[] = [];
  const handlers: Record<string, (() => void)[]> = {};
  return {
    sources, layers,
    isStyleLoaded: () => true,
    once: () => {},
    on: (ev: string, cb: () => void) => { (handlers[ev] ??= []).push(cb); },
    fire: (ev: string) => handlers[ev]?.forEach((f) => f()),
    getBounds: () => ({ getWest: () => -95, getSouth: () => 36, getEast: () => -94.98, getNorth: () => 36.02 }),
    getSource: (id: string) => sources[id],
    addSource: (id: string, s: unknown) => { sources[id] = s; },
    removeSource: (id: string) => { delete sources[id]; },
    addLayer: (l: { id: string }) => { layers.push(l.id); },
    removeLayer: (id: string) => { layers.splice(layers.indexOf(id), 1); },
    getLayer: (id: string) => (layers.includes(id) ? { id } : undefined),
    triggerRepaint: () => {},
  };
}
const RESULT = { rgba: new Uint8ClampedArray(16).fill(200), w: 2, h: 2, corners: [[-95, 36.02], [-94.98, 36.02], [-94.98, 36], [-95, 36]] as [number, number][] };

test('sky view requests a computed raster and draws it over the map', async () => {
  const store = createStore<AppState>({ ...initialState(), view: 'sky' });
  const map = fakeMap();
  const render = vi.fn(async () => ({ data: RESULT }));
  mountComputedLayer(map as never, store, render);
  await vi.waitFor(() => expect(map.layers).toContain('computed'));
  expect(render).toHaveBeenCalledWith([-95, 36, -94.98, 36.02], expect.objectContaining({ view: 'sky' }));
  expect((map.sources.computed as { coordinates: unknown }).coordinates).toEqual(RESULT.corners);
  expect(store.get().computeStatus).toBe('ready');
});

test('switching to slope removes the computed layer', async () => {
  const store = createStore<AppState>({ ...initialState(), view: 'relief' });
  const map = fakeMap();
  mountComputedLayer(map as never, store, vi.fn(async () => ({ data: RESULT })));
  await vi.waitFor(() => expect(map.layers).toContain('computed'));
  store.set({ view: 'slope' });
  expect(map.layers).not.toContain('computed');
  expect(store.get().computeStatus).toBe('idle');
});

test('a failed render reports it without throwing', async () => {
  const store = createStore<AppState>({ ...initialState(), view: 'sky' });
  const map = fakeMap();
  mountComputedLayer(map as never, store, vi.fn(async () => ({ error: 'no-tiles' })));
  await vi.waitFor(() => expect(store.get().computeStatus).toBe('no-tiles'));
});

test('moving the sun re-renders after the slider settles', async () => {
  vi.useFakeTimers();
  const store = createStore<AppState>({ ...initialState(), view: 'hillshade' });
  const map = fakeMap();
  const render = vi.fn(async () => ({ data: RESULT }));
  mountComputedLayer(map as never, store, render);
  expect(render).not.toHaveBeenCalled();
  store.set({ sunAzimuth: 100 });
  store.set({ sunAzimuth: 120 });
  expect(store.get().computeStatus).toBe('loading');
  await vi.advanceTimersByTimeAsync(400);
  expect(render).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ sunAzimuth: 120 }));
  vi.useRealTimers();
});
