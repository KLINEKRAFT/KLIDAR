// A phone with storage blocked or full (private mode, quota) must not stop the app.
import { mountOfflineSheet } from '../../src/offline/offlineSheet';
import { mountFieldSheet } from '../../src/field/fieldSheet';
import { mountRail } from '../../src/ui/rail';
import { deleteArea, listAreas, saveArea, cacheName } from '../../src/offline/areas';
import { safeLocal } from '../../src/state/storage';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { fakeCaches, memStorage } from './fakeCaches';

const B: [number, number, number, number] = [-95.995, 36.145, -95.99, 36.15];
const png = () => new Response(new Uint8Array(100), { headers: { 'content-type': 'image/png' } });
const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;

const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!;
const block = () => Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });
afterEach(() => Object.defineProperty(globalThis, 'localStorage', real));

test('with storage blocked, safeLocal still gives a store that works for this visit', () => {
  block();
  const s = safeLocal();
  s.setItem('k', 'v');
  expect(s.getItem('k')).toBe('v');
  s.removeItem('k');
  expect(s.getItem('k')).toBeNull();
});

test('with storage blocked, the offline sheet still mounts and opens', () => {
  block();
  const store = createStore<AppState>({ ...initialState(), sheet: 'offline' });
  const root = document.createElement('div');
  expect(() => mountOfflineSheet(root, store, { caches: fakeCaches().api, getView: () => ({ bounds: B, zoom: 15 }) })).not.toThrow();
  expect(root.textContent).toContain('No saved areas yet.');
});

test('with storage blocked, My location still shows the notice and can be turned on', async () => {
  block();
  const store = createStore<AppState>(initialState());
  const root = document.createElement('div');
  mountRail(root, store);
  mountFieldSheet(root, store);
  root.querySelector<HTMLButtonElement>('[aria-label="My location"]')!.click();
  expect(store.get().sheet).toBe('field');
  btn(root, 'Turn on location').click();
  await vi.waitFor(() => expect(store.get().gps.on).toBe(true));
  expect(store.get().sheet).toBe('none');
});

test('when the area list cannot be written, the save fails cleanly and the downloaded tiles are removed', async () => {
  const { api, store } = fakeCaches();
  const storage = { ...memStorage(), setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } } as Storage;
  const r = await saveArea({ name: 'x', bounds: B, zoom: 15 }, { caches: api, fetch: (async () => png()) as never, storage, id: 'q1' });
  expect(r).toEqual({ error: 'storage' });
  expect(store.has(cacheName('q1'))).toBe(false);
});

test('when the tile cache cannot be opened, the save fails cleanly', async () => {
  const api = { open: async () => { throw new DOMException('denied', 'SecurityError'); }, delete: async () => false } as unknown as CacheStorage;
  await expect(saveArea({ name: 'x', bounds: B, zoom: 15 }, { caches: api, fetch: (async () => png()) as never, storage: memStorage(), id: 'q2' })).resolves.toEqual({ error: 'storage' });
});

test('deleting an area does not throw when the list cannot be rewritten', async () => {
  const { api } = fakeCaches();
  const storage = memStorage();
  await saveArea({ name: 'x', bounds: B, zoom: 15 }, { caches: api, fetch: (async () => png()) as never, storage, id: 'q3' });
  expect(listAreas(storage)).toHaveLength(1);
  storage.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  await expect(deleteArea('q3', { caches: api, storage })).resolves.toBeUndefined();
});
