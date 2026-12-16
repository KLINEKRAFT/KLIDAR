import { dropOverlaps, dropAcross, runPipeline } from '../../src/scan/pipeline';
import { flat, dome } from './synth';

const rise = (score: number, from: number, to: number) => ({ score, cells: Uint32Array.from({ length: to - from }, (_, k) => from + k) });

test('two footprints sharing more than half of the smaller are one rise: the better score stays', () => {
  const kept = dropOverlaps([rise(80, 0, 100), rise(70, 40, 120)]);
  expect(kept.map((k) => k.score)).toEqual([80]);
});

test('on a tie the larger footprint stays', () => {
  const kept = dropOverlaps([rise(75, 0, 60), rise(75, 10, 110)]);
  expect(kept.map((k) => k.cells.length)).toEqual([100]);
});

test('footprints sharing half or less are both kept', () => {
  expect(dropOverlaps([rise(80, 0, 100), rise(70, 50, 150)]).length).toBe(2);
});

test('two touching domes are both listed', () => {
  const g = dome(dome(flat(300, 300), 130, 150, 12, 1.2), 155, 150, 12, 1.1);
  const near = (x: number) => runPipeline(g).filter((c) => Math.hypot(c.x - x, c.y - 150) < 8);
  expect(near(130).length).toBe(1);
  expect(near(155).length).toBe(1);
});

test('mounds standing on a large rise stay listed beside it', () => {
  const g = flat(400, 400);
  dome(g, 200, 200, 45, 5); dome(g, 185, 200, 8, 1); dome(g, 220, 205, 8, 1);
  const c = runPipeline(g, { maxCandidates: 100 });
  expect(c.some((k) => /Large rise/.test(k.alt))).toBe(true);
});

test('no rise is listed twice on a slope (both traces find it)', () => {
  const g = flat(400, 400);
  for (let r = 0; r < 400; r++) for (let c = 0; c < 400; c++) g.data[r * 400 + c] -= r * 0.03;
  dome(g, 200, 200, 15, 1.2);
  const c = runPipeline(g, { minScore: 0 });
  expect(c.filter((k) => Math.hypot(k.x - 200, k.y - 200) < 15).length).toBe(1);
});

test('across the small and large lists, one rise at two similar sizes is listed once', () => {
  const small = [rise(72, 0, 900)], big = [rise(65, 0, 1400)];
  const [s, b] = dropAcross(small, big);
  expect(s.length + b.length).toBe(1);
  expect(s[0].score).toBe(72);
});

test('a small rise inside a much larger one is a rise of its own', () => {
  const small = [rise(80, 0, 100)], big = [rise(60, 0, 2000)];
  const [s, b] = dropAcross(small, big);
  expect([s.length, b.length]).toEqual([1, 1]);
});
