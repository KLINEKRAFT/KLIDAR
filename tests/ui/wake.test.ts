// A scan keeps the phone's screen on, so it is not cut off by the auto-lock halfway through.
import { holdAwake } from '../../src/ui/wake';
import { runScan } from '../../src/ui/scanPanel';
import { createStore, initialState } from '../../src/state/store';
import type { ScanJob } from '../../src/scan/client';

function fakeWakeLock() {
  const held: { released: boolean; release: () => Promise<void> }[] = [];
  const api = {
    request: vi.fn(async () => {
      const s = { released: false, release: async () => { s.released = true; } };
      held.push(s);
      return s;
    }),
  };
  Object.defineProperty(navigator, 'wakeLock', { value: api, configurable: true });
  return { api, held };
}

afterEach(() => { Reflect.deleteProperty(navigator, 'wakeLock'); });

test('holding the screen awake asks once and lets go when released', async () => {
  const { api, held } = fakeWakeLock();
  const release = holdAwake();
  await Promise.resolve(); await Promise.resolve();
  expect(api.request).toHaveBeenCalledWith('screen');
  release();
  await Promise.resolve();
  expect(held[0].released).toBe(true);
});

test('a phone without a wake lock still scans', () => {
  expect(() => holdAwake()()).not.toThrow();
});

test('the lock is taken again when the app comes back to the front', async () => {
  const { api } = fakeWakeLock();
  const release = holdAwake();
  await Promise.resolve(); await Promise.resolve();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
  await Promise.resolve();
  expect(api.request).toHaveBeenCalledTimes(2);
  release();
  document.dispatchEvent(new Event('visibilitychange'));
  expect(api.request).toHaveBeenCalledTimes(2);
});

test('a scan holds the screen awake until it finishes', async () => {
  const { held } = fakeWakeLock();
  const store = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  let finish!: () => void;
  const job: ScanJob = { done: new Promise((r) => { finish = () => r([]); }), cancel: () => {}, onStep: () => {} };
  const run = runScan(document.createElement('div'), store, { bounds: [0, 0, 1, 1] }, { scan: () => job });
  await Promise.resolve(); await Promise.resolve();
  expect(held.length).toBe(1);
  expect(held[0].released).toBe(false);
  finish();
  await run;
  await Promise.resolve();
  expect(held[0].released).toBe(true);
});
