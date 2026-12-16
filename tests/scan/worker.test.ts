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
const ROAD = { name: 'Co Rd 18', line: [[-96, 36], [-95.99, 36]] };
vi.mock('../../src/scan/roads', () => ({ fetchRoads: async () => [ROAD], ROADS_TIMEOUT_MS: 1 }));
const MINE = { ring: [[-96, 36], [-95.999, 36], [-95.999, 36.001], [-96, 36]], label: 'Mapped tailings (Picher 1961 map)' };
vi.mock('../../src/scan/mines', () => ({ fetchMines: async () => [MINE], MINES_TIMEOUT_MS: 1 }));
const detailThrows = { on: false };
vi.mock('../../src/scan/detail', async (orig) => {
  const real = await orig<typeof import('../../src/scan/detail')>();
  return { ...real, candidateDetail: (...a: Parameters<typeof real.candidateDetail>) => { if (detailThrows.on) throw new Error('bad grid'); return real.candidateDetail(...a); } };
});
const ran = vi.fn();
vi.mock('../../src/scan/pipeline', () => ({ runPipeline: (...a: unknown[]) => { ran(...a); (a[1] as { onGrid?: (g: unknown) => void }).onGrid?.(a[0]); return []; } }));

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
  // Mapped roads are looked up with the scan and handed to it for the roadside check.
  expect((ran.mock.calls[0][1] as { roads?: unknown }).roads).toEqual([ROAD]);
  // Mapped mine ground goes to the scan too, for the mine waste check.
  expect((ran.mock.calls[0][1] as { mines?: unknown }).mines).toEqual([MINE]);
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

test('a download that never finishes ends the scan with a not-responding error', async () => {
  vi.useFakeTimers();
  try {
    const p = send(scan(12, -100));
    await vi.advanceTimersByTimeAsync(10);
    expect(reads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await p;
    expect(out.at(-1)).toMatchObject({ type: 'error', scanId: 12, code: 'unavailable' });
  } finally { vi.useRealTimers(); }
});

test('the tile lookup is given a fetch of its own, so it can be timed out', async () => {
  const { findTiles } = await import('../../src/elevation/tiles');
  const p = send(scan(13, -101));
  await tick();
  reads[0].resolve();
  await p;
  expect(typeof vi.mocked(findTiles).mock.calls.at(-1)?.[1]).toBe('function');
});

// KL-031
const macrotask = () => new Promise((r) => setTimeout(r, 5));
const view = { view: 'sky', reliefScale: 15, sunAzimuth: 315, sunAltitude: 35, exaggeration: 2 } as never;

test('a render that was replaced before it started is not computed', async () => {
  const b: [number, number, number, number] = [-90, 36, -89.99, 36.01];
  const first = send({ type: 'render', reqId: 1, bounds: b, params: view });
  const second = send({ type: 'render', reqId: 2, bounds: b, params: view });
  await macrotask();
  await tick();
  reads.forEach((r) => r.resolve());
  await Promise.all([first, second]);
  const replies = out.filter((m) => m.type === 'render') as { reqId: number; data?: unknown; error?: string }[];
  expect(replies.find((m) => m.reqId === 1)).toMatchObject({ error: 'superseded' });
  expect(replies.find((m) => m.reqId === 2)?.data).toBeDefined();
});

test('a candidate detail that throws still answers, so the sheet does not wait for ever', async () => {
  const p = send(scan(20, -91));
  await tick();
  reads[0].resolve();
  await p;
  out.length = 0;
  detailThrows.on = true;
  try {
    await send({ type: 'detail', reqId: 5, lat: 36.005, lng: -90.995, outline: [], diameterM: 20 });
  } finally { detailThrows.on = false; }
  expect(out).toEqual([{ type: 'detail', reqId: 5, detail: null }]);
});
