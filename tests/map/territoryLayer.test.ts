import { mountTerritoryLayer } from '../../src/map/territoryLayer';
import { createStore, initialState, type AppState } from '../../src/state/store';

const FC = (name: string) => ({
  type: 'FeatureCollection' as const,
  features: [{ type: 'Feature' as const, properties: { name, color: '#A0522D', url: null }, geometry: { type: 'Polygon' as const, coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } }],
});

function fakeMap() {
  const sources: Record<string, { data: unknown; attribution?: string; setData?: (d: unknown) => void }> = {};
  const layers: string[] = [];
  const handlers: Record<string, () => void> = {};
  let center = { lng: -95.99, lat: 36.15 };
  return {
    sources, layers, handlers,
    move(lng: number, lat: number) { center = { lng, lat }; handlers.moveend?.(); },
    isStyleLoaded: () => true, once: () => {},
    on: (ev: string, fn: () => void) => { handlers[ev] = fn; },
    getSource: (id: string) => sources[id],
    addSource: (id: string, s: { data: unknown; attribution?: string }) => { sources[id] = { ...s, setData(d) { sources[id].data = d; } }; },
    removeSource: (id: string) => { delete sources[id]; },
    addLayer: (l: { id: string }) => { layers.push(l.id); },
    removeLayer: (id: string) => { layers.splice(layers.indexOf(id), 1); },
    getLayer: (id: string) => (layers.includes(id) ? { id } : undefined),
    getCenter: () => center,
  };
}

test('nothing is looked up until territories are turned on', () => {
  const store = createStore<AppState>(initialState());
  const lookup = vi.fn();
  const map = fakeMap();
  mountTerritoryLayer(map as never, store, lookup, 0);
  map.move(-96, 36);
  expect(lookup).not.toHaveBeenCalled();
  expect(map.layers).toEqual([]);
});

test('turning on looks up the map centre, draws outlines with credit and lists the names', async () => {
  const store = createStore<AppState>(initialState());
  const lookup = vi.fn(async () => ({ data: FC('Osage') }));
  const map = fakeMap();
  mountTerritoryLayer(map as never, store, lookup, 0);
  store.set({ territories: { ...store.get().territories, on: true } });
  await vi.waitFor(() => expect(store.get().territories.status).toBe('ready'));
  expect(lookup).toHaveBeenCalledWith(36.15, -95.99);
  expect(store.get().territories.names).toEqual(['Osage']);
  expect(map.layers).toEqual(['territories-fill', 'territories-line']);
  expect(map.sources.territories.attribution).toContain('Native Land Digital');
});

test('moving the map looks up the new centre; turning off clears everything', async () => {
  const store = createStore<AppState>(initialState());
  const lookup = vi.fn(async (lat: number) => ({ data: FC(lat > 40 ? 'Anishinaabe' : 'Osage') }));
  const map = fakeMap();
  mountTerritoryLayer(map as never, store, lookup, 0);
  store.set({ territories: { ...store.get().territories, on: true } });
  await vi.waitFor(() => expect(store.get().territories.names).toEqual(['Osage']));
  map.move(-84, 45);
  await vi.waitFor(() => expect(store.get().territories.names).toEqual(['Anishinaabe']));
  store.set({ territories: { ...store.get().territories, on: false } });
  expect(map.layers).toEqual([]);
  expect(map.sources.territories).toBeUndefined();
  expect(store.get().territories).toEqual({ on: false, status: 'idle', names: [] });
});

test('a missing key or outage shows as a status, with nothing drawn', async () => {
  const store = createStore<AppState>(initialState());
  const map = fakeMap();
  mountTerritoryLayer(map as never, store, async () => ({ error: 'no-key' as const }), 0);
  store.set({ territories: { ...store.get().territories, on: true } });
  await vi.waitFor(() => expect(store.get().territories.status).toBe('no-key'));
  expect(store.get().territories.names).toEqual([]);
});

test('a slow answer for an old centre is ignored', async () => {
  const store = createStore<AppState>(initialState());
  let release: (v: { data: ReturnType<typeof FC> }) => void = () => {};
  const lookup = vi.fn()
    .mockImplementationOnce(() => new Promise(r => { release = r; }))
    .mockImplementationOnce(async () => ({ data: FC('New') }));
  const map = fakeMap();
  mountTerritoryLayer(map as never, store, lookup, 0);
  store.set({ territories: { ...store.get().territories, on: true } });
  await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
  map.move(-84, 45);
  await vi.waitFor(() => expect(store.get().territories.names).toEqual(['New']));
  release({ data: FC('Old') });
  await new Promise(r => setTimeout(r, 0));
  expect(store.get().territories.names).toEqual(['New']);
});
