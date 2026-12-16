import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { platformSlope, platformMatch, PLATFORM_MIN_SLOPE } from '../../src/scan/platform';
import { domeMatch } from '../../src/scan/template';
import { runPipeline } from '../../src/scan/pipeline';
import { flat, dome, pad, tilted } from './synth';
import type { Grid } from '../../src/scan/grid';

/** The rise nearest a grid cell (column, row), with the rise heights it was found on. */
function riseAt(g: Grid, col: number, row: number) {
  const rise = riseHeight(g);
  const x = g.x0 + (col + 0.5) * g.cell, y = g.y0 - (row + 0.5) * g.cell;
  const b = findBlobs(g, rise).reduce((a, c) => (Math.hypot(c.cx - x, c.cy - y) < Math.hypot(a.cx - x, a.cy - y) ? c : a));
  return { rise, b };
}

function candidateAt(g: Grid, col: number, row: number) {
  const x = g.x0 + (col + 0.5) * g.cell, y = g.y0 - (row + 0.5) * g.cell;
  const c = runPipeline(g, { minScore: 0, maxCandidates: 100 });
  return c.filter((k) => Math.hypot(k.x - x, k.y - y) < 10).sort((a, b) => b.score - a.score)[0];
}

const oblong = (g = flat(300, 300)) => pad(g, 150, 150, 69, 27, 1.8);

test('an oblong flat-topped rise is a platform with steep sides', () => {
  const g = oblong();
  const { rise, b } = riseAt(g, 150, 150);
  expect(platformSlope(g, rise, b)).toBeGreaterThanOrEqual(PLATFORM_MIN_SLOPE);
});

test('a dome, a low pad and a pad against a bank are not platforms', () => {
  const d = dome(flat(), 100, 100, 15, 1.5);
  const r1 = riseAt(d, 100, 100);
  expect(platformSlope(d, r1.rise, r1.b)).toBeNull();
  const low = pad(flat(200, 200), 100, 100, 30, 30, 0.8);
  const r2 = riseAt(low, 100, 100);
  expect(platformSlope(low, r2.rise, r2.b)).toBeNull();
  const bank = pad(flat(200, 200), 100, 100, 30, 30, 1.5);
  for (let r = 0; r <= 81; r++) for (let c = 0; c < 200; c++) bank.data[r * 200 + c] += 2;
  const r3 = riseAt(bank, 100, 100);
  expect(platformSlope(bank, r3.rise, r3.b)).toBeNull();
});

test('the flat-top template fits a platform better than the dome template', () => {
  const g = oblong();
  const { b } = riseAt(g, 150, 150);
  const m = platformMatch(g, b);
  expect(m).toBeGreaterThanOrEqual(0.85);
  expect(m).toBeGreaterThan(domeMatch(g, b));
});

test('a scan lists the oblong platform as a platform with its own evidence', () => {
  const c = candidateAt(oblong(), 150, 150);
  expect(c.kind).toBe('platform');
  expect(c.score).toBeGreaterThanOrEqual(70);
  expect(c.alt).toBe('Unknown');
  expect(c.evidence.some((e) => e.startsWith('Flat top about'))).toBe(true);
  expect(c.evidence.some((e) => /Dome match|Roundness/.test(e))).toBe(false);
});

test('a large square platform is a platform, not a house pad', () => {
  const c = candidateAt(pad(flat(400, 400), 200, 200, 61, 61, 5), 200, 200);
  expect(c.kind).toBe('platform');
  expect(c.score).toBeGreaterThanOrEqual(65);
  expect(c.alt).not.toBe('House or well pad');
});

test('the oblong platform on tilted ground is still a platform', () => {
  expect(candidateAt(oblong(tilted(300, 300)), 150, 150).kind).toBe('platform');
});

test('a round dome stays a mound with its dome match', () => {
  const c = candidateAt(dome(flat(), 100, 100, 15, 1.5), 100, 100);
  expect(c.kind).toBe('mound');
  expect(c.evidence.some((e) => e.startsWith('Dome match'))).toBe(true);
});
