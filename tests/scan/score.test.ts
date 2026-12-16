import { domeMatch, flowAccumulation, penalties, scoreBlob, heightFit } from '../../src/scan/score';
import { PAD_UNSURE } from '../../src/scan/context';
import { runPipeline } from '../../src/scan/pipeline';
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

const nearestTo = <T extends { b: { cx: number; cy: number } }>(rs: T[], x: number, y: number): T =>
  rs.reduce((a, c) => (Math.hypot(c.b.cx - x, c.b.cy - y) < Math.hypot(a.b.cx - x, a.b.cy - y) ? c : a));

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

test('a low flat rectangular pad is flagged, and says why', () => {
  const [r] = judge(pad(flat(200, 200), 100, 100, 40, 30, 0.8));
  expect(r.kinds).toContain('flat-pad');
  expect(r.alt).toBe('House or well pad');
  expect(r.evidence.join('\n')).toMatch(/under 1 m high/);
});

test('a clean 1.5 m pad with no reason is not called a pad, and says it could be either', () => {
  const [r] = judge(pad(flat(200, 200), 100, 100, 40, 30, 1.5));
  expect(r.kinds).not.toContain('flat-pad');
  expect(r.alt).toBe('Unknown');
  expect(r.evidence).toContain(PAD_UNSURE);
});

test('a pad set against a bank is flagged', () => {
  const g = pad(flat(200, 200), 100, 100, 40, 30, 1.5);
  for (let row = 0; row <= 81; row++) for (let c = 0; c < 200; c++) g.data[row * 200 + c] += 2;
  const r = nearestTo(judge(g), 100, 100);
  expect(r.kinds).toContain('flat-pad');
  expect(r.evidence.join('\n')).toMatch(/against a bank/);
});

test('a pad near a mapped road is flagged and names the road', () => {
  const g = pad(flat(200, 200), 100, 100, 40, 30, 1.5);
  const blobs = findBlobs(g, riseHeight(g));
  const b = blobs.reduce((a, c) => (Math.hypot(c.cx - 100, c.cy - 100) < Math.hypot(a.cx - 100, a.cy - 100) ? c : a));
  const pens = penalties(g, b, blobs, flowAccumulation(g), [], {}, blobs, [{ name: 'Test Rd', line: [[0, 55], [200, 55]] }]);
  expect(pens.map((p) => p.kind)).toContain('flat-pad');
  expect(pens.map((p) => p.note).join('\n')).toMatch(/mapped road \d+ m away \(Test Rd\)/);
});

test('a pad on a state well record is flagged as both', () => {
  const g = pad(flat(200, 200), 100, 100, 40, 30, 1.5);
  const blobs = findBlobs(g, riseHeight(g));
  const b = blobs.reduce((a, c) => (Math.hypot(c.cx - 100, c.cy - 100) < Math.hypot(a.cx - 100, a.cy - 100) ? c : a));
  const pens = penalties(g, b, blobs, flowAccumulation(g), [{ x: 100, y: 100, label: 'Oil well', name: '' }]);
  const kinds = pens.map((p) => p.kind);
  expect(kinds).toContain('mapped-well');
  expect(kinds).toContain('flat-pad');
  expect(pens.map((p) => p.note).join('\n')).toMatch(/beside a state well record/);
});

test('a large tall square pad is not called a house or well pad', () => {
  const c = runPipeline(pad(flat(400, 400), 200, 200, 61, 61, 5), { minScore: 0 });
  const k = c.reduce((a, b) => (Math.hypot(b.x - 200, b.y - 200) < Math.hypot(a.x - 200, a.y - 200) ? b : a));
  expect(k.alt).not.toBe('House or well pad');
  expect(k.evidence).toContain(PAD_UNSURE);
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

test('a complete ring hollow adds RING_POINTS and a flag; a ring with a gap, or deeper than the rise, adds nothing', async () => {
  const { RING_POINTS } = await import('../../src/scan/score');
  const g = dome(flat(), 100, 100, 15, 1.5);
  const [base] = findBlobs(g, riseHeight(g));
  const b = { ...base, heightM: 1, circularity: 0.8 };
  const none = scoreBlob({ ...b, ditch: 0, ditchRing: 0 }, 3, 0.8, []);
  const full = scoreBlob({ ...b, ditch: 0.3, ditchRing: 1 }, 3, 0.8, []);
  const gap = scoreBlob({ ...b, ditch: 0.3, ditchRing: 7 / 8 }, 3, 0.8, []);
  const pit = scoreBlob({ ...b, ditch: 1.4, ditchRing: 1 }, 3, 0.8, []);
  expect(RING_POINTS).toBeGreaterThan(0);
  expect(full.score).toBe(Math.min(100, none.score + RING_POINTS));
  expect(full.components.flags).toEqual(['ring-hollow']);
  expect(full.components.ditch).toBe(1);
  expect(gap.score).toBe(none.score);
  expect(gap.components.flags).toBeUndefined();
  expect(gap.evidence.some((e) => /noted, not scored/.test(e))).toBe(true);
  expect(pit.score).toBe(none.score);
  expect(pit.components.flags).toBeUndefined();
});
