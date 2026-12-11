import { deleteArea, listAreas, saveArea, templatesFor, cacheName, AREAS_KEY } from '../../src/offline/areas';
import { fakeCaches, memStorage } from './fakeCaches';

const B: [number, number, number, number] = [-95.995, 36.145, -95.99, 36.15];
const png = () => new Response(new Uint8Array(100), { headers: { 'content-type': 'image/png' } });

test('templatesFor saves the hillshade base map, and the Canadian layer only where it could apply', () => {
  expect(templatesFor(B)).toHaveLength(1);
  expect(templatesFor(B)[0]).toContain('Hillshade%20Multidirectional');
  expect(templatesFor([-75.9, 45.4, -75.8, 45.5])).toHaveLength(2);
});

test('saveArea downloads every tile into its own cache and lists the area with its size', async () => {
  const { api, store } = fakeCaches();
  const storage = memStorage();
  const fetcher = vi.fn(async () => png());
  const progress: number[] = [];
  const r = await saveArea({ name: 'Bird Creek', bounds: B, zoom: 15 }, { caches: api, fetch: fetcher as never, storage, onProgress: (d) => progress.push(d), id: 'a1', now: () => '2026-12-11T12:00:00Z' });
  expect('data' in r).toBe(true);
  if (!('data' in r)) return;
  const n = fetcher.mock.calls.length;
  expect(n).toBeGreaterThan(10);
  expect(store.get(cacheName('a1'))!.size).toBe(n);
  expect(r.data).toMatchObject({ id: 'a1', name: 'Bird Creek', tiles: n, failed: 0, bytes: n * 100, savedAt: '2026-12-11T12:00:00Z', zMax: 17 });
  expect(progress.at(-1)).toBe(n);
  expect(listAreas(storage)).toEqual([r.data]);
  // Every request is a plain GET of a public tile: no location is sent anywhere else.
  for (const [u] of fetcher.mock.calls as unknown as [string][]) expect(u).toMatch(/^https:\/\/elevation\.nationalmap\.gov\//);
});

test('a tile that fails is counted, the rest are kept', async () => {
  const { api } = fakeCaches();
  let i = 0;
  const fetcher = vi.fn(async () => (++i % 5 === 0 ? new Response('no', { status: 500 }) : png()));
  const r = await saveArea({ name: 'x', bounds: B, zoom: 15 }, { caches: api, fetch: fetcher as never, storage: memStorage(), id: 'a2' });
  if (!('data' in r)) throw new Error('expected data');
  expect(r.data.failed).toBe(Math.floor(fetcher.mock.calls.length / 5));
  expect(r.data.tiles).toBe(fetcher.mock.calls.length - r.data.failed);
});

test('cancelling removes what was saved and lists nothing', async () => {
  const { api, store } = fakeCaches();
  const storage = memStorage();
  const ac = new AbortController();
  let i = 0;
  const fetcher = vi.fn(async () => { if (++i === 5) ac.abort(); return png(); });
  const r = await saveArea({ name: 'x', bounds: B, zoom: 15 }, { caches: api, fetch: fetcher as never, storage, id: 'a3', signal: ac.signal });
  expect(r).toEqual({ error: 'cancelled' });
  expect(store.has(cacheName('a3'))).toBe(false);
  expect(listAreas(storage)).toEqual([]);
});

test('an area too big for the cap is refused before any download', async () => {
  const fetcher = vi.fn();
  const r = await saveArea({ name: 'x', bounds: [-100, 30, -90, 40], zoom: 14 }, { caches: fakeCaches().api, fetch: fetcher as never, storage: memStorage() });
  expect(r).toEqual({ error: 'too-big' });
  expect(fetcher).not.toHaveBeenCalled();
});

test('deleteArea drops its cache and its listing; a broken listing reads as empty', async () => {
  const { api, store } = fakeCaches();
  const storage = memStorage();
  await saveArea({ name: 'x', bounds: B, zoom: 15 }, { caches: api, fetch: (async () => png()) as never, storage, id: 'a4' });
  await deleteArea('a4', { caches: api, storage });
  expect(store.has(cacheName('a4'))).toBe(false);
  expect(listAreas(storage)).toEqual([]);
  storage.setItem(AREAS_KEY, '{not json');
  expect(listAreas(storage)).toEqual([]);
});
