import { findBlobs } from '../../src/scan/blobs';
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
