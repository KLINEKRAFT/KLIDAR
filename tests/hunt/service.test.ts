import { createHuntsService, estimateHours, MAX_AREA_KM2 } from '../../src/hunt/service';
import type { Ring } from '../../src/hunt/tiles';

function stub(opts: { signedIn?: boolean; rows?: unknown[]; rpcError?: string } = {}) {
  const calls: { op: string; table?: string; args?: unknown }[] = [];
  const chain = (table: string, op: string, args?: unknown) => {
    const rec = { op, table, args: args as unknown, filters: [] as unknown[] };
    calls.push(rec);
    const api: Record<string, unknown> = {
      select: () => api, order: () => api, limit: () => api, single: () => api,
      eq: (k: string, v: unknown) => { rec.filters.push([k, v]); return api; },
      then: (res: (v: unknown) => unknown) => Promise.resolve({ data: op === 'select' ? opts.rows ?? [] : null, error: null }).then(res),
    };
    return api;
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: opts.signedIn === false ? null : { access_token: 'tok', user: { id: 'u1' } } } }) },
    from: (t: string) => ({
      select: () => chain(t, 'select'),
      update: (p: unknown) => chain(t, 'update', p),
      delete: () => chain(t, 'delete'),
    }),
    rpc: async (name: string, args: unknown) => { calls.push({ op: 'rpc', table: name, args }); return opts.rpcError ? { data: null, error: { message: opts.rpcError } } : { data: { id: 'h1', name: 'Test' }, error: null }; },
  };
  return { client: client as never, calls };
}

const box = (w: number, s: number, e: number, n: number): Ring => [[w, s], [e, s], [e, n], [w, n]];

test('create sends the area, its tiles and the scan sensitivity in one call', async () => {
  const { client, calls } = stub();
  const r = await createHuntsService(client).create('Le Flore test', box(-94.6, 35.3, -94.55, 35.34), 30);
  expect(r).toEqual({ data: { id: 'h1', name: 'Test' } });
  const call = calls.find((c) => c.op === 'rpc')!;
  expect(call.table).toBe('hunt_create');
  const a = call.args as { p_name: string; p_area: { type: string; coordinates: number[][][] }; p_area_km2: number; p_tiles: { idx: number }[]; p_min_score: number };
  expect(a.p_name).toBe('Le Flore test');
  expect(a.p_area.type).toBe('Polygon');
  // The ring is closed for GeoJSON.
  expect(a.p_area.coordinates[0][0]).toEqual(a.p_area.coordinates[0][a.p_area.coordinates[0].length - 1]);
  expect(a.p_area_km2).toBeGreaterThan(15);
  expect(a.p_tiles.length).toBeGreaterThan(4);
  expect(a.p_min_score).toBe(30);
});

test('create refuses an area over the cap or without a shape, without calling the database', async () => {
  const { client, calls } = stub();
  const big = await createHuntsService(client).create('Too big', box(-97, 35, -96, 36), 30);
  expect(big).toEqual({ error: `Areas over ${MAX_AREA_KM2} km2 are too big for one hunt` });
  expect(await createHuntsService(client).create('Line', [[0, 0], [1, 1]], 30)).toEqual({ error: 'Outline the area with at least 3 points' });
  expect(await createHuntsService(client).create(' ', box(-94.6, 35.3, -94.55, 35.34), 30)).toEqual({ error: 'Name the hunt' });
  expect(calls).toHaveLength(0);
});

test('signed out, nothing is sent', async () => {
  const { client, calls } = stub({ signedIn: false });
  expect(await createHuntsService(client).list()).toEqual({ error: 'signed-out' });
  expect(calls).toHaveLength(0);
});

test('candidates come best first for one hunt; marking seen and pausing touch only that row', async () => {
  const { client, calls } = stub({ rows: [{ id: 'c1' }] });
  const svc = createHuntsService(client);
  expect(await svc.candidates('h1')).toEqual({ data: [{ id: 'c1' }] });
  await svc.markSeen('c1');
  await svc.setPaused('h1', true);
  await svc.setPaused('h1', false);
  expect(calls.map((c) => `${c.op}:${c.table}`)).toEqual(['select:hunt_candidates', 'update:hunt_candidates', 'update:hunts', 'update:hunts']);
  expect((calls[0] as unknown as { filters: unknown[] }).filters).toEqual([['hunt_id', 'h1']]);
  expect(calls[1].args).toEqual({ seen: true });
  expect(calls[2].args).toEqual({ status: 'paused' });
  expect(calls[3].args).toEqual({ status: 'running' });
});

test('work posts to the worker with the access token and passes its answer back', async () => {
  const { client } = stub();
  const fetcher = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ scanned: 2, idle: false })));
  expect(await createHuntsService(client, fetcher as never).work()).toEqual({ data: { scanned: 2, idle: false } });
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe('/api/hunt-work');
  expect(init?.method).toBe('POST');
  expect((init?.headers as Record<string, string>).authorization).toBe('Bearer tok');
  const off = vi.fn(async () => { throw new TypeError('network'); });
  expect(await createHuntsService(client, off as never).work()).toEqual({ error: 'offline' });
  const down = vi.fn(async () => new Response('database unavailable', { status: 502 }));
  expect(await createHuntsService(client, down as never).work()).toEqual({ error: 'unavailable' });
});

test('estimateHours gives a rough scanning time for a tile count', () => {
  expect(estimateHours(0)).toBe(0);
  expect(estimateHours(600)).toBeGreaterThan(1);
  expect(estimateHours(600)).toBeLessThan(6);
});
