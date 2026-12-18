import { flowAccumulation, penalties } from '../../src/scan/score';
import { SAME_FROM_M, SAME_TO_M, SAME_MIN } from '../../src/scan/context';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { flat, dome } from './synth';

// One rise on its own grid, judged against a made-up list of neighbouring rises (the scan's field list).
function judged(radiusM: number, heightM: number, field: { cx: number; cy: number; diameterM: number; heightM: number }[]) {
  const g = dome(flat(200, 200), 100, 100, radiusM, heightM);
  const blobs = findBlobs(g, riseHeight(g));
  const b = blobs.reduce((a, c) => (Math.hypot(c.cx - 100, c.cy - 100) < Math.hypot(a.cx - 100, a.cy - 100) ? c : a));
  const pens = penalties(g, b, blobs, flowAccumulation(g), [], {}, [...blobs, ...field]);
  return { b, pens, field: pens.find((p) => p.kind === 'mima-field') };
}

// Rises on a square lattice round the judged rise's centre, kept only between two distances from it.
function lattice(cx: number, cy: number, spacing: number, from: number, to: number, diameterM: number, heightM: number) {
  const out: { cx: number; cy: number; diameterM: number; heightM: number }[] = [];
  for (let x = -to; x <= to; x += spacing) for (let y = -to; y <= to; y += spacing) {
    const d = Math.hypot(x, y);
    if (d >= from && d <= to) out.push({ cx: cx + x, cy: cy + y, diameterM, heightM });
  }
  return out;
}

test('a 36 m, 1 m rise in a wide field of rises like it is marked as a pimple mound field', () => {
  const g = flat(200, 200);
  const cx = g.x0 + 100, cy = g.y0 - 100;
  // Poteau, 2026-12-17: 36 to 46 m rises about 1 m high, 40 to 100 alike 150 to 400 m away.
  const { b, field } = judged(18, 1, lattice(cx, cy, 70, SAME_FROM_M, SAME_TO_M, 34, 0.7));
  expect(b.diameterM).toBeGreaterThan(30);
  expect(field).toBeDefined();
  expect(field!.weight).toBeGreaterThanOrEqual(0.25);
  expect(field!.note).toMatch(/similar rises 150 to 400 m away/);
});

test('a tight mound group with open ground round it is not marked', () => {
  const g = flat(200, 200);
  const cx = g.x0 + 100, cy = g.y0 - 100;
  // Mound City: 10 to 15 alike within 150 m, 25 or fewer further out.
  const near = lattice(cx, cy, 40, 30, 140, 18, 1.4);
  const far = lattice(cx, cy, 160, SAME_FROM_M, SAME_TO_M, 18, 1.2).slice(0, SAME_MIN - 6);
  const { field } = judged(9, 1.4, [...near, ...far]);
  expect(field).toBeUndefined();
});

test('much lower rises further out do not count as alike', () => {
  const g = flat(200, 200);
  const cx = g.x0 + 100, cy = g.y0 - 100;
  const { field } = judged(16, 1.2, lattice(cx, cy, 60, SAME_FROM_M, SAME_TO_M, 30, 0.3));
  expect(field).toBeUndefined();
});

test('a rise taller than a pimple mound is left alone however many lie round it', () => {
  const g = flat(200, 200);
  const cx = g.x0 + 100, cy = g.y0 - 100;
  const { field } = judged(16, 2.2, lattice(cx, cy, 60, SAME_FROM_M, SAME_TO_M, 30, 1.5));
  expect(field).toBeUndefined();
});
