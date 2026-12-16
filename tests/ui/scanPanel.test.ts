import { runScan, STEP_TEXT } from '../../src/ui/scanPanel';
import { outlineFeatures, reticleElement } from '../../src/map/reticles';
import { toCandidates } from '../../src/scan/client';
import { createStore, initialState } from '../../src/state/store';
import { mountToast } from '../../src/ui/toast';
import type { ScanJob } from '../../src/scan/client';
import type { ScanStep } from '../../src/scan/pipeline';
import { CANDS } from './fakeCandidates';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const view = { bounds: [-94.58, 35.30, -94.56, 35.32] as [number, number, number, number] };

function fakeScan() {
  let stepCb: (s: ScanStep, pct: number) => void = () => {};
  let resolve!: (c: typeof CANDS) => void, reject!: (e: unknown) => void;
  const done = new Promise<typeof CANDS>((a, b) => { resolve = a; reject = b; });
  const cancel = vi.fn();
  const job: ScanJob = { done, cancel, onStep: (cb) => { stepCb = cb; } };
  return { job, step: (s: ScanStep) => stepCb(s, 50), resolve, reject, cancel, scan: vi.fn(() => job) };
}

const toasts = () => {
  const seen: string[] = [];
  window.addEventListener('klidar:toast', (e) => seen.push(String((e as CustomEvent).detail)));
  return seen;
};

test('steps show in order and results reach the store', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  const root = document.createElement('div');
  const f = fakeScan();
  const run = runScan(root, s, view, { scan: f.scan });
  const label = () => root.querySelector('.scan-step')!.getAttribute('aria-label');
  f.step('fetch'); await vi.advanceTimersByTimeAsync(50);
  expect(label()).toBe(STEP_TEXT.fetch);
  f.step('relief'); await vi.advanceTimersByTimeAsync(50);
  expect(label()).toBe(STEP_TEXT.relief);
  f.resolve(CANDS);
  await vi.advanceTimersByTimeAsync(2000);
  await run;
  expect(s.get().candidates).toEqual(CANDS);
  expect(root.querySelector('.scan-panel')).toBeNull();
});

test('Cancel stops the scan and a late result never lands', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const, candidates: [] });
  const root = document.createElement('div');
  const f = fakeScan();
  const run = runScan(root, s, view, { scan: f.scan });
  const cancel = root.querySelector<HTMLButtonElement>('[aria-label="Cancel scan"]')!;
  expect(parseInt(cancel.style.minHeight)).toBeGreaterThanOrEqual(44);
  cancel.click();
  expect(f.cancel).toHaveBeenCalled();
  expect(root.querySelector('.scan-panel')).toBeNull();
  f.resolve(CANDS);
  await vi.advanceTimersByTimeAsync(2000);
  await run;
  expect(s.get().candidates).toEqual([]);
});

// no-tiles opens the no-coverage screen instead of a toast (tests/ui/m2.test.ts).
test.each([
  ['offline', 'Elevation service not responding. Try again.'],
  ['read-failed', 'Elevation service not responding. Try again.'],
  ['unavailable', 'The elevation service is having trouble. Try again later.'],
])('error %s shows a plain message', async (code, msg) => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  const root = document.createElement('div');
  const seen = toasts();
  const f = fakeScan();
  const run = runScan(root, s, view, { scan: f.scan });
  f.reject(Object.assign(new Error('x'), { code }));
  await vi.advanceTimersByTimeAsync(100);
  await run;
  expect(seen).toContain(msg);
  expect(root.querySelector('.scan-panel')).toBeNull();
});

test('a scan ended by a newer scan closes its panel without an error message', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  const root = document.createElement('div');
  const seen = toasts();
  const f = fakeScan();
  const run = runScan(root, s, view, { scan: f.scan });
  f.reject(Object.assign(new Error('Scan cancelled'), { name: 'AbortError', code: 'aborted' }));
  await vi.advanceTimersByTimeAsync(100);
  await run;
  expect(seen).toEqual([]);
  expect(root.querySelector('.scan-panel')).toBeNull();
});

test('zero results says so', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  const root = document.createElement('div');
  const seen = toasts();
  const f = fakeScan();
  const run = runScan(root, s, view, { scan: f.scan });
  f.resolve([]);
  await vi.advanceTimersByTimeAsync(2000);
  await run;
  expect(seen).toContain('No rises found in view');
});

test('a scan that finds nothing clears the candidates left from the last area', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const, candidates: CANDS, dock: { expanded: true, index: 2 } });
  const root = document.createElement('div');
  const f = fakeScan();
  const run = runScan(root, s, view, { scan: f.scan });
  f.resolve([]);
  await vi.advanceTimersByTimeAsync(2000);
  await run;
  expect(s.get().candidates).toEqual([]);
  expect(s.get().dock).toEqual({ expanded: false, index: 0 });
});

test('no scan where there is no lidar coverage', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'no-coverage' as const });
  const f = fakeScan();
  const seen = toasts();
  await runScan(document.createElement('div'), s, view, { scan: f.scan });
  expect(f.scan).not.toHaveBeenCalled();
  expect(seen).toContain('No lidar here to scan');
});

test('toCandidates numbers results and converts to lng/lat', () => {
  const c = toCandidates([{ x: 357402, y: 3908761, outline: [[357392, 3908771], [357412, 3908751]], score: 80, heightM: 1.23, diameterM: 21.4, evidence: ['e'], alt: 'Unknown', recorded: false, kind: 'mound', components: { persistence: 1, match: 1, roundness: 1, height: 1, penalties: [] } }], 15);
  expect(c[0].id).toBe('C-01');
  expect(c[0].lng).toBeCloseTo(-94.5686, 3);
  expect(c[0].lat).toBeCloseTo(35.3119, 3);
  expect(c[0].outline).toHaveLength(2);
  expect(c[0].diameterM).toBe(21);
  expect(c[0].riseM).toBe(1.2);
});

test('reticles carry their tag and recorded ones are muted', () => {
  const a = reticleElement(CANDS[0]);
  expect(a.textContent).toContain('C-01 · 82');
  expect(a.classList.contains('recorded')).toBe(false);
  const b = reticleElement(CANDS[2]);
  expect(b.classList.contains('recorded')).toBe(true);
  expect(outlineFeatures(CANDS).features).toHaveLength(0); // fake candidates have no outline
});

void mountToast;

test('the scan button hides while a scan runs', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  const f = fakeScan();
  const run = runScan(document.createElement('div'), s, view, { scan: f.scan });
  expect(document.body.classList.contains('scanning')).toBe(true);
  f.resolve(CANDS);
  await vi.advanceTimersByTimeAsync(2000);
  await run;
  expect(document.body.classList.contains('scanning')).toBe(false);
});
