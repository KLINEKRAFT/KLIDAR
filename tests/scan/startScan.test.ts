import { releaseScanGrid, startScan, type WorkerIn } from '../../src/scan/client';

function fakeWorker() {
  const w = {
    onmessage: null as null | ((e: { data: unknown }) => void),
    onerror: null as null | (() => void),
    terminate: vi.fn(),
    sent: [] as WorkerIn[],
    postMessage(m: WorkerIn) { w.sent.push(m); },
    say(data: unknown) { w.onmessage?.({ data }); },
  };
  return w;
}
const VIEW = { bounds: [-95, 36, -94.99, 36.01] as [number, number, number, number] };
const scanIds = (w: ReturnType<typeof fakeWorker>) => w.sent.filter((m) => m.type === 'scan').map((m) => (m as { scanId: number }).scanId);

afterEach(() => releaseScanGrid());

test('every scan is sent with its own id', () => {
  const w = fakeWorker();
  const create = () => w as unknown as Worker;
  const a = startScan(VIEW, [], create); a.done.catch(() => {});
  const b = startScan(VIEW, [], create); b.done.catch(() => {});
  const [first, second] = scanIds(w);
  expect(first).toBeGreaterThan(0);
  expect(second).not.toBe(first);
});

test('a second scan ends the first, and the first scan\'s late answer does not reach the second', async () => {
  const w = fakeWorker();
  const create = vi.fn(() => w as unknown as Worker);
  const a = startScan(VIEW, [], create);
  const b = startScan(VIEW, [], create);
  expect(create).toHaveBeenCalledTimes(1);
  await expect(a.done).rejects.toMatchObject({ name: 'AbortError' });
  expect(w.terminate).not.toHaveBeenCalled();

  const [first, second] = scanIds(w);
  let settled = false;
  void b.done.then(() => { settled = true; }, () => { settled = true; });
  w.say({ type: 'done', scanId: first, candidates: [], zone: 15 });
  w.say({ type: 'error', scanId: first, code: 'read-failed', message: 'old' });
  await Promise.resolve(); await Promise.resolve();
  expect(settled).toBe(false);

  w.say({ type: 'done', scanId: second, candidates: [], zone: 15, sources: ['OK_Survey'] });
  await expect(b.done).resolves.toEqual([]);
  expect(b.sources?.()).toEqual(['OK_Survey']);
});

test('progress from an earlier scan is not shown on the current one', () => {
  const w = fakeWorker();
  const create = () => w as unknown as Worker;
  const a = startScan(VIEW, [], create); a.done.catch(() => {});
  const b = startScan(VIEW, [], create); b.done.catch(() => {});
  const steps: number[] = [];
  b.onStep((_s, pct) => steps.push(pct));
  const [first, second] = scanIds(w);
  w.say({ type: 'step', scanId: first, step: 'fetch', pct: 0.9 });
  w.say({ type: 'step', scanId: second, step: 'fetch', pct: 0.1 });
  expect(steps).toEqual([0.1]);
});

test('cancelling a scan that was already replaced leaves the newer scan running', async () => {
  const w = fakeWorker();
  const create = () => w as unknown as Worker;
  const a = startScan(VIEW, [], create); a.done.catch(() => {});
  const b = startScan(VIEW, [], create);
  a.cancel();
  expect(w.terminate).not.toHaveBeenCalled();
  w.say({ type: 'done', scanId: scanIds(w)[1], candidates: [], zone: 15 });
  await expect(b.done).resolves.toEqual([]);
});
