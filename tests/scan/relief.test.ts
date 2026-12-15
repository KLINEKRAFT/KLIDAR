import { localRelief, riseHeight, meanFilter, Heap, FloodHeap } from '../../src/scan/relief';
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

test('FloodHeap pops Float32 priorities in the same order of value as Heap', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const vals = Float32Array.from({ length: 5000 }, () => Math.round(rnd() * 400) / 4 - 50);
  const a = new Heap(16), b = new FloodHeap(vals.length);
  vals.forEach((x, i) => { a.push(x, i); b.push(x, i); });
  const pa: number[] = [], pb: number[] = [];
  while (a.size) { a.pop(); pa.push(a.top); }
  while (b.size) { b.pop(); pb.push(b.top); }
  expect(pb).toEqual(pa);
});

test('riseHeight with FloodHeap matches the Heap flood on uneven ground', () => {
  const g = flat(150, 120);
  let seed = 3;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < g.data.length; i++) g.data[i] += Math.sin(i / 37) + 0.3 * rnd();
  dome(g, 50, 60, 12, 1.5); dome(g, 100, 40, 8, 0.7);
  // The 0.10.1 flood, on the Float64 heap.
  const { w, h, data } = g, n = w * h;
  const filled = new Float32Array(n), done = new Uint8Array(n), heap = new Heap(n);
  const seedCell = (i: number) => { if (!done[i]) { done[i] = 1; filled[i] = -data[i]; heap.push(filled[i], i); } };
  for (let x = 0; x < w; x++) { seedCell(x); seedCell((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seedCell(y * w); seedCell(y * w + w - 1); }
  while (heap.size) {
    const i = heap.pop(), lvl = heap.top, y = (i / w) | 0, x = i - y * w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if ((!dx && !dy) || yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
      const j = yy * w + xx;
      if (done[j]) continue;
      done[j] = 1; filled[j] = Math.max(-data[j], lvl); heap.push(filled[j], j);
    }
  }
  const want = filled.map((f, i) => f + data[i]);
  expect(Array.from(riseHeight(g))).toEqual(Array.from(want));
});
