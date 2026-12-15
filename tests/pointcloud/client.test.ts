import { datasetsAt, loadPoints } from '../../src/pointcloud/client';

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
