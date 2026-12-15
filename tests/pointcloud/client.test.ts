import { datasetsAt, loadOwnPoints, loadPoints } from '../../src/pointcloud/client';

test('datasetsAt asks the server function with a rounded point', async () => {
  const fetcher = vi.fn(async (_u: string) => new Response(JSON.stringify({ datasets: [{ base: 'b', name: 'N', year: 2019 }] })));
  const r = await datasetsAt(36.149979, -95.990001, fetcher as never);
  expect(fetcher.mock.calls[0][0]).toBe('/api/pointclouds?lat=36.15&lng=-95.99');
  expect('data' in r && r.data[0].name).toBe('N');
  expect(await datasetsAt(1, 1, (async () => { throw new TypeError('x'); }) as never)).toEqual({ error: 'offline' });
  expect(await datasetsAt(1, 1, (async () => new Response('', { status: 502 })) as never)).toEqual({ error: 'unavailable' });
});

test('loadPoints says no-data when no dataset covers the spot, without starting a worker', async () => {
  const worker = vi.fn();
  expect(await loadPoints(1, 1, () => {}, { datasets: async () => ({ data: [] }), worker })).toEqual({ error: 'no-data' });
  expect(worker).not.toHaveBeenCalled();
});

test('loadPoints relays progress and the worker result, then stops the worker', async () => {
  const fake = { onmessage: null as ((e: MessageEvent) => void) | null, onerror: null, terminate: vi.fn(), postMessage: vi.fn() };
  const progress: number[] = [];
  const p = loadPoints(36, -96, (d, t) => progress.push(d / t), { datasets: async () => ({ data: [{ base: 'b', name: 'N', year: 2019 }] }), worker: () => fake as never });
  await vi.waitFor(() => expect(fake.postMessage).toHaveBeenCalledWith({ lat: 36, lng: -96, datasets: [{ base: 'b', name: 'N', year: 2019 }] }));
  fake.onmessage!({ data: { type: 'progress', done: 1, total: 2 } } as MessageEvent);
  fake.onmessage!({ data: { type: 'done', points: { n: 5 } } } as MessageEvent);
  expect(await p).toEqual({ data: { n: 5 } });
  expect(progress).toEqual([0.5]);
  expect(fake.terminate).toHaveBeenCalled();
});

test('a server answer that is not the expected data is "unavailable", not "offline"', async () => {
  const { datasetsAt } = await import('../../src/pointcloud/client');
  const html = (async () => new Response('<!doctype html><title>app</title>', { status: 200 })) as never;
  expect(await datasetsAt(1, 1, html)).toEqual({ error: 'unavailable' });
  expect(await datasetsAt(1, 1, (async () => new Response('nope', { status: 404 })) as never)).toEqual({ error: 'unavailable' });
  expect(await datasetsAt(1, 1, (async () => new Response('{}', { status: 200 })) as never)).toEqual({ error: 'unavailable' });
});

test('loadPoints sends the box size to the worker only when one was given', async () => {
  const fake = { onmessage: null as ((e: MessageEvent) => void) | null, onerror: null, terminate: vi.fn(), postMessage: vi.fn() };
  const datasets = async () => ({ data: [{ base: 'b', name: 'N', year: 2019 }] });
  const p = loadPoints(36, -96, () => {}, { datasets, worker: () => fake as never, sizeM: 320 });
  await vi.waitFor(() => expect(fake.postMessage).toHaveBeenCalledWith({ lat: 36, lng: -96, datasets: [{ base: 'b', name: 'N', year: 2019 }], sizeM: 320 }));
  fake.onmessage!({ data: { type: 'error', error: 'no-data' } } as MessageEvent);
  expect(await p).toEqual({ error: 'no-data' });
});

const own = { name: 'site.copc.laz', bounds: [-96, 36, -95.9, 36.1] as [number, number, number, number], points: 10, wkt: 'WKT' };
const fakeWorker = () => ({ onmessage: null as ((e: MessageEvent) => void) | null, onerror: null as (() => void) | null, terminate: vi.fn(), postMessage: vi.fn() });

test('loadOwnPoints posts the file, wkt and spot and relays progress and the result', async () => {
  const fake = fakeWorker();
  const file = new File([new Uint8Array(4)], 'site.copc.laz');
  const progress: number[] = [];
  const p = loadOwnPoints(file, own, 36.05, -95.95, (d, t) => progress.push(d / t), { worker: () => fake as never });
  expect(fake.postMessage).toHaveBeenCalledWith({ kind: 'file', file, wkt: 'WKT', name: 'site.copc.laz', lat: 36.05, lng: -95.95 });
  fake.onmessage!({ data: { type: 'progress', done: 1, total: 4 } } as MessageEvent);
  fake.onmessage!({ data: { type: 'done', points: { n: 5, dataset: 'site.copc.laz' } } } as MessageEvent);
  expect(await p).toEqual({ data: { n: 5, dataset: 'site.copc.laz' } });
  expect(progress).toEqual([0.25]);
});

test('an empty own result is no-data', async () => {
  const fake = fakeWorker();
  const p = loadOwnPoints(new File([], 'a'), own, 36, -96, () => {}, { worker: () => fake as never });
  fake.onmessage!({ data: { type: 'done', points: { n: 0 } } } as MessageEvent);
  expect(await p).toEqual({ error: 'no-data' });
});

test('an own-file worker error is unavailable, and a reported error is relayed', async () => {
  const a = fakeWorker();
  const pa = loadOwnPoints(new File([], 'a'), own, 36, -96, () => {}, { worker: () => a as never });
  a.onerror!();
  expect(await pa).toEqual({ error: 'unavailable' });
  const b = fakeWorker();
  const pb = loadOwnPoints(new File([], 'a'), own, 36, -96, () => {}, { worker: () => b as never });
  b.onmessage!({ data: { type: 'error', error: 'no-data' } } as MessageEvent);
  expect(await pb).toEqual({ error: 'no-data' });
});

test('the own-file worker is terminated after a result', async () => {
  const fake = fakeWorker();
  const p = loadOwnPoints(new File([], 'a'), own, 36, -96, () => {}, { worker: () => fake as never });
  fake.onmessage!({ data: { type: 'done', points: { n: 3 } } } as MessageEvent);
  await p;
  expect(fake.terminate).toHaveBeenCalledTimes(1);
});
