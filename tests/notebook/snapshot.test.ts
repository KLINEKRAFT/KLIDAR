import { stampLines, composeSnapshot, captureFind, viewLabel } from '../../src/notebook/snapshot';
import { createStore, initialState } from '../../src/state/store';
import { mountToast } from '../../src/ui/toast';
import { fakeFinds, mkFind } from './fakeFinds';

const toasts = () => { const seen: string[] = []; window.addEventListener('klidar:toast', (e) => seen.push(String((e as CustomEvent).detail))); return seen; };

test('stamp lines name the find, place, view and date', () => {
  const f = mkFind({ seq: 7, score: 82, lat: 35.31402, lng: -94.5646 });
  expect(stampLines(f, 'RELIEF 15 M', new Date('2026-12-11T16:00:00Z'))).toEqual(['N-07 · 82', '35.31402 N  94.56460 W', 'RELIEF 15 M · 2026-12-11']);
  expect(viewLabel({ view: 'relief', reliefScale: 36 })).toBe('RELIEF 36 M');
  expect(viewLabel({ view: 'slope', reliefScale: 15 })).toBe('SLOPE');
  expect(viewLabel({ view: 'open', reliefScale: 15 })).toBe('OPENNESS');
  expect(viewLabel({ view: 'contours', reliefScale: 15 })).toBe('CONTOURS 0.25 M');
});

function fakeCanvas() {
  const ops: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, k: string) => (k in _t ? _t[k] : (...a: unknown[]) => { ops.push(`${k}${k === 'fillText' ? ':' + String(a[0]) : ''}`); return { width: 40 }; }),
    set: (t, k: string, v) => { t[k] = v; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (cb: (b: Blob) => void, type: string, q: number) => { ops.push(`toBlob:${type}:${q}`); cb(new Blob(['jpg'], { type })); } };
  return { canvas: canvas as unknown as HTMLCanvasElement, ops };
}

test('composeSnapshot draws terrain, outline, reticle, scale bar and stamp, then encodes JPEG', async () => {
  const { canvas, ops } = fakeCanvas();
  const blob = await composeSnapshot({} as CanvasImageSource, { w: 780, h: 1688 },
    { outline: [[10, 10], [50, 10], [50, 50]], reticle: [30, 30], scaleBar: { px: 120, label: '50 m' } },
    ['N-07 · 82', '35.31402 N  94.56460 W', 'SLOPE · 2026-12-11'], () => canvas);
  expect(blob.type).toBe('image/jpeg');
  expect(ops[0]).toBe('drawImage');
  expect(ops).toContain('fillText:N-07 · 82');
  expect(ops).toContain('fillText:50 m');
  expect(ops.filter((o) => o === 'stroke').length).toBeGreaterThanOrEqual(2);
  expect(ops.at(-1)).toBe('toBlob:image/jpeg:0.85');
});

function fakeMap(idle = true) {
  const handlers: Record<string, () => void> = {};
  return {
    loaded: () => idle,
    areTilesLoaded: () => idle,
    once: (ev: string, cb: () => void) => { handlers[ev] = cb; },
    fire: (ev: string) => handlers[ev]?.(),
    getCanvas: () => ({ width: 780, height: 1688 }),
    project: ([lng, lat]: [number, number]) => ({ x: (lng + 95) * 1000, y: (36 - lat) * 1000 }),
    getContainer: () => ({ clientWidth: 390, clientHeight: 844 }),
    unproject: () => ({ lng: -94.5, lat: 35.3, distanceTo: () => 100 }),
    getCenter: () => ({ lat: 35.3 }),
    getZoom: () => 16,
    triggerRepaint: () => {},
  };
}

test('captureFind waits for the map to settle, then uploads one snapshot', async () => {
  vi.useFakeTimers();
  const seen = toasts();
  const svc = fakeFinds();
  const store = createStore({ ...initialState(), account: { email: 'c@x' } });
  const map = fakeMap(false);
  const compose = vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' }));
  const p = captureFind(map as never, mkFind(), store, svc, compose);
  await vi.advanceTimersByTimeAsync(100);
  expect(svc.addSnapshot).not.toHaveBeenCalled();
  map.fire('idle');
  await vi.advanceTimersByTimeAsync(100);
  await p;
  expect(svc.addSnapshot).toHaveBeenCalledTimes(1);
  expect(seen).toContain('Snapshot saved');
  vi.useRealTimers();
});

test('captureFind gives up waiting after 5 seconds and still captures', async () => {
  vi.useFakeTimers();
  const svc = fakeFinds();
  const store = createStore({ ...initialState(), account: { email: 'c@x' } });
  const p = captureFind(fakeMap(false) as never, mkFind(), store, svc, vi.fn(async () => new Blob(['x'])));
  await vi.advanceTimersByTimeAsync(5100);
  await p;
  expect(svc.addSnapshot).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

test('an upload failure says so without throwing', async () => {
  const seen = toasts();
  const svc = fakeFinds({ addSnapshot: vi.fn(async () => ({ error: 'boom' })) });
  const store = createStore({ ...initialState(), account: { email: 'c@x' } });
  await expect(captureFind(fakeMap(true) as never, mkFind(), store, svc, vi.fn(async () => new Blob(['x'])))).resolves.toBe(false);
  expect(seen).toContain('Snapshot not saved. Try again.');
});

void mountToast;
