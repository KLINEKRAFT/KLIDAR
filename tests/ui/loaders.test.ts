import { frame, drawOnce, AUG } from '../../src/ui/aug';
import { formatLatLng, mountCoords } from '../../src/ui/coords';
import { mountBoot } from '../../src/ui/boot';
import { runScanPreview } from '../../src/ui/scanPreview';
import { SAMPLE_CANDIDATES } from '../../src/data/sampleCandidates';
import { createStore, initialState } from '../../src/state/store';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('frame applies augmented-ui chamfer and border', () => {
  const d = frame(document.createElement('div'));
  expect(d.getAttribute('data-augmented-ui')).toBe(AUG);
  expect(AUG).toBe('tl-clip br-clip border');
});

test('drawOnce runs the border draw then clears it', async () => {
  const d = frame(document.createElement('div'));
  const p = drawOnce(d, 1100);
  expect(d.classList.contains('draw')).toBe(true);
  await vi.advanceTimersByTimeAsync(1200);
  await p;
  expect(d.classList.contains('draw')).toBe(false);
});

test.each([
  [36.15, -95.99, '36.1500 N  95.9900 W'],
  [-12.5, 130.25, '12.5000 S  130.2500 E'],
])('formats %f, %f', (lat, lng, want) => expect(formatLatLng(lat, lng)).toBe(want));

test('coordinate readout decodes to the new center', async () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountCoords(root, s);
  s.set({ center: { lat: 35.3127, lng: -94.6231 } });
  await vi.advanceTimersByTimeAsync(1000);
  expect(root.querySelector('.coords-value')!.textContent).toBe('35.3127 N  94.6231 W');
  expect(root.textContent).toContain('3DEP · BEST AVAILABLE');
});

test('boot screen steps through real events and leaves once terrain answers', async () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  let fontsDone!: () => void;
  mountBoot(root, s, { fontsReady: new Promise<void>(r => (fontsDone = r)), minMs: 800, maxMs: 8000 });
  await vi.advanceTimersByTimeAsync(900);
  expect(root.querySelector('.boot')).not.toBeNull();
  expect(root.querySelector('.boot-step')!.textContent).toBe('LOADING FONTS');
  fontsDone();
  await vi.advanceTimersByTimeAsync(900);
  expect(root.querySelector('.boot-step')!.textContent).toBe('FETCHING TERRAIN');
  s.set({ terrainStatus: 'ok' });
  await vi.advanceTimersByTimeAsync(2000);
  expect(root.querySelector('.boot')).toBeNull();
});

test('boot screen never blocks longer than maxMs', async () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountBoot(root, s, { fontsReady: new Promise<void>(() => {}), minMs: 800, maxMs: 3000 });
  await vi.advanceTimersByTimeAsync(4000);
  expect(root.querySelector('.boot')).toBeNull();
});

test('scan preview steps, then reveals the sample candidates', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  const root = document.createElement('div');
  const done = runScanPreview(root, s, { stepMs: 500 });
  await vi.advanceTimersByTimeAsync(100);
  const panel = root.querySelector('.scan-panel')!;
  expect(panel.classList.contains('tracing')).toBe(true);
  expect(panel.textContent).toContain('PREVIEW');
  expect(s.get().candidates).toEqual([]);
  await vi.advanceTimersByTimeAsync(4000);
  await done;
  expect(s.get().candidates).toEqual(SAMPLE_CANDIDATES);
  expect(root.querySelector('.scan-panel')).toBeNull();
});

test('scan preview refuses where there is no lidar', async () => {
  const s = createStore({ ...initialState(), terrainStatus: 'no-coverage' as const });
  const root = document.createElement('div');
  const seen: string[] = [];
  window.addEventListener('klidar:toast', e => seen.push(String((e as CustomEvent).detail)));
  await runScanPreview(root, s, { stepMs: 500 });
  expect(seen).toContain('No lidar here to scan');
  expect(s.get().candidates).toEqual([]);
});
