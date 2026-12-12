import { timedFetch, withDeadline } from '../../src/elevation/deadline';
import { findTiles } from '../../src/elevation/tiles';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A fetch that never answers, and fails only when its signal aborts. */
const stalled: typeof fetch = (_u, init) => new Promise((_res, rej) => {
  init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
});

test('a timed fetch gives up on a request that never answers', async () => {
  const p = timedFetch(5000, stalled)('https://example.test/x');
  let failed = false;
  p.catch(() => { failed = true; });
  await vi.advanceTimersByTimeAsync(4999);
  expect(failed).toBe(false);
  await vi.advanceTimersByTimeAsync(2);
  expect(failed).toBe(true);
});

test('a timed fetch passes a quick answer through', async () => {
  const ok = { ok: true } as Response;
  await expect(timedFetch(5000, async () => ok)('https://example.test/x')).resolves.toBe(ok);
});

test('the tile lookup reports the service as not responding when it stalls', async () => {
  const p = findTiles([-95, 36, -94.99, 36.01], timedFetch(5000, stalled));
  const seen = p.catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(5001);
  expect(await seen).toMatchObject({ code: 'offline' });
});

test('a deadline rejects work that never finishes, and leaves finished work alone', async () => {
  const late = withDeadline(new Promise<number>(() => {}), 1000, () => new Error('too slow'));
  const seen = late.catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(1001);
  expect(await seen).toMatchObject({ message: 'too slow' });
  await expect(withDeadline(Promise.resolve(3), 1000, () => new Error('too slow'))).resolves.toBe(3);
  await expect(withDeadline(Promise.reject(new Error('own')), 1000, () => new Error('too slow'))).rejects.toThrow('own');
});

test('the lookup limit is longer than the 30 s at which the USGS gateway itself gives up', async () => {
  const { LOOKUP_TIMEOUT_MS } = await import('../../src/elevation/deadline');
  expect(LOOKUP_TIMEOUT_MS).toBeGreaterThan(30_000);
});
