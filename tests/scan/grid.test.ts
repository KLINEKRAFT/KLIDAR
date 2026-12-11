import { fillNoData, smooth3, at } from '../../src/scan/grid';
import { flat, loadSpiro } from './synth';

test('fillNoData fills NaN islands from neighbours and keeps real cells', () => {
  const g = flat(20, 20, 5);
  g.data[5 * 20 + 5] = NaN; g.data[5 * 20 + 6] = NaN; g.data[0] = 7;
  const f = fillNoData(g);
  expect(at(f, 5, 5)).toBeCloseTo(5, 1);
  expect(at(f, 6, 5)).toBeCloseTo(5, 1);
  expect(at(f, 0, 0)).toBe(7);
  expect(Number.isNaN(at(g, 5, 5))).toBe(true); // input untouched
});

test('smooth3 keeps flat flat and lowers a spike', () => {
  const g = flat(10, 10, 3);
  expect(Array.from(smooth3(g).data).every((v) => Math.abs(v - 3) < 1e-6)).toBe(true);
  g.data[55] = 12;
  expect(at(smooth3(g), 5, 5)).toBeLessThan(5);
});

test('loadSpiro gives an 1100 x 800 m clip with real relief', () => {
  const g = fillNoData(loadSpiro());
  expect([g.w, g.h]).toEqual([1100, 800]);
  let lo = Infinity, hi = -Infinity, nan = 0;
  for (const v of g.data) { if (Number.isNaN(v)) nan++; else { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  expect(nan).toBe(0);
  expect(hi - lo).toBeGreaterThan(2);
});

test('fillNoData stays fast when half a big grid is missing', () => {
  const g = flat(1024, 1024, 5);
  for (let r = 0; r < 1024; r++) for (let c = 512; c < 1024; c++) g.data[r * 1024 + c] = NaN;
  const t = performance.now();
  const f = fillNoData(g);
  expect(performance.now() - t).toBeLessThan(1500);
  expect(f.data.some(Number.isNaN)).toBe(false);
});
