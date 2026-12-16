import { runPipeline, type ScanCandidate } from '../../src/scan/pipeline';
import { flat, dome, pad } from './synth';
import type { Grid } from '../../src/scan/grid';

// Targets for engine 0.11.0 (docs/superpowers/specs/2026-12-15-score-fixes-0-11-0-design.md).
// Grid cell = 1 m, x0 = 0, y0 = h, so a feature at cell (cx, cy) sits at UTM (cx, h - cy).

const N = 400;

/** 3 cm of repeatable noise, as in the engine review's synthetic table. */
function noisy(g: Grid): Grid {
  let s = 12345;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
  for (let i = 0; i < g.data.length; i++) g.data[i] += rnd() * 0.06;
  return g;
}
/** Add a plane that rises toward the south by `pct` percent. */
function slope(g: Grid, pct: number): Grid {
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) g.data[r * g.w + c] += (r * pct) / 100;
  return g;
}
const at = (list: ScanCandidate[], cx: number, cy: number, within = 14) =>
  list.filter((c) => Math.hypot(c.x - cx, c.y - (N - cy)) <= within).sort((a, b) => b.score - a.score)[0];
const field = () => noisy(flat(N, N));

test('a 20 m dome 1 m high on level ground scores 90 or more', () => {
  const g = dome(field(), 200, 200, 10, 1);
  expect(at(runPipeline(g), 200, 200)?.score ?? 0).toBeGreaterThanOrEqual(90);
});

test('a 20 m dome 1 m high on an 8% slope is listed with a height of 0.8 m or more', () => {
  const g = slope(dome(field(), 200, 200, 10, 1), 8);
  const c = at(runPipeline(g), 200, 200);
  expect(c).toBeDefined();
  expect(c.heightM).toBeGreaterThanOrEqual(0.8);
});

test('tall wide domes keep their score: 40 m across at 6 m and at 8 m high score 85 or more', () => {
  for (const h of [6, 8]) {
    const c = at(runPipeline(dome(field(), 200, 200, 20, h)), 200, 200, 30);
    expect(c?.score ?? 0).toBeGreaterThanOrEqual(85);
  }
});

test('a 70 m wide 6 m high dome is not held at 70', () => {
  // Both passes trace it (small pass 55 m, large pass 70 m); one listing is kept, the better one.
  // The large-rise score parts are checked in pipeline.test.ts on a rise only the large pass finds.
  const near = runPipeline(dome(field(), 200, 200, 35, 6)).filter((k) => Math.hypot(k.x - 200, k.y - (N - 200)) <= 40);
  expect(near).toHaveLength(1);
  expect(near[0].score).toBeGreaterThanOrEqual(75);
  expect(near[0].evidence.join(' ')).not.toMatch(/Score held/);
});

test('a perfectly square 55 m platform is still flagged as a pad, not lifted by its flat top', () => {
  const c = at(runPipeline(pad(field(), 200, 200, 55, 55, 2)), 200, 200, 40);
  expect(c.alt).toBe('House or well pad');
  expect(c.score).toBeLessThanOrEqual(65);
});

test('no rise is listed twice: no two candidates sit closer than half the smaller one', () => {
  const g = dome(dome(field(), 120, 120, 12, 1.2), 280, 280, 20, 3);
  const list = runPipeline(g);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.5 * Math.min(a.diameterM, b.diameterM));
  }
});

test('two 20 m domes 25 m apart are both listed', () => {
  const g = dome(dome(field(), 175, 200, 10, 1.2), 200, 200, 10, 1.2);
  const list = runPipeline(g);
  expect(at(list, 175, 200, 8)).toBeDefined();
  expect(at(list, 200, 200, 8)).toBeDefined();
});

test('a 15% slope with no mound returns no candidates', () => {
  expect(runPipeline(slope(field(), 15))).toEqual([]);
});

test('a flat field returns no candidates', () => {
  expect(runPipeline(field())).toEqual([]);
});
