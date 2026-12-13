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
  expect(render).toHaveBeenCalledWith([-95, 36, -94.98, 36.02], expect.objectContaining({ view: 'sky' }), { detail: false });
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
  expect(render).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ sunAzimuth: 120 }), { detail: false });
  vi.useRealTimers();
});

describe('pinned detail area', () => {
  const PIN = { lng: -95.99, lat: 36.15, radiusM: 500 };

  test('pinning renders the box around the pin in detail, whatever the map shows', async () => {
    const store = createStore<AppState>({ ...initialState(), view: 'hillshade' });
    const map = fakeMap();
    const render = vi.fn(async () => ({ data: RESULT }));
    mountComputedLayer(map as never, store, render);
    expect(render).not.toHaveBeenCalled();
    store.set({ detailArea: PIN });
    await vi.waitFor(() => expect(render).toHaveBeenCalled());
    const [bounds, params, opts] = render.mock.calls[0] as unknown as [number[], { view: string }, { detail: boolean }];
    expect(bounds[0]).toBeCloseTo(-95.99 - 500 / (111320 * Math.cos((36.15 * Math.PI) / 180)), 6);
    expect(bounds[3]).toBeCloseTo(36.15 + 500 / 111320, 6);
    expect(params.view).toBe('hillshade');
    expect(opts).toEqual({ detail: true });
    await vi.waitFor(() => expect(map.layers).toContain('computed'));
    expect(map.layers).toContain('detail-outline');
  });

  test('panning does not recompute a pinned area, and changing the view reuses the pin', async () => {
    vi.useFakeTimers();
    const store = createStore<AppState>({ ...initialState(), view: 'relief', detailArea: PIN });
    const map = fakeMap();
    const render = vi.fn(async () => ({ data: RESULT }));
    mountComputedLayer(map as never, store, render);
    await vi.advanceTimersByTimeAsync(400);
    expect(render).toHaveBeenCalledTimes(1);
    map.fire('moveend');
    await vi.advanceTimersByTimeAsync(400);
    expect(render).toHaveBeenCalledTimes(1);
    store.set({ view: 'open' });
    await vi.advanceTimersByTimeAsync(400);
    expect(render).toHaveBeenCalledTimes(2);
    const calls = render.mock.calls as unknown as unknown[][];
    expect(calls[1][0]).toEqual(calls[0][0]);
    vi.useRealTimers();
  });

  test('clearing the pin goes back to following the map, and removes the outline', async () => {
    const store = createStore<AppState>({ ...initialState(), view: 'sky', detailArea: PIN });
    const map = fakeMap();
    const render = vi.fn(async () => ({ data: RESULT }));
    mountComputedLayer(map as never, store, render);
    await vi.waitFor(() => expect(map.layers).toContain('detail-outline'));
    store.set({ detailArea: null });
    await vi.waitFor(() => expect(render).toHaveBeenLastCalledWith([-95, 36, -94.98, 36.02], expect.anything(), { detail: false }));
    expect(map.layers).not.toContain('detail-outline');
  });

  test('slope keeps the plain map even when pinned', async () => {
    const store = createStore<AppState>({ ...initialState(), view: 'slope', detailArea: PIN });
    const map = fakeMap();
    const render = vi.fn(async () => ({ data: RESULT }));
    mountComputedLayer(map as never, store, render);
    await new Promise((r) => setTimeout(r, 400));
    expect(render).not.toHaveBeenCalled();
    expect(map.layers).toContain('detail-outline');
  });
});

// KL-031: one canvas is kept and redrawn, not a new one (up to 2200 x 2200) for every render.
test('repeat renders reuse one canvas', async () => {
  const made = vi.spyOn(document, 'createElement');
  const store = createStore<AppState>({ ...initialState(), view: 'sky' });
  const map = fakeMap();
  const render = vi.fn(async () => ({ data: RESULT }));
  mountComputedLayer(map as never, store, render);
  await vi.waitFor(() => expect(map.layers).toContain('computed'));
  const first = (map.sources.computed as { canvas: HTMLCanvasElement }).canvas;
  store.set({ view: 'open' });
  await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(store.get().computeStatus).toBe('ready'));
  expect((map.sources.computed as { canvas: HTMLCanvasElement }).canvas).toBe(first);
  expect(made.mock.calls.filter(([tag]) => tag === 'canvas')).toHaveLength(1);
  made.mockRestore();
});

test('a failed render takes the old computed view off the map, so it is not mistaken for the new one', async () => {
  const store = createStore<AppState>({ ...initialState(), view: 'sky' });
  const map = fakeMap();
  const render = vi.fn().mockResolvedValueOnce({ data: RESULT }).mockResolvedValueOnce({ error: 'read-failed' });
  mountComputedLayer(map as never, store, render);
  await vi.waitFor(() => expect(map.layers).toContain('computed'));
  store.set({ view: 'relief' });
  await vi.waitFor(() => expect(store.get().computeStatus).toBe('read-failed'));
  expect(map.layers).not.toContain('computed');
});

test('a retry computes the same view again', async () => {
  const store = createStore<AppState>({ ...initialState(), view: 'sky' });
  const map = fakeMap();
  const render = vi.fn().mockResolvedValueOnce({ error: 'read-failed' }).mockResolvedValueOnce({ data: RESULT });
  mountComputedLayer(map as never, store, render);
  await vi.waitFor(() => expect(store.get().computeStatus).toBe('read-failed'));
  store.set({ computeRetry: store.get().computeRetry + 1 });
  await vi.waitFor(() => expect(store.get().computeStatus).toBe('ready'));
  expect(render).toHaveBeenCalledTimes(2);
});

test('says when the map shows more than the 2 km the view is computed for', async () => {
  const store = createStore<AppState>({ ...initialState(), view: 'sky' });
  const map = fakeMap();
  map.getBounds = () => ({ getWest: () => -95.1, getSouth: () => 36, getEast: () => -94.9, getNorth: () => 36.1 });
  mountComputedLayer(map as never, store, vi.fn(async () => ({ data: RESULT })));
  await vi.waitFor(() => expect(store.get().computeStatus).toBe('ready'));
  expect(store.get().computeClipped).toBe(true);
  store.set({ detailArea: { lng: -95, lat: 36.05, radiusM: 500 } });
  await vi.waitFor(() => expect(store.get().computeClipped).toBe(false));
});

test('a small view is computed whole', async () => {
  const store = createStore<AppState>({ ...initialState(), view: 'sky' });
  const map = fakeMap();
  map.getBounds = () => ({ getWest: () => -95, getSouth: () => 36, getEast: () => -94.99, getNorth: () => 36.01 });
  mountComputedLayer(map as never, store, vi.fn(async () => ({ data: RESULT })));
  await vi.waitFor(() => expect(store.get().computeStatus).toBe('ready'));
  expect(store.get().computeClipped).toBe(false);
});
