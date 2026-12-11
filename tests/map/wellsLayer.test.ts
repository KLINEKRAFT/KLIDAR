import { mountWellsLayer, wellFeatures, WELLS_MIN_ZOOM } from '../../src/map/wellsLayer';
import { createStore, initialState, type AppState } from '../../src/state/store';
import type { Well } from '../../src/scan/wells';

const W: Well[] = [{ lng: -96.01, lat: 36.1, label: 'Gas well, plugged', name: 'ORA TATE 1' }];

function fakeMap(zoom = 14) {
  const sources: Record<string, { data: unknown; setData?: (d: unknown) => void }> = {};
  const layers: string[] = [];
  const handlers: Record<string, (e?: unknown) => void> = {};
  let bounds = [-96.02, 36.09, -96.0, 36.11];
  let z = zoom;
  return {
    sources, layers, handlers,
    move(b: number[], zz = z) { bounds = b; z = zz; handlers.moveend?.(); },
    isStyleLoaded: () => true, once: () => {},
    on: (ev: string, a: unknown, b?: unknown) => { handlers[typeof a === 'string' ? `${ev}:${a}` : ev] = (b ?? a) as (e?: unknown) => void; },
    getSource: (id: string) => sources[id],
    addSource: (id: string, s: { data: unknown }) => { sources[id] = { ...s, setData(d) { sources[id].data = d; } }; },
    removeSource: (id: string) => { delete sources[id]; },
    addLayer: (l: { id: string }) => { layers.push(l.id); },
    removeLayer: (id: string) => { layers.splice(layers.indexOf(id), 1); },
    getLayer: (id: string) => (layers.includes(id) ? { id } : undefined),
    getZoom: () => z,
    getBounds: () => ({ getWest: () => bounds[0], getSouth: () => bounds[1], getEast: () => bounds[2], getNorth: () => bounds[3] }),
    getCanvas: () => ({ style: {} as Record<string, string> }),
  };
}

test('wellFeatures makes points with the label and name', () => {
  const fc = wellFeatures(W);
  expect(fc.features[0].geometry).toEqual({ type: 'Point', coordinates: [-96.01, 36.1] });
  expect(fc.features[0].properties).toEqual({ label: 'Gas well, plugged', name: 'ORA TATE 1' });
});

test('nothing is looked up until wells are turned on', () => {
  const store = createStore<AppState>(initialState());
  const lookup = vi.fn(async () => W);
  const map = fakeMap();
  mountWellsLayer(map as never, store, lookup, 0);
  map.move([-96.02, 36.09, -96.0, 36.11]);
  expect(lookup).not.toHaveBeenCalled();
  expect(map.layers).toEqual([]);
});

test('turning on looks up the view, draws the wells and counts them; a tap names the well', async () => {
  const store = createStore<AppState>(initialState());
  const lookup = vi.fn(async () => W);
  const map = fakeMap();
  mountWellsLayer(map as never, store, lookup, 0);
  store.set({ wells: { ...store.get().wells, on: true } });
  await vi.waitFor(() => expect(store.get().wells.status).toBe('ready'));
  expect(lookup).toHaveBeenCalledWith([-96.02, 36.09, -96.0, 36.11]);
  expect(store.get().wells.count).toBe(1);
  expect(map.layers).toEqual(['wells']);
  const toasts: string[] = [];
  window.addEventListener('klidar:toast', (e) => toasts.push(String((e as CustomEvent).detail)));
  map.handlers['click:wells']({ features: [{ properties: { label: 'Gas well, plugged', name: 'ORA TATE 1' } }] });
  expect(toasts[0]).toBe('State well record: Gas well, plugged (ORA TATE 1)');
});

test('zoomed out or outside Oklahoma it does not ask; turning off clears everything', async () => {
  const store = createStore<AppState>(initialState());
  const lookup = vi.fn(async () => W);
  const map = fakeMap(WELLS_MIN_ZOOM - 1);
  mountWellsLayer(map as never, store, lookup, 0);
  store.set({ wells: { ...store.get().wells, on: true } });
  await vi.waitFor(() => expect(store.get().wells.status).toBe('zoom'));
  map.move([-90.02, 36.09, -90.0, 36.11], 14);
  await vi.waitFor(() => expect(store.get().wells.status).toBe('outside'));
  expect(lookup).not.toHaveBeenCalled();
  map.move([-96.02, 36.09, -96.0, 36.11], 14);
  await vi.waitFor(() => expect(store.get().wells.status).toBe('ready'));
  store.set({ wells: { ...store.get().wells, on: false } });
  expect(map.layers).toEqual([]);
  expect(map.sources.wells).toBeUndefined();
  expect(store.get().wells).toEqual({ on: false, status: 'idle', count: 0 });
});
