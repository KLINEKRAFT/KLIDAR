import { domeMatch, flowAccumulation, penalties, scoreBlob, heightFit } from '../../src/scan/score';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { flat, tilted, dome, pad, ridge, bumpField, pitMound, damAcrossValley } from './synth';
import type { Grid } from '../../src/scan/grid';

function judge(g: Grid) {
  const blobs = findBlobs(g, riseHeight(g));
  const flow = flowAccumulation(g);
  return blobs.map((b) => {
    const pens = penalties(g, b, blobs, flow);
    return { b, pens, kinds: pens.map((p) => p.kind), ...scoreBlob(b, 3, domeMatch(g, b), pens) };
  });
}

test('an isolated dome on a slope scores well with no penalties', () => {
  const [r] = judge(dome(tilted(), 150, 150, 15, 1.5));
  expect(r.kinds).toEqual([]);
  expect(r.score).toBeGreaterThanOrEqual(70);
  expect(r.alt).toBe('Unknown');
  expect(r.evidence.length).toBeGreaterThan(0);
});

test('domeMatch is high for a dome and lower for a pad', () => {
  const d = dome(flat(200, 200), 100, 100, 15, 1.5);
  const p = pad(flat(200, 200), 100, 100, 30, 30, 1);
  const md = domeMatch(d, findBlobs(d, riseHeight(d))[0]);
  const mp = domeMatch(p, findBlobs(p, riseHeight(p))[0]);
  expect(md).toBeGreaterThan(0.85);
  expect(mp).toBeLessThan(md);
});

test('a dam across a valley is flagged as drainage and scores low', () => {
  const rs = judge(damAcrossValley(flat(300, 300), 150, 80));
  expect(rs.length).toBeGreaterThan(0);
  const r = rs.sort((a, b) => b.b.areaM2 - a.b.areaM2)[0];
  expect(r.kinds).toContain('drainage');
  expect(r.score).toBeLessThan(40);
  expect(r.alt).toBe('Pond dam');
});

test('an evenly spaced field of small bumps is flagged', () => {
  const rs = judge(bumpField(flat(200, 200), 60, 60, 3, 25, 6, 0.6));
  expect(rs.length).toBe(9);
  expect(rs.every((r) => r.kinds.includes('mima-field'))).toBe(true);
  expect(rs[4].alt).toBe('Pimple mound field');
});

test('a flat rectangular pad is flagged', () => {
  const [r] = judge(pad(flat(200, 200), 100, 100, 40, 30, 1));
  expect(r.kinds).toContain('flat-pad');
  expect(r.alt).toBe('House or well pad');
});

test('a long ridge is flagged', () => {
  const [r] = judge(ridge(flat(200, 200), 100, 100, 50, 8, 1));
  expect(r.kinds).toContain('linear-ridge');
  expect(r.alt).toBe('Terrace or berm');
});

test('a small mound beside a pit is flagged as a tree throw', () => {
  const [r] = judge(pitMound(flat(200, 200), 100, 100));
  expect(r.kinds).toContain('tree-throw');
  expect(r.alt).toBe('Tree throw');
});

test('a plain dome on flat ground is not a tree throw', () => {
  const [r] = judge(dome(flat(200, 200), 100, 100, 5, 0.7));
  expect(r.kinds).not.toContain('tree-throw');
});

test('height earns full marks from 1 m: a 0.5 m dome scores about 10 points under a 1 m one', () => {
  const [low] = judge(dome(flat(200, 200), 100, 100, 10, 0.5));
  const [full] = judge(dome(flat(200, 200), 100, 100, 10, 1));
  const [tall] = judge(dome(flat(200, 200), 100, 100, 10, 2));
  expect(low.components.height).toBeCloseTo(0.5, 1);
  expect(full.components.height).toBeCloseTo(1, 1);
  expect(tall.components.height).toBe(1);
  expect(full.score - low.score).toBeGreaterThanOrEqual(8);
  expect(full.score - low.score).toBeLessThanOrEqual(12);
});

test('height earns full marks from 1 to 8 m, half at 10 m and none from 12 m', () => {
  for (const h of [1, 2, 4, 6, 8]) expect(heightFit(h)).toBe(1);
  expect(heightFit(10)).toBeCloseTo(0.5, 6);
  for (const h of [12, 15, 30]) expect(heightFit(h)).toBe(0);
  // Below 1 m the ramp is unchanged.
  expect(heightFit(0.5)).toBeCloseTo(0.5, 6);
  expect(heightFit(0.8)).toBeCloseTo(0.8, 6);
});
