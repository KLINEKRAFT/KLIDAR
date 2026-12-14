import { candidateDetail, crossSection, hillshade, principalAxes, SUN_TILES } from '../../src/scan/detail';
import { flat, dome, ridge } from './synth';

describe('hillshade', () => {
  it('lights the slope facing the sun and shades the far side', () => {
    const g = dome(flat(80, 80), 40, 40, 15, 3);
    const nw = hillshade(g, { col: 40, row: 40 }, 30, 315);
    const size = 60;
    expect(nw.length).toBe(size * size);
    const px = (c: number, r: number) => nw[r * size + c];
    // North-west flank (up and left of the centre) is brighter than the south-east flank.
    expect(px(30 - 8, 30 - 8)).toBeGreaterThan(px(30 + 8, 30 + 8) + 40);
    // Flat ground away from the dome is mid-grey and identical everywhere.
    expect(px(1, 1)).toBe(px(58, 1));
  });
  it('exaggeration steepens the contrast', () => {
    const g = dome(flat(80, 80), 40, 40, 15, 1);
    const a = hillshade(g, { col: 40, row: 40 }, 30, 315, 1);
    const b = hillshade(g, { col: 40, row: 40 }, 30, 315, 4);
    const i = (30 - 8) * 60 + (30 - 8);
    expect(b[i]).toBeGreaterThan(a[i]);
  });
  it('four tiles, one per quarter: NW, NE, SE, SW', () => {
    expect(SUN_TILES.map((t) => t.label)).toEqual(['NW', 'NE', 'SE', 'SW']);
    expect(SUN_TILES.map((t) => t.azimuth)).toEqual([315, 45, 135, 225]);
  });
});

describe('principalAxes', () => {
  it('finds the long axis of an east-west ellipse', () => {
    const pts: [number, number][] = [];
    for (let a = 0; a < 360; a += 10) pts.push([20 * Math.cos((a * Math.PI) / 180), 6 * Math.sin((a * Math.PI) / 180)]);
    const ax = principalAxes(pts, [0, 0]);
    expect(Math.abs(Math.cos(ax.angle))).toBeCloseTo(1, 2);
    expect(ax.longM).toBeCloseTo(40, 0);
    expect(ax.shortM).toBeCloseTo(12, 0);
  });
  it('a round outline reports equal axes', () => {
    const pts: [number, number][] = [];
    for (let a = 0; a < 360; a += 10) pts.push([10 * Math.cos((a * Math.PI) / 180), 10 * Math.sin((a * Math.PI) / 180)]);
    const ax = principalAxes(pts, [0, 0]);
    expect(ax.longM / ax.shortM).toBeCloseTo(1, 1);
  });
});

describe('crossSection', () => {
  it('samples the dome profile through its centre, peak in the middle', () => {
    const g = dome(flat(80, 80), 40, 40, 15, 3);
    const p = crossSection(g, [40, 80 - 40], 0, 25);
    expect(p.d[0]).toBe(-25);
    expect(p.d.at(-1)).toBe(25);
    const mid = p.z[Math.floor(p.z.length / 2)];
    expect(mid).toBeCloseTo(103, 0);
    expect(p.z[0]).toBeCloseTo(100, 1);
  });
  it('along a ridge the profile stays high; across it, it peaks', () => {
    const g = ridge(flat(100, 100), 50, 50, 80, 8, 2);
    const along = crossSection(g, [50, 50], 0, 20);
    const across = crossSection(g, [50, 50], Math.PI / 2, 20);
    expect(Math.min(...along.z)).toBeGreaterThan(101.5);
    expect(Math.min(...across.z)).toBeCloseTo(100, 1);
  });
});

describe('candidateDetail', () => {
  it('returns four tiles, a long and short section and the axis lengths', () => {
    const g = dome(flat(120, 120), 60, 60, 12, 2);
    const outline: [number, number][] = [];
    for (let a = 0; a < 360; a += 15) outline.push([60 + 10 * Math.cos((a * Math.PI) / 180), 60 + 10 * Math.sin((a * Math.PI) / 180)]);
    const d = candidateDetail(g, { x: 60, y: 60, outline, diameterM: 20 })!;
    expect(d.tiles).toHaveLength(4);
    expect(d.tiles[0].pixels.length).toBe(d.tiles[0].size * d.tiles[0].size);
    expect(d.size).toBeGreaterThanOrEqual(60);
    expect(d.long.z.length).toBeGreaterThan(10);
    expect(d.short.z.length).toBeGreaterThan(10);
    expect(d.longM).toBeGreaterThan(15);
  });
  it('returns null for a spot outside the grid', () => {
    expect(candidateDetail(flat(50, 50), { x: 5000, y: 5000, outline: [], diameterM: 20 })).toBeNull();
  });
});

describe('score components and the worker detail request', () => {
  it('scoreBlob reports each component and the penalties it applied', async () => {
    const { scoreBlob } = await import('../../src/scan/score');
    const b = { heightM: 1.5, diameterM: 20, circularity: 0.9, ditch: 0, ditchRing: 0 } as never;
    const r = scoreBlob(b, 2, 0.7, [{ kind: 'tree-throw', weight: 0.1 } as never]);
    expect(r.components).toEqual({ persistence: 2 / 3, match: 0.7, roundness: 0.9, height: 1, ditch: 0, penalties: [{ label: 'Tree throw', weight: 0.1 }] });
  });

  it('the client keeps the worker after a scan and asks it for one candidate detail', async () => {
    const { startScan, requestDetail } = await import('../../src/scan/client');
    const sent: unknown[] = [];
    let terminated = 0;
    const w = { postMessage: (m: unknown) => sent.push(m), terminate: () => { terminated++; }, onmessage: null as null | ((e: { data: unknown }) => void), onerror: null };
    const job = startScan({ bounds: [0, 0, 1, 1] }, [], () => w as never);
    w.onmessage!({ data: { type: 'done', scanId: (sent.at(-1) as { scanId: number }).scanId, candidates: [], zone: 15 } });
    await job.done;
    expect(terminated).toBe(0);
    const p = requestDetail({ id: 'C-01', lat: 35, lng: -95, outline: [], diameterM: 20 } as never);
    const req = sent.at(-1) as { type: string; reqId: number };
    expect(req).toMatchObject({ type: 'detail', lat: 35, lng: -95, diameterM: 20 });
    w.onmessage!({ data: { type: 'detail', reqId: req.reqId, detail: { size: 2 } } });
    expect(await p).toEqual({ size: 2 });
    // A new scan runs in the same worker, so the lidar it already read is not downloaded again.
    const create = vi.fn(() => w as never);
    const again = startScan({ bounds: [0, 0, 1, 1] }, [], create);
    expect(create).not.toHaveBeenCalled();
    expect(terminated).toBe(0);
    expect(sent.at(-1)).toMatchObject({ type: 'scan' });
    // Cancelling stops that worker.
    again.cancel();
    await expect(again.done).rejects.toMatchObject({ code: 'aborted' });
    expect(terminated).toBe(1);
  });

  it('with no scan worker, the detail request answers null', async () => {
    vi.resetModules();
    const { requestDetail } = await import('../../src/scan/client');
    expect(await requestDetail({ lat: 1, lng: 1, outline: [], diameterM: 1 } as never)).toBeNull();
  });
});
