import { makeHandler, type Rpc } from '../../api/hunt-work';
import type { TileResult } from '../../src/hunt/scanTile';

const TILE = (id: string) => ({ id, hunt_id: 'h1', bbox: [-93.01, 36, -92.99, 36.02], core: [-93.0, 36.001, -92.991, 36.019], min_score: 30 });

function fakeRpc(tiles: ReturnType<typeof TILE>[], opts: { claimError?: { message: string; code?: string } } = {}) {
  const calls: { name: string; args: Record<string, unknown>; token?: string }[] = [];
  const make = (token?: string): Rpc => async (name, args) => {
    calls.push({ name, args, token });
    if (name === 'hunt_claim') {
      if (opts.claimError) return { data: null, error: opts.claimError };
      return { data: tiles.splice(0, 1), error: null };
    }
    return { data: null, error: null };
  };
  return { make, calls };
}

const env = { url: 'https://x.supabase.co', key: 'anon', cronSecret: 'c'.repeat(32), workerSecret: 'w'.repeat(64) };
const ok: TileResult = { candidates: [{ lat: 36.01, lng: -92.995, outline: [], score: 70, height_m: 1, diameter_m: 20, evidence: [], alt: 'Unknown' }], sources: ['P'] };
const post = (auth?: string) => new Request('https://k.test/api/hunt-work', { method: 'POST', headers: auth ? { authorization: auth } : {} });

test('without a bearer token nothing runs', async () => {
  const rpc = fakeRpc([TILE('t1')]);
  const res = await makeHandler(env, { client: rpc.make, scan: vi.fn() })(post());
  expect(res.status).toBe(401);
  expect(rpc.calls).toHaveLength(0);
});

test('without Supabase settings it answers 503', async () => {
  const res = await makeHandler({ ...env, url: undefined }, { client: fakeRpc([]).make, scan: vi.fn() })(post('Bearer jwt'));
  expect(res.status).toBe(503);
});

test('a signed-in user runs their own tiles with their own token, and results are submitted', async () => {
  const rpc = fakeRpc([TILE('t1'), TILE('t2')]);
  const scan = vi.fn(async () => ok);
  const res = await makeHandler(env, { client: rpc.make, scan, lanes: 1 })(post('Bearer user-jwt'));
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(await res.json()).toEqual({ scanned: 2, idle: true });
  expect(rpc.calls.every((c) => c.token === 'user-jwt')).toBe(true);
  expect(rpc.calls.some((c) => 'p_worker_secret' in c.args && c.args.p_worker_secret)).toBe(false);
  const submits = rpc.calls.filter((c) => c.name === 'hunt_submit');
  expect(submits.map((c) => c.args.p_tile)).toEqual(['t1', 't2']);
  expect(submits[0].args.p_candidates).toEqual(ok.candidates);
  expect(submits[0].args.p_engine).toMatch(/^\d+\.\d+\.\d+$/);
  expect(scan).toHaveBeenCalledWith({ bbox: TILE('t1').bbox, core: TILE('t1').core }, 30);
});

test('a failed scan is submitted as an error so the tile is retried', async () => {
  const rpc = fakeRpc([TILE('t1')]);
  await makeHandler(env, { client: rpc.make, scan: async () => ({ error: 'offline' }), lanes: 1 })(post('Bearer u'));
  const sub = rpc.calls.find((c) => c.name === 'hunt_submit')!;
  expect(sub.args).toMatchObject({ p_tile: 't1', p_error: 'offline', p_candidates: [] });
});

test('the cron job uses the worker secret, never a user token', async () => {
  const rpc = fakeRpc([TILE('t1')]);
  const res = await makeHandler(env, { client: rpc.make, scan: async () => ok, lanes: 1 })(new Request('https://k.test/api/hunt-work', { headers: { authorization: `Bearer ${env.cronSecret}` } }));
  expect(res.status).toBe(200);
  expect(rpc.calls.every((c) => c.token === undefined && c.args.p_worker_secret === env.workerSecret)).toBe(true);
});

test('the cron job without a worker secret does nothing', async () => {
  const rpc = fakeRpc([TILE('t1')]);
  const res = await makeHandler({ ...env, workerSecret: undefined }, { client: rpc.make, scan: vi.fn() })(new Request('https://k.test/api/hunt-work', { headers: { authorization: `Bearer ${env.cronSecret}` } }));
  expect(res.status).toBe(503);
  expect(rpc.calls).toHaveLength(0);
});

test('a rejected token answers 401 and a database error 502, without details', async () => {
  const bad = fakeRpc([], { claimError: { message: 'JWT expired', code: 'PGRST301' } });
  expect((await makeHandler(env, { client: bad.make, scan: vi.fn() })(post('Bearer old'))).status).toBe(401);
  const db = fakeRpc([], { claimError: { message: 'relation "hunt_tiles" does not exist' } });
  const res = await makeHandler(env, { client: db.make, scan: vi.fn() })(post('Bearer u'));
  expect(res.status).toBe(502);
  expect(await res.text()).not.toContain('relation');
});

test('no new tile starts after the time budget', async () => {
  let t = 0;
  const rpc = fakeRpc([TILE('t1'), TILE('t2'), TILE('t3')]);
  const scan = vi.fn(async () => { t += 30000; return ok; });
  const res = await makeHandler(env, { client: rpc.make, scan, lanes: 1, now: () => t })(post('Bearer u'));
  expect(await res.json()).toEqual({ scanned: 1, idle: false });
  expect(scan).toHaveBeenCalledTimes(1);
});

test('the daily job is scheduled once a day (the Hobby plan limit) and the function may run 300 s', async () => {
  const { readFileSync } = await import('node:fs');
  const v = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons: { path: string; schedule: string }[] };
  expect(v.crons).toEqual([{ path: '/api/hunt-work', schedule: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
  const { config } = await import('../../api/hunt-work');
  expect(config.maxDuration).toBe(300);
});

// KL-053, KL-073: Vercel treats a default export that is a function as an old-style Node handler
// (relative URL, no headers.get), even when GET and POST are also exported; that crashed every call
// in production. The web form is a default export with a fetch method, which serves every method.
test.each(['hunt-work', 'pointclouds', 'territories'])('api/%s exports a web fetch handler and no Node-style default function', async (name) => {
  const mod = (await import(`../../api/${name}.ts`)) as { default: unknown };
  expect(typeof mod.default).toBe('object');
  expect(typeof (mod.default as { fetch?: unknown }).fetch).toBe('function');
});

test('the hunt worker answers through its fetch handler', async () => {
  const mod = (await import('../../api/hunt-work')) as unknown as { default: { fetch: (r: Request) => Promise<Response> } };
  expect((await mod.default.fetch(new Request('https://x.test/api/hunt-work', { method: 'POST' }))).status).toBe(401);
});

test('the point-cloud lookup refuses a bad point through its fetch handler', async () => {
  const mod = (await import('../../api/pointclouds')) as unknown as { default: { fetch: (r: Request) => Promise<Response> } };
  expect((await mod.default.fetch(new Request('https://x.test/api/pointclouds?lat=abc&lng=1'))).status).toBe(400);
});

// KL-066
test('a hunt deleted while its tile was being scanned is skipped, and the run carries on', async () => {
  const tiles = [TILE('gone'), TILE('t2')];
  const calls: string[] = [];
  const make = (): Rpc => async (name, args) => {
    calls.push(`${name}:${String(args.p_tile ?? '')}`);
    if (name === 'hunt_claim') return { data: tiles.splice(0, 1), error: null };
    if (args.p_tile === 'gone') return { data: null, error: { message: 'no such tile', code: 'P0002' } };
    return { data: null, error: null };
  };
  const res = await makeHandler(env, { client: make, scan: async () => ok, lanes: 1 })(post('Bearer u'));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ scanned: 1, idle: true });
  expect(calls).toContain('hunt_submit:t2');
});

test('when one lane fails, the other finishes and submits its tile before the answer goes out', async () => {
  const tiles = [TILE('t1')];
  const calls: string[] = [];
  let claims = 0;
  const make = (): Rpc => async (name, args) => {
    calls.push(`${name}:${String(args.p_tile ?? '')}`);
    if (name === 'hunt_claim') return ++claims === 2 ? { data: null, error: { message: 'boom' } } : { data: tiles.splice(0, 1), error: null };
    return { data: null, error: null };
  };
  const scan = () => new Promise<TileResult>((r) => setTimeout(() => r(ok), 20));
  const res = await makeHandler(env, { client: make, scan, lanes: 2 })(post('Bearer u'));
  expect(res.status).toBe(502);
  expect(calls).toContain('hunt_submit:t1');
  // The failure stops new tiles from starting.
  expect(calls.filter((c) => c.startsWith('hunt_claim'))).toHaveLength(2);
});
