import { skyView, renderGray, needsWindow } from '../../src/scan/terrainViews';
import { createRenderer } from '../../src/scan/renderer';
import { flat, dome } from './synth';
import type { Grid } from '../../src/scan/grid';

const P = { view: 'hillshade' as const, reliefScale: 15 as const, sunAzimuth: 315, exaggeration: 3 };

function pit(g: Grid, cx: number, cy: number, r: number, depth: number): Grid {
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const d = Math.hypot(x - cx, y - cy) / r; if (d < 1) g.data[y * g.w + x] -= depth * (1 - d * d); }
  return g;
}

describe('skyView', () => {
  it('open flat ground sees the whole sky', () => {
    const s = skyView(flat(40, 40), 10, 8);
    expect(s[20 * 40 + 20]).toBeCloseTo(1, 5);
  });
  it('the bottom of a pit sees less sky than its rim', () => {
    const g = pit(flat(60, 60), 30, 30, 8, 3);
    const s = skyView(g, 10, 16);
    expect(s[30 * 60 + 30]).toBeLessThan(0.9);
    expect(s[30 * 60 + 30]).toBeLessThan(s[30 * 60 + 45]);
  });
  it('keeps the direction count between 8 and 16', () => {
    const g = pit(flat(40, 40), 20, 20, 6, 2);
    expect(skyView(g, 10, 4)).toEqual(skyView(g, 10, 8));
    expect(skyView(g, 10, 40)).toEqual(skyView(g, 10, 16));
  });
});

describe('renderGray', () => {
  const g = dome(flat(80, 80), 40, 40, 12, 2);
  it('hillshade follows the sun slider', () => {
    const nw = renderGray(g, P), se = renderGray(g, { ...P, sunAzimuth: 135 });
    const i = 34 * 80 + 34; // north-west flank
    expect(nw[i]).toBeGreaterThan(se[i]);
  });
  it('relief is mid-grey on flat ground and bright on a rise', () => {
    const r = renderGray(g, { ...P, view: 'relief' });
    expect(r[2 * 80 + 2]).toBe(128);
    expect(r[40 * 80 + 40]).toBeGreaterThan(200);
  });
  it('sky view is white on open ground', () => {
    const r = renderGray(flat(30, 30), { ...P, view: 'sky' });
    expect(r[15 * 30 + 15]).toBe(255);
  });
  it('exaggeration steepens hillshade contrast', () => {
    const lo = renderGray(g, { ...P, exaggeration: 1 }), hi = renderGray(g, { ...P, exaggeration: 6 });
    const i = 34 * 80 + 34;
    expect(hi[i]).toBeGreaterThan(lo[i]);
  });
});

it('relief and sky view always need the 1 m window; hillshade only once the sun or exaggeration moves', () => {
  expect(needsWindow({ ...P, view: 'relief' })).toBe(true);
  expect(needsWindow({ ...P, view: 'sky' })).toBe(true);
  expect(needsWindow({ ...P, view: 'slope' })).toBe(false);
  expect(needsWindow(P)).toBe(false);
  expect(needsWindow({ ...P, sunAzimuth: 90 })).toBe(true);
  expect(needsWindow({ ...P, exaggeration: 5 })).toBe(true);
});

describe('renderer cache', () => {
  const grid = (): Grid => ({ ...dome(flat(50, 50), 25, 25, 8, 1), x0: 1000, y0: 2000 });
  it('loads the window once and reuses computed rasters when views switch back', async () => {
    const load = vi.fn(async () => grid());
    let computes = 0;
    const r = createRenderer({ load, compute: (g, p) => { computes++; return renderGray(g, p); } });
    const b: [number, number, number, number] = [-95, 36, -94.99, 36.01];
    const a1 = await r.render(b, { ...P, view: 'sky' });
    await r.render(b, { ...P, view: 'relief' });
    const a2 = await r.render(b, { ...P, view: 'sky' });
    expect(load).toHaveBeenCalledTimes(1);
    expect(computes).toBe(2);
    expect(a2.gray).toBe(a1.gray);
    expect(a1.w).toBe(50);
  });
  it('uses the last scan grid when it covers the view, without loading', async () => {
    const load = vi.fn(async () => grid());
    const r = createRenderer({ load, inView: () => true });
    r.setScanGrid(grid());
    await r.render([-95, 36, -94.99, 36.01], { ...P, view: 'relief' });
    expect(load).not.toHaveBeenCalled();
  });
  it('keeps the cache within its byte budget', async () => {
    const r = createRenderer({ load: async () => grid(), maxBytes: 50 * 50 * 2 });
    const b: [number, number, number, number] = [-95, 36, -94.99, 36.01];
    for (const az of [0, 90, 180, 270]) await r.render(b, { ...P, sunAzimuth: az });
    expect(r.cachedBytes()).toBeLessThanOrEqual(50 * 50 * 2);
  });
});

describe('stale renders', () => {
  const grid = (): Grid => ({ ...flat(50, 50), x0: 1000, y0: 2000 });
  it('a render that has been superseded skips the compute and says so', async () => {
    let computes = 0;
    const r = createRenderer({ load: async () => grid(), compute: (g, p) => { computes++; return renderGray(g, p); } });
    await expect(r.render([-95, 36, -94.99, 36.01], { ...P, view: 'sky' }, { stale: () => true })).rejects.toMatchObject({ code: 'superseded' });
    expect(computes).toBe(0);
  });
  it('a slow load for an old view does not replace the newer window', async () => {
    let release: (g: Grid) => void = () => {};
    const slow = new Promise<Grid>((res) => { release = res; });
    const fresh = grid();
    const load = vi.fn().mockReturnValueOnce(slow).mockResolvedValueOnce(fresh);
    const r = createRenderer({ load, inView: (g) => g === fresh });
    const old = r.render([-96, 36, -95.99, 36.01], { ...P, view: 'sky' });
    const now = await r.render([-95, 36, -94.99, 36.01], { ...P, view: 'sky' });
    release(grid());
    await old;
    await r.render([-95, 36, -94.99, 36.01], { ...P, view: 'relief' });
    expect(load).toHaveBeenCalledTimes(2);
    expect(now.w).toBe(50);
  });
});
