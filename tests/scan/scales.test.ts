import { integralImage, boxMean, coreCells, scalesSeen, scaleRadii } from '../../src/scan/scales';
import { meanFilter, riseHeight } from '../../src/scan/relief';
import { findBlobs } from '../../src/scan/blobs';
import { flat, dome, tilted } from './synth';
import type { Grid } from '../../src/scan/grid';

const rolling = (w: number, h: number): Grid => {
  const g = flat(w, h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    g.data[r * w + c] = 200 + 3 * Math.sin(c / 310) + 2 * Math.cos(r / 270) + 0.8 * Math.sin((c + r) / 95) + 0.3 * Math.sin((c - 2 * r) / 41);
  }
  return g;
};

/** A disc of cells of the given radius around the centre of the grid. */
const disc = (g: Grid, radius: number) => {
  const out: number[] = [];
  const cx = g.w / 2, cy = g.h / 2;
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) if (Math.hypot(c - cx, r - cy) <= radius) out.push(r * g.w + c);
  return out;
};

test('boxMean matches meanFilter at any cell and radius', () => {
  const g = rolling(120, 90);
  dome(g, 40, 50, 12, 1.5);
  const I = integralImage(g);
  for (const radius of [1, 5, 17, 60]) {
    const m = meanFilter(g, radius);
    for (const [x, y] of [[0, 0], [119, 89], [40, 50], [3, 70], [100, 2]]) {
      expect(boxMean(I, x, y, radius)).toBeCloseTo(m[y * g.w + x], 4);
    }
  }
});

test('scales are R, 2R and 4R, with R half the width and never under 5 m', () => {
  expect(scaleRadii(30)).toEqual([15, 30, 60]);
  expect(scaleRadii(6)).toEqual([5, 6, 12]);
  expect(scaleRadii(60)).toEqual([30, 60, 120]);
});

test('1 m domes 6 to 60 m across are seen at 3 of 3 scales', () => {
  for (const across of [6, 10, 20, 30, 45, 60]) {
    const g = flat(400, 400);
    dome(g, 200, 200, across / 2, 1);
    const rise = riseHeight(g);
    const [b] = findBlobs(g, rise, 0.3, 1, 200);
    const core = coreCells(rise, b.cells, b.baseM, b.heightM);
    expect(scalesSeen(g, integralImage(g), core, b.diameterM), `${across} m`).toBe(3);
  }
});

test('a plane and gently rolling ground are seen at 0 of 3 scales', () => {
  for (const g of [tilted(400, 400), rolling(400, 400)]) {
    const I = integralImage(g);
    for (const radius of [3, 10, 15, 30]) expect(scalesSeen(g, I, disc(g, radius), 2 * radius)).toBe(0);
  }
});

test('the core is the part of a rise at half its height or more', () => {
  const rise = Float32Array.from([0, 0.2, 0.5, 1, 0.49, 0.8]);
  expect(coreCells(rise, Uint32Array.from([1, 2, 3, 4, 5]), 0, 1)).toEqual([2, 3, 5]);
  // A part split from a joined rise is measured from its saddle.
  expect(coreCells(rise, Uint32Array.from([2, 3, 4, 5]), 0.4, 0.6)).toEqual([3, 5]);
});
