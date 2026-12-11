import { mountOfflineSheet } from '../../src/offline/offlineSheet';
import { mountSettings } from '../../src/ui/settings';
import { listAreas } from '../../src/offline/areas';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { fakeCaches, memStorage } from './fakeCaches';

const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
const SPIRO: [number, number, number, number] = [-94.62, 35.30, -94.60, 35.32];

function setup(view = { bounds: SPIRO, zoom: 15 }) {
  const store = createStore<AppState>({ ...initialState(), sheet: 'offline' });
  const root = document.createElement('div');
  const c = fakeCaches();
  const storage = memStorage();
  const fetch = vi.fn(async () => new Response(new Uint8Array(1000), { headers: { 'content-type': 'image/png' } }));
  const persist = vi.fn(async () => true);
  mountOfflineSheet(root, store, { caches: c.api, storage, fetch: fetch as unknown as typeof globalThis.fetch, getView: () => view, persist });
  return { store, root, c, storage, fetch, persist };
}

test('the sheet estimates the tiles for the map view and says what works offline', () => {
  const { root } = setup();
  expect(root.textContent).toMatch(/\d+ tiles/);
  expect(root.textContent).toMatch(/Hillshade/);
  expect(root.textContent).toMatch(/need a connection/);
  expect(root.textContent).toMatch(/stay on this phone/);
});

test('a view that is too large asks you to zoom in and cannot be saved', () => {
  const { root } = setup({ bounds: [-100, 30, -90, 40], zoom: 14 });
  expect(root.textContent).toMatch(/Zoom in/);
  expect(btn(root, 'Save this view').disabled).toBe(true);
});

test('saving downloads the tiles, asks to keep storage and lists the area', async () => {
  const { root, storage, fetch, persist, c } = setup();
  btn(root, 'Save this view').click();
  await vi.waitFor(() => expect(listAreas(storage)).toHaveLength(1));
  expect(persist).toHaveBeenCalled();
  expect(fetch).toHaveBeenCalled();
  expect(c.store.size).toBe(1);
  await vi.waitFor(() => expect(root.querySelector('.area-row')).toBeTruthy());
  expect(root.querySelector('.area-row')!.textContent).toMatch(/tiles/);
});

test('Delete removes the area and its tiles', async () => {
  const { root, storage, c } = setup();
  btn(root, 'Save this view').click();
  await vi.waitFor(() => expect(root.querySelector('.area-row')).toBeTruthy());
  btn(root.querySelector('.area-row')!, 'Delete').click();
  await vi.waitFor(() => expect(listAreas(storage)).toHaveLength(0));
  expect(c.store.size).toBe(0);
  await vi.waitFor(() => expect(root.querySelector('.area-row')).toBeNull());
});

test('Fly to switches to Hillshade, the view that works offline', async () => {
  const { root, store } = setup();
  btn(root, 'Save this view').click();
  await vi.waitFor(() => expect(root.querySelector('.area-row')).toBeTruthy());
  const fly = vi.fn();
  window.addEventListener('klidar:flyto', fly);
  btn(root.querySelector('.area-row')!, 'Fly to').click();
  expect(fly).toHaveBeenCalled();
  expect(store.get().view).toBe('hillshade');
  expect(store.get().sheet).toBe('none');
  window.removeEventListener('klidar:flyto', fly);
});

test('Settings opens Offline areas', () => {
  const store = createStore<AppState>({ ...initialState(), sheet: 'settings' });
  const root = document.createElement('div');
  mountSettings(root, store);
  btn(root, 'Offline areas').click();
  expect(store.get().sheet).toBe('offline');
});
