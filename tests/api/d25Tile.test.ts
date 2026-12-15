import { readFileSync } from 'node:fs';
import { config, makeHandler, makeVerify } from '../../api/d25-tile';
import { D25_TIMEOUT_MS } from '../../src/elevation/deadline';
import { tileUrl } from '../../src/pointcloud/d25Index';

const TILE = { block: 3, x: 2748000, y: 282000 };
const q = (p: Record<string, string> | string) => `https://k.test/api/d25-tile?${typeof p === 'string' ? p : new URLSearchParams(p)}`;
const good = q({ block: '3', x: '2748000', y: '282000' });
const signedIn = { authorization: 'Bearer user-token' };
const req = (url: string, headers: Record<string, string> = signedIn) => new Request(url, { headers });
const bytes = new Uint8Array([76, 65, 83, 70, 1, 2, 3]);

function setup(upstream: () => Promise<Response> = async () => new Response(bytes, { status: 200 }), verified = true) {
  const fetcher = vi.fn(upstream) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  const verify = vi.fn(async () => verified);
  return { fetcher, verify, handle: makeHandler({ fetcher, verify }) };
}

test('a signed-in request streams the tile from USGS, once, with no redirects and nothing cached', async () => {
  const { handle, fetcher, verify } = setup();
  const res = await handle(req(good));
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(res.headers.get('content-type')).toBe('application/octet-stream');
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(tileUrl(TILE), { redirect: 'error' });
  expect(verify).toHaveBeenCalledWith('user-token');
});

test('the upstream length is passed on when USGS sends one', async () => {
  const { handle } = setup(async () => new Response(bytes, { status: 200, headers: { 'content-length': String(bytes.length) } }));
  expect((await handle(req(good))).headers.get('content-length')).toBe(String(bytes.length));
});

test.each([
  ['no header', {}],
  ['a Basic header', { authorization: 'Basic abc' }],
  ['an empty bearer', { authorization: 'Bearer ' }],
])('%s is refused before anything is fetched', async (_n, headers) => {
  const { handle, fetcher } = setup();
  const res = await handle(req(good, headers));
  expect(res.status).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
});

test('a token Supabase does not accept is refused before anything is fetched', async () => {
  const { handle, fetcher } = setup(undefined, false);
  expect((await handle(req(good))).status).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
});

test.each([
  ['block 0', 'block=0&x=2748000&y=282000'],
  ['block 7', 'block=7&x=2748000&y=282000'],
  ['a word for a block', 'block=abc&x=2748000&y=282000'],
  ['a fractional block', 'block=3.5&x=2748000&y=282000'],
  ['x off the grid', 'block=3&x=2748001&y=282000'],
  ['a huge x', 'block=3&x=99999999999999999999&y=282000'],
  ['a tile in another block', 'block=4&x=2748000&y=282000'],
  ['a missing y', 'block=3&x=2748000'],
  ['a repeated x', 'block=3&x=2748000&y=282000&x=1'],
  ['a path in x', 'block=3&x=../../etc&y=282000'],
  ['hex digits', 'block=3&x=0x2a&y=282000'],
])('%s is a bad tile and nothing is fetched', async (_n, query) => {
  const { handle, fetcher } = setup();
  const res = await handle(req(q(query)));
  expect(res.status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});

test('USGS answering 404 is a 404; other failures are a 502', async () => {
  expect((await setup(async () => new Response('', { status: 404 })).handle(req(good))).status).toBe(404);
  expect((await setup(async () => new Response('', { status: 500 })).handle(req(good))).status).toBe(502);
  expect((await setup(async () => { throw new TypeError('network'); }).handle(req(good))).status).toBe(502);
  expect((await setup(async () => { throw new TypeError('redirect mode is set to error'); }).handle(req(good))).status).toBe(502);
});

describe('the sign-in check', () => {
  const env = { url: 'https://proj.supabase.test', key: 'anon-key' };

  test('asks Supabase who the token belongs to, and remembers a good answer for five minutes', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
    let now = 1_000;
    const verify = makeVerify(env, fetcher, () => now);
    expect(await verify('tok')).toBe(true);
    expect(await verify('tok')).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('https://proj.supabase.test/auth/v1/user', { headers: { apikey: 'anon-key', authorization: 'Bearer tok' } });
    now += 5 * 60_000 + 1;
    expect(await verify('tok')).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test('a refused token is false and is asked about again next time', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 401 })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
    const verify = makeVerify(env, fetcher);
    expect(await verify('bad')).toBe(false);
    expect(await verify('bad')).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test('is false without a network call when this build has no Supabase settings, and when Supabase cannot be reached', async () => {
    const fetcher = vi.fn(async () => { throw new TypeError('network'); }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
    expect(await makeVerify({}, fetcher)('tok')).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    expect(await makeVerify(env, fetcher)('tok')).toBe(false);
  });
});

test('the function may run at least as long as the phone waits for a tile, in code and in vercel.json', () => {
  const fromJson = JSON.parse(readFileSync('vercel.json', 'utf8')).functions['api/d25-tile.ts'].maxDuration;
  expect(fromJson).toBe(config.maxDuration);
  expect(config.maxDuration * 1000).toBeGreaterThanOrEqual(D25_TIMEOUT_MS);
});

test('the upstream length is not passed on when USGS compressed the body, since the length would then be wrong', async () => {
  const { handle } = setup(async () => new Response(bytes, { status: 200, headers: { 'content-length': '3', 'content-encoding': 'gzip' } }));
  const res = await handle(req(good));
  expect(res.headers.get('content-length')).toBeNull();
  expect(res.headers.get('content-encoding')).toBeNull();
});
