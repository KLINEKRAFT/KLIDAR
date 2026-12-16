import { runPipeline } from '../../src/scan/pipeline';
import { planeHeight, detrended } from '../../src/scan/slope';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { smooth3, type Grid } from '../../src/scan/grid';
import { flat, dome } from './synth';

/** Fixed made-up noise, 3 cm either way. */
const noise = (g: Grid, a = 0.03) => { let s = 7; for (let i = 0; i < g.data.length; i++) { s = (s * 16807) % 2147483647; g.data[i] += (s / 2147483647 - 0.5) * 2 * a; } return g; };
/** Ground falling to the south at p (rise over run). */
const sloped = (g: Grid, p: number) => { for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) g.data[r * g.w + c] -= r * p; return g; };
const at = <T extends { x: number; y: number }>(c: T[], x: number, y: number): T[] => c.filter((k) => Math.hypot(k.x - x, k.y - y) < 15);

test('height above the plane matches the traced height on level ground', () => {
  const g = smooth3(dome(flat(300, 300), 150, 150, 15, 1));
  const rise = riseHeight(g);
  const [b] = findBlobs(g, rise, 0.4, 8, 60, true);
  expect(planeHeight(g, b, rise)!.heightM).toBeCloseTo(b.heightM, 1);
});

test('a 1 m dome 30 m across on 8% ground is listed at 0.8 m or more', () => {
  const g = noise(dome(sloped(flat(400, 400), 0.08), 200, 200, 15, 1));
  const c = at(runPipeline(g), 200, 200);
  expect(c.length).toBeGreaterThan(0);
  expect(c[0].heightM).toBeGreaterThanOrEqual(0.8);
  expect(c[0].score).toBeGreaterThanOrEqual(70);
});

test('a 1 m dome 20 m across on 5% ground reads its full height', () => {
  const g = noise(dome(sloped(flat(400, 400), 0.05), 200, 200, 10, 1));
  const [c] = at(runPipeline(g), 200, 200);
  expect(c.heightM).toBeGreaterThanOrEqual(0.8);
});

test('the same dome on level ground keeps its height and score', () => {
  const g = noise(dome(flat(400, 400), 200, 200, 15, 1));
  const [c] = at(runPipeline(g), 200, 200);
  expect(c.heightM).toBeGreaterThan(0.95);
  expect(c.score).toBeGreaterThanOrEqual(94); // 96 on engine 0.10.3 with the fix-2 scales
});

test('bare sloping ground lists nothing', () => {
  for (const p of [0.02, 0.08, 0.15]) expect(runPipeline(noise(sloped(flat(400, 400), p)))).toEqual([]);
});

test('a convex shoulder over level ground gives nothing at 70 or more', () => {
  // Level upland to the north, a slope that steepens to 8% over 40 m, then a long fall.
  const g = flat(400, 400);
  for (let r = 0; r < 400; r++) {
    const t = Math.max(0, r - 150);
    const z = t < 40 ? -0.08 * t * t / 80 : -0.08 * 20 - 0.08 * (t - 40);
    for (let c = 0; c < 400; c++) g.data[r * 400 + c] += z;
  }
  expect(runPipeline(noise(g)).filter((k) => k.score >= 70)).toEqual([]);
});

test('detrended ground is level over a steady slope, away from the edge', () => {
  const { ground } = detrended(sloped(flat(300, 300), 0.08));
  expect(Math.abs(ground.data[150 * 300 + 150])).toBeLessThan(0.01);
});

test('beside a bank the plane is not trusted, so a low rise is not read as tall', () => {
  // A 0.6 m rise on level ground with a 3 m drop just past one side: the ring is partly on the low
  // ground, a plane through it reads the rise at about 1.6 m, and the traced height must stand.
  const g = flat(400, 400);
  for (let r = 0; r < 400; r++) for (let c = 211; c < 400; c++) g.data[r * 400 + c] -= Math.min(3, c - 211);
  dome(g, 200, 200, 10, 0.6);
  const s = smooth3(g), rise = riseHeight(s);
  const [b] = findBlobs(s, rise, 0.4, 8, 60, true).filter((k) => Math.hypot(k.cx - 200, k.cy - 200) < 10);
  expect(planeHeight(s, b, rise)!.heightM).toBeGreaterThan(1.2);
  expect(planeHeight(s, b, rise)!.ringRmsM).toBeGreaterThan(0.1);
  const [c] = at(runPipeline(g, { minScore: 0 }), 200, 200);
  expect(c.heightM).toBeLessThan(0.7);
});
