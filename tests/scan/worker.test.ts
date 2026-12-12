// The scan worker's message handler, run in the test page with its network and pipeline stubbed.
import type { WorkerIn, WorkerOut } from '../../src/scan/client';

const reads: { resolve(): void; reject(e: unknown): void }[] = [];
const grid = () => ({ w: 4, h: 4, cell: 1, x0: 0, y0: 4, zone: 15, data: new Float32Array(16).fill(100) });

vi.mock('../../src/elevation/tiles', () => ({ findTiles: vi.fn(async () => [{ url: 'https://x/a.tif', project: 'P', published: '2020' }]) }));
vi.mock('../../src/elevation/read', async (orig) => ({
  ...(await orig<typeof import('../../src/elevation/read')>()),
  readWindow: vi.fn(() => new Promise((resolve, reject) => reads.push({ resolve: () => resolve(grid()), reject }))),
}));
vi.mock('../../src/scan/nhd', () => ({ fetchFlowlines: async () => [], NHD_TIMEOUT_MS: 1 }));
vi.mock('../../src/scan/wells', () => ({ fetchWells: async () => [] }));
vi.mock('../../src/scan/ponds', () => ({ fetchWaterbodies: async () => [] }));
const ran = vi.fn();
vi.mock('../../src/scan/pipeline', () => ({ runPipeline: (...a: unknown[]) => { ran(...a); return []; } }));

const out: WorkerOut[] = [];
const send = (m: WorkerIn) => (self as unknown as { onmessage(e: { data: WorkerIn }): Promise<void> }).onmessage({ data: m });
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const scan = (scanId: number, lng: number): WorkerIn => ({ type: 'scan', scanId, bounds: [lng, 36, lng + 0.01, 36.01], known: [] });

beforeAll(async () => {
  (self as unknown as { postMessage: unknown }).postMessage = (m: WorkerOut) => { out.push(m); };
  await import('../../src/scan/worker');
});
beforeEach(() => { out.length = 0; reads.length = 0; ran.mockClear(); });

test('a scan answers with its own id', async () => {
  const p = send(scan(7, -95));
  await tick();
  reads[0].resolve();
  await p;
  expect(out.filter((m) => m.type === 'step' || m.type === 'done').every((m) => (m as { scanId: number }).scanId === 7)).toBe(true);
  expect(out.at(-1)).toMatchObject({ type: 'done', scanId: 7 });
});

test('a scan that was replaced while it downloaded stops without answering or scanning', async () => {
  const first = send(scan(8, -96));
  await tick();
  const second = send(scan(9, -97));
  await tick();
  expect(reads).toHaveLength(2);
  reads[0].resolve();
  await first;
  expect(ran).not.toHaveBeenCalled();
  expect(out.some((m) => m.type === 'done')).toBe(false);
  reads[1].resolve();
  await second;
  expect(ran).toHaveBeenCalledTimes(1);
  expect(out.filter((m) => m.type === 'done')).toEqual([expect.objectContaining({ scanId: 9 })]);
});

test('a replaced scan that fails does not report the failure', async () => {
  const first = send(scan(10, -98));
  await tick();
  const second = send(scan(11, -99));
  await tick();
  reads[0].reject(Object.assign(new Error('gone'), { code: 'read-failed' }));
  await first;
  expect(out.some((m) => m.type === 'error')).toBe(false);
  reads[1].resolve();
  await second;
  expect(out.at(-1)).toMatchObject({ type: 'done', scanId: 11 });
});
