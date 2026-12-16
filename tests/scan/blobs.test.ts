import { findBlobs, splitBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { flat, dome, pad, ridge, ditch } from './synth';
import type { Grid } from '../../src/scan/grid';

const blobsOf = (g: Grid) => findBlobs(g, riseHeight(g));

test('one dome gives one round blob of about the right size', () => {
  const b = blobsOf(dome(flat(200, 200), 100, 100, 15, 1.5));
  expect(b).toHaveLength(1);
  expect(b[0].diameterM).toBeGreaterThan(30 * 0.85);
  expect(b[0].diameterM).toBeLessThan(30 * 1.15);
  expect(b[0].circularity).toBeGreaterThan(0.8);
  expect(b[0].heightM).toBeCloseTo(1.5, 1);
  expect(b[0].outline.length).toBeGreaterThan(4);
  expect(b[0].outline.length).toBeLessThanOrEqual(48);
});

test('blob centre is in UTM metres', () => {
  const g = dome(flat(200, 200), 100, 100, 15, 1.5);
  g.x0 = 500000; g.y0 = 4000000;
  const [b] = blobsOf(g);
  expect(b.cx).toBeCloseTo(500100, 0);
  expect(b.cy).toBeCloseTo(3999900, 0);
});

test('a pad is rectangular with a flat top', () => {
  const [b] = blobsOf(pad(flat(200, 200), 100, 100, 40, 30, 1));
  expect(b.rectangularity).toBeGreaterThan(0.85);
  expect(b.flatTop).toBeGreaterThan(0.7);
});

test('a dome has no flat top', () => {
  const [b] = blobsOf(dome(flat(200, 200), 100, 100, 15, 1.5));
  expect(b.flatTop).toBeLessThan(0.3);
});

test('a ridge is elongated', () => {
  const [b] = blobsOf(ridge(flat(200, 200), 100, 100, 50, 8, 1));
  expect(b.elongation).toBeGreaterThan(4);
});

test('a ring ditch is measured', () => {
  const g = ditch(dome(flat(200, 200), 100, 100, 15, 1.5), 100, 100, 15, 19, 0.4);
  const [b] = blobsOf(g);
  expect(b.ditch).toBeGreaterThan(0.3);
  // The dip is there in every direction.
  expect(b.ditchRing).toBeGreaterThanOrEqual(0.9);
  const [plain] = blobsOf(dome(flat(200, 200), 100, 100, 15, 1.5));
  expect(plain.ditch).toBeLessThan(0.05);
});

test('rises smaller than 8 m or larger than 60 m across are dropped', () => {
  expect(blobsOf(dome(flat(200, 200), 100, 100, 3, 1))).toHaveLength(0);
  expect(blobsOf(dome(flat(300, 300), 150, 150, 70, 2))).toHaveLength(0);
});

test('rises under the minimum height are ignored', () => {
  expect(blobsOf(dome(flat(200, 200), 100, 100, 15, 0.2))).toHaveLength(0);
});

describe('splitBlobs', () => {
  const twoOnASwell = () => dome(dome(pad(flat(240, 240), 120, 120, 110, 70, 0.6), 100, 120, 10, 1.2), 140, 120, 10, 1.2);

  test('two mounds on one swell share a footprint but come apart at the saddle', () => {
    const g = twoOnASwell();
    const rise = riseHeight(g);
    expect(findBlobs(g, rise, 0.4, 8, 500)).toHaveLength(1);
    const parts = splitBlobs(g, rise, 0.4).sort((a, b) => a.cx - b.cx);
    expect(parts).toHaveLength(2);
    expect(parts[0].cx).toBeGreaterThan(95); expect(parts[0].cx).toBeLessThan(105);
    expect(parts[1].cx).toBeGreaterThan(135); expect(parts[1].cx).toBeLessThan(145);
    for (const p of parts) {
      expect(p.diameterM).toBeGreaterThan(12);
      expect(p.diameterM).toBeLessThan(45);
      // Height is measured from the saddle, not from the foot of the swell.
      expect(p.heightM).toBeGreaterThan(0.8);
      expect(p.heightM).toBeLessThan(1.5);
      expect(p.circularity).toBeGreaterThan(0.5);
    }
  });

  test('a lone dome has nothing to split', () => {
    const g = dome(flat(200, 200), 100, 100, 15, 1.5);
    expect(splitBlobs(g, riseHeight(g), 0.4)).toHaveLength(0);
  });

  test('a small bump on a mound does not split it', () => {
    const g = dome(dome(flat(200, 200), 100, 100, 20, 2), 108, 100, 3, 0.15);
    expect(splitBlobs(g, riseHeight(g), 0.4)).toHaveLength(0);
  });
});

describe('core footprint', () => {
  // A mound with a long low tail, like an old wall running off one side.
  const tailed = () => {
    const g = dome(flat(240, 240), 100, 120, 10, 1.2);
    for (let r = 117; r < 123; r++) for (let c = 105; c < 190; c++) g.data[r * g.w + c] = Math.max(g.data[r * g.w + c], 100.1);
    return g;
  };

  test('a low tail is traced with the mound unless the core is asked for', () => {
    const g = tailed();
    const rise = riseHeight(g);
    const [whole] = findBlobs(g, rise, 0.4);
    const [core] = findBlobs(g, rise, 0.4, undefined, undefined, true);
    expect(whole.elongation).toBeGreaterThan(2);
    expect(core.elongation).toBeLessThan(1.3);
    expect(Math.abs(core.cx - 100)).toBeLessThan(2);
    expect(core.heightM).toBeCloseTo(1.2, 1);
  });

  test('a clean dome keeps its whole footprint', () => {
    const g = dome(flat(200, 200), 100, 100, 5, 0.7);
    const rise = riseHeight(g);
    expect(findBlobs(g, rise, 0.4, undefined, undefined, true)[0].diameterM).toBeCloseTo(findBlobs(g, rise, 0.4)[0].diameterM, 5);
  });
});

const nearest = (bs: ReturnType<typeof blobsOf>, x: number, y: number) =>
  bs.reduce((a, b) => (Math.hypot(b.cx - x, b.cy - y) < Math.hypot(a.cx - x, a.cy - y) ? b : a));

test('a flat oblong pad: length, width, level top, solidity, clear sides and axis', () => {
  const b = nearest(blobsOf(pad(flat(200, 200), 100, 100, 69, 27, 1.8)), 100, 100);
  expect(Math.abs(b.lengthM - 69)).toBeLessThanOrEqual(3);
  expect(Math.abs(b.widthM - 27)).toBeLessThanOrEqual(3);
  expect(b.topLengthM).toBeGreaterThan(55);
  expect(b.topWidthM).toBeGreaterThan(18);
  expect(b.solidity).toBeGreaterThan(0.9);
  expect(b.clearSides).toBe(8);
  expect(Math.abs(Math.sin(b.axisRad))).toBeLessThan(0.1);
});

test('a dome stands clear all round and has no wide level top', () => {
  const b = nearest(blobsOf(dome(flat(), 100, 100, 15, 1.5)), 100, 100);
  expect(b.clearSides).toBe(8);
  expect(b.solidity).toBeGreaterThan(0.9);
  expect(b.topLengthM).toBeLessThan(0.6 * b.lengthM);
});

test('a pad set against a bank is not clear on every side', () => {
  const g = pad(flat(200, 200), 100, 100, 30, 30, 1.5);
  for (let r = 0; r <= 81; r++) for (let c = 0; c < 200; c++) g.data[r * 200 + c] += 2;
  const b = nearest(blobsOf(g), 100, 100);
  expect(b.clearSides).toBeLessThanOrEqual(6);
});

test('an L-shaped rise is not solid', () => {
  const g = pad(flat(200, 200), 100, 80, 40, 12, 1.5);
  pad(g, 86, 100, 12, 40, 1.5);
  const b = nearest(blobsOf(g), 95, 110);
  expect(b.solidity).toBeLessThan(0.8);
});
