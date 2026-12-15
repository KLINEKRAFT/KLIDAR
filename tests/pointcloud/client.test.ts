import { datasetsAt, loadD25Points, loadOwnPoints, loadPoints } from '../../src/pointcloud/client';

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

describe('loadD25Points', () => {
  const tiles = [{ block: 3, x: 2748000, y: 282000 }, { block: 3, x: 2750000, y: 282000 }];

  test('posts the tiles, the spot and the sign-in token, relays progress and the result, then stops the worker', async () => {
    const fake = fakeWorker();
    const progress: number[] = [];
    const p = loadD25Points(35.75, -95.37, (d, t) => progress.push(d / t), { tiles: () => tiles, token: async () => 'tok', worker: () => fake as never });
    await vi.waitFor(() => expect(fake.postMessage).toHaveBeenCalledWith({ kind: 'd25', tiles, lat: 35.75, lng: -95.37, token: 'tok' }));
    fake.onmessage!({ data: { type: 'progress', done: 1, total: 2 } } as MessageEvent);
    fake.onmessage!({ data: { type: 'done', points: { n: 7 } } } as MessageEvent);
    expect(await p).toEqual({ data: { n: 7 } });
    expect(progress).toEqual([0.5]);
    expect(fake.terminate).toHaveBeenCalledTimes(1);
  });

  test('sends the box size only when one was given, and asks for the tiles of that box', async () => {
    const fake = fakeWorker();
    const asked: unknown[][] = [];
    const p = loadD25Points(35.75, -95.37, () => {}, { tiles: (...a) => { asked.push(a); return tiles; }, token: async () => 'tok', worker: () => fake as never, sizeM: 320 });
    await vi.waitFor(() => expect(fake.postMessage).toHaveBeenCalledWith({ kind: 'd25', tiles, lat: 35.75, lng: -95.37, token: 'tok', sizeM: 320 }));
    expect(asked).toEqual([[35.75, -95.37, 320]]);
    fake.onmessage!({ data: { type: 'error', error: 'offline' } } as MessageEvent);
    expect(await p).toEqual({ error: 'offline' });
  });

  test('no covering tile is no-data and no worker starts; no sign-in is unavailable and no worker starts', async () => {
    const worker = vi.fn();
    expect(await loadD25Points(1, 1, () => {}, { tiles: () => [], token: async () => 'tok', worker })).toEqual({ error: 'no-data' });
    expect(await loadD25Points(35.75, -95.37, () => {}, { tiles: () => tiles, token: async () => null, worker })).toEqual({ error: 'unavailable' });
    expect(worker).not.toHaveBeenCalled();
  });
});

describe('cancelling a read', () => {
  const own2 = { name: 'a.laz', bounds: [-96, 36, -95.9, 36.1] as [number, number, number, number], points: 1, wkt: 'W' };
  const starters: [string, (signal: AbortSignal, worker: () => Worker) => Promise<unknown>][] = [
    ['3DEP', (signal, worker) => loadPoints(36, -96, () => {}, { datasets: async () => ({ data: [{ base: 'b', name: 'N', year: 2019 }] }), worker, signal })],
    ['own file', (signal, worker) => loadOwnPoints(new File([], 'a.laz'), own2, 36, -96, () => {}, { worker, signal })],
    ['2025 lidar', (signal, worker) => loadD25Points(35.75, -95.37, () => {}, { tiles: () => [{ block: 3, x: 2748000, y: 282000 }], token: async () => 'tok', worker, signal })],
  ];

  test.each(starters)('%s: aborting stops the worker and answers unavailable', async (_n, start) => {
    const fake = fakeWorker();
    const ctl = new AbortController();
    const p = start(ctl.signal, () => fake as never);
    await vi.waitFor(() => expect(fake.postMessage).toHaveBeenCalled());
    ctl.abort();
    expect(await p).toEqual({ error: 'unavailable' });
    expect(fake.terminate).toHaveBeenCalledTimes(1);
  });

  test.each(starters)('%s: a signal that is already aborted starts no worker', async (_n, start) => {
    const worker = vi.fn();
    const ctl = new AbortController();
    ctl.abort();
    expect(await start(ctl.signal, worker as never)).toEqual({ error: 'unavailable' });
    expect(worker).not.toHaveBeenCalled();
  });

  test('a result that arrives first is not changed by a later abort', async () => {
    const fake = fakeWorker();
    const ctl = new AbortController();
    const p = loadOwnPoints(new File([], 'a.laz'), own2, 36, -96, () => {}, { worker: () => fake as never, signal: ctl.signal });
    fake.onmessage!({ data: { type: 'done', points: { n: 3 } } } as MessageEvent);
    ctl.abort();
    expect(await p).toEqual({ data: { n: 3 } });
    expect(fake.terminate).toHaveBeenCalledTimes(1);
  });
});
