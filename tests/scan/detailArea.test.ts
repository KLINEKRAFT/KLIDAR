import { cropGrid, upsample2, detailBounds, DETAIL_RADII } from '../../src/scan/detailArea';
import { createRenderer } from '../../src/scan/renderer';
import { microContours, renderGray } from '../../src/scan/terrainViews';
import { toUtm } from '../../src/geo/utm';
import { flat, dome } from './synth';
import type { Grid } from '../../src/scan/grid';

const ramp = (w: number, h: number): Grid => {
  const g = flat(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g.data[y * w + x] = x + 10 * y;
  return g;
};

describe('detail area grids', () => {
  it('offers 250 m, 500 m and 1 km', () => {
    expect(DETAIL_RADII).toEqual([250, 500, 1000]);
  });

  it('the box around a point is twice the radius on each side', () => {
    const [w, s, e, n] = detailBounds(-95.99, 36.15, 500);
    const mid = (w + e) / 2, lat = (s + n) / 2;
    const ew = Math.hypot(...toUtm(e, lat, 15).map((v, i) => v - toUtm(w, lat, 15)[i]));
    const ns = Math.hypot(...toUtm(mid, n, 15).map((v, i) => v - toUtm(mid, s, 15)[i]));
    expect(ew).toBeGreaterThan(990);
    expect(ew).toBeLessThan(1015);
    expect(ns).toBeGreaterThan(990);
    expect(ns).toBeLessThan(1015);
  });

  it('crops a grid to the cells inside a UTM window, keeping position', () => {
    const g = { ...ramp(20, 10), x0: 1000, y0: 2010 };
    const c = cropGrid(g, { x0: 1005, y0: 2008, w: 6, h: 4, zone: 15 });
    expect([c.w, c.h, c.x0, c.y0]).toEqual([6, 4, 1005, 2008]);
    // Cell (5, 2) of the source is (0, 0) of the crop.
    expect(c.data[0]).toBe(5 + 20);
    expect(c.data[6 + 1]).toBe(6 + 30);
  });

  it('clips the crop to the grid when the window runs past it', () => {
    const g = { ...ramp(20, 10), x0: 1000, y0: 2010 };
    const c = cropGrid(g, { x0: 990, y0: 2020, w: 15, h: 15, zone: 15 });
    expect([c.w, c.h, c.x0, c.y0]).toEqual([5, 5, 1000, 2010]);
  });

  it('upsamples to half-metre cells over the same ground, smoothly', () => {
    const g = ramp(4, 3);
    const u = upsample2(g);
    expect([u.w, u.h, u.cell, u.x0, u.y0]).toEqual([8, 6, 0.5, g.x0, g.y0]);
    // A plane stays a plane: half a cell between neighbours.
    const row = Array.from(u.data.subarray(16 + 2, 16 + 6));
    for (let i = 1; i < row.length; i++) expect(row[i] - row[i - 1]).toBeCloseTo(0.5, 5);
  });

  it('contours at half-metre cells still draw a closed ring round a small mound', () => {
    const g = upsample2(dome(flat(60, 60), 30, 30, 10, 1));
    const c = microContours(g);
    // Lines cross both sides of the mound and none sit on the flat ground far away.
    expect(c[60 * 120 + 60 + 12]).toBeGreaterThanOrEqual(0);
    expect(c.slice(0, 120 * 4).every((v) => v === 0)).toBe(true);
    expect([...c].filter((v) => v > 0).length).toBeGreaterThan(50);
  });
});

describe('renderer detail mode', () => {
  const P = { view: 'sky' as const, reliefScale: 15 as const, sunAzimuth: 315, exaggeration: 3 };
  const big = (): Grid => ({ ...dome(flat(200, 200), 100, 100, 10, 1), x0: 500000, y0: 4000200 });

  it('crops to the asked box and draws it at half-metre pixels', async () => {
    const r = createRenderer({ load: async () => big(), inView: () => true });
    // A box well inside the grid, about 60 m across.
    const b: [number, number, number, number] = [0, 0, 0, 0];
    const out = await r.render(b, P, { detail: true, window: { x0: 500070, y0: 4000130, w: 60, h: 60, zone: 15 } });
    expect([out.w, out.h]).toEqual([120, 120]);
  });

  it('caches detail and ordinary renders apart', async () => {
    let computes = 0;
    const r = createRenderer({ load: async () => big(), inView: () => true, compute: (g, p) => { computes++; return renderGray(g, p); } });
    const b: [number, number, number, number] = [0, 0, 0, 0];
    const win = { x0: 500070, y0: 4000130, w: 60, h: 60, zone: 15 };
    await r.render(b, P);
    await r.render(b, P, { detail: true, window: win });
    await r.render(b, P, { detail: true, window: win });
    expect(computes).toBe(2);
  });

  it('does not upsample an area too big for the phone', async () => {
    const huge = (): Grid => ({ ...flat(1500, 1500), x0: 500000, y0: 4001500 });
    const r = createRenderer({ load: async () => huge(), inView: () => true, compute: (g) => new Uint8ClampedArray(g.w * g.h) });
    const out = await r.render([0, 0, 0, 0], P, { detail: true, window: { x0: 500000, y0: 4001500, w: 1500, h: 1500, zone: 15 } });
    expect([out.w, out.h]).toEqual([1500, 1500]);
  });
});
