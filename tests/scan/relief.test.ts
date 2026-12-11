import { localRelief, riseHeight, meanFilter } from '../../src/scan/relief';
import { flat, dome } from './synth';
import type { Grid } from '../../src/scan/grid';

const idx = (g: Grid, c: number, r: number) => r * g.w + c;

test('meanFilter of a constant grid is that constant', () => {
  const g = flat(30, 30, 4);
  expect(Array.from(meanFilter(g, 5)).every((v) => Math.abs(v - 4) < 1e-4)).toBe(true);
});

test('15 m relief peaks on a 1.5 m dome and is quiet on flat ground', () => {
  const g = dome(flat(200, 200), 100, 100, 15, 1.5);
  const lr = localRelief(g, 15);
  expect(lr[idx(g, 100, 100)]).toBeGreaterThan(0.8);
  expect(lr[idx(g, 100, 100)]).toBeLessThan(1.6);
  expect(Math.abs(lr[idx(g, 100, 160)])).toBeLessThan(0.05);
});

test('riseHeight measures the dome above its spill level', () => {
  const g = dome(flat(200, 200), 100, 100, 15, 1.5);
  const rh = riseHeight(g);
  expect(rh[idx(g, 100, 100)]).toBeGreaterThan(1.4);
  expect(rh[idx(g, 100, 100)]).toBeLessThan(1.6);
  expect(rh[idx(g, 10, 10)]).toBe(0);
});

test('a tilted plane has no rises', () => {
  const g = flat(120, 120);
  for (let r = 0; r < 120; r++) for (let c = 0; c < 120; c++) g.data[r * 120 + c] = 100 + c * 0.05 + r * 0.02;
  expect(Math.max(...riseHeight(g))).toBeLessThan(1e-4);
});

test('2048 x 2048 local relief runs under 1.5 s', () => {
  const g = flat(2048, 2048);
  const t = performance.now();
  localRelief(g, 36);
  expect(performance.now() - t).toBeLessThan(1500);
});
