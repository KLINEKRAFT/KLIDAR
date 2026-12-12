import { mountHuntDraw } from '../../src/hunt/drawArea';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { SENSITIVITY } from '../../src/state/prefs';
import { fakeHunts } from './fakeHunts';

function fakeMap() {
  const sources: Record<string, { data: unknown; setData(d: unknown): void }> = {};
  const layers: string[] = [];
  const handlers: Record<string, (e: { lngLat: { lng: number; lat: number } }) => void> = {};
  return {
    sources, layers,
    tap(lng: number, lat: number) { handlers.click?.({ lngLat: { lng, lat } }); },
    isStyleLoaded: () => true, once: () => {},
    on: (ev: string, fn: (e: never) => void) => { handlers[ev] = fn as never; },
    getSource: (id: string) => sources[id],
    addSource: (id: string, s: { data: unknown }) => { sources[id] = { ...s, setData(d) { sources[id].data = d; } }; },
    removeSource: (id: string) => { delete sources[id]; },
    addLayer: (l: { id: string }) => { layers.push(l.id); },
    removeLayer: (id: string) => { layers.splice(layers.indexOf(id), 1); },
    getLayer: (id: string) => (layers.includes(id) ? { id } : undefined),
    getBounds: () => ({ getWest: () => -94.6, getSouth: () => 35.3, getEast: () => -94.55, getNorth: () => 35.34 }),
  };
}
const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
const setup = (over: Partial<AppState> = {}) => {
  const root = document.createElement('div');
  const store = createStore<AppState>({ ...initialState(), account: { email: 'c@x' }, ...over });
  const map = fakeMap();
  const svc = fakeHunts();
  mountHuntDraw(root, map as never, store, svc);
  return { root, store, map, svc };
};

test('taps do nothing until drawing starts', () => {
  const { root, store, map } = setup();
  map.tap(-94.6, 35.3);
  expect(store.get().huntDraw).toBeNull();
  expect(root.textContent).toBe('');
});

test('taps add corners, the panel shows area, tiles and time, and Undo takes the last one off', () => {
  const { root, store, map } = setup({ huntDraw: { points: [] } });
  expect(btn(root, 'Start hunt').disabled).toBe(true);
  map.tap(-94.6, 35.3); map.tap(-94.55, 35.3); map.tap(-94.55, 35.34);
  expect(store.get().huntDraw!.points).toHaveLength(3);
  expect(btn(root, 'Start hunt').disabled).toBe(false);
  expect(root.textContent).toMatch(/\d+ km2/);
  expect(root.textContent).toMatch(/\d+ tiles/);
  expect((map.sources['hunt-draw'].data as GeoJSON.FeatureCollection).features.length).toBeGreaterThan(0);
  btn(root, 'Undo').click();
  expect(store.get().huntDraw!.points).toHaveLength(2);
  expect(btn(root, 'Start hunt').disabled).toBe(true);
});

test('Map view outlines what is on screen', () => {
  const { root, store } = setup({ huntDraw: { points: [] } });
  btn(root, 'Map view').click();
  expect(store.get().huntDraw!.points).toEqual([[-94.6, 35.3], [-94.55, 35.3], [-94.55, 35.34], [-94.6, 35.34]]);
});

test('an area over the cap cannot start', () => {
  const { root, store } = setup({ huntDraw: { points: [[-97, 35], [-96, 35], [-96, 36], [-97, 36]] } });
  store.set({});
  expect(root.textContent).toMatch(/too big/i);
  expect(btn(root, 'Start hunt').disabled).toBe(true);
});

test('Start hunt queues it with the scan sensitivity and opens it on the hunts page', async () => {
  const { root, store, svc } = setup({ huntDraw: { points: [[-94.6, 35.3], [-94.55, 35.3], [-94.55, 35.34]] }, sensitivity: 'high' });
  (root.querySelector('input[name="hunt-name"]') as HTMLInputElement).value = 'East ridge';
  btn(root, 'Start hunt').click();
  await vi.waitFor(() => expect(store.get().page).toEqual({ name: 'hunts' }));
  expect(svc.create).toHaveBeenCalledWith('East ridge', [[-94.6, 35.3], [-94.55, 35.3], [-94.55, 35.34]], SENSITIVITY.high);
  expect(store.get().huntId).toBe('new');
  expect(store.get().huntDraw).toBeNull();
});

test('Cancel stops drawing and clears the outline', () => {
  const { root, store, map } = setup({ huntDraw: { points: [[-94.6, 35.3]] } });
  btn(root, 'Cancel').click();
  expect(store.get().huntDraw).toBeNull();
  expect(root.textContent).toBe('');
  expect((map.sources['hunt-draw']?.data as GeoJSON.FeatureCollection | undefined)?.features ?? []).toHaveLength(0);
});

test('the reviewed hunt area is outlined while its queue is on the map', () => {
  const { store, map } = setup();
  store.set({ huntArea: [[-94.6, 35.3], [-94.5, 35.3], [-94.5, 35.4], [-94.6, 35.3]], candidates: [{ id: 'H-01' } as never] });
  expect((map.sources['hunt-draw'].data as GeoJSON.FeatureCollection).features).toHaveLength(1);
});

test('the hunt outline goes once the map shows other candidates', () => {
  const { store } = setup();
  store.set({ huntArea: [[-94.6, 35.3], [-94.5, 35.3], [-94.5, 35.4], [-94.6, 35.3]], candidates: [{ id: 'H-01' } as never] });
  expect(store.get().huntArea).not.toBeNull();
  store.set({ candidates: [{ id: 'C-01' } as never] });
  expect(store.get().huntArea).toBeNull();
});

// KL-032
test('the outline is not rebuilt for state changes that do not touch it', () => {
  const { store } = setup();
  const spy = vi.spyOn(JSON, 'stringify');
  for (let i = 0; i < 5; i++) store.set({ gps: { ...store.get().gps, heading: i } });
  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
});
