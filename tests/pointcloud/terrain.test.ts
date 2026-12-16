import { terrainOf, GROUND_BAND_M } from '../../src/pointcloud/terrain';
import type { PointSet } from '../../src/pointcloud/types';

/** Made-up ground: a 40 m square, one ground point per metre, gently sloping, with optional extras on top. */
function field(opts: { bump?: boolean; trees?: { x: number; y: number; up: number }[]; cls?: number; hole?: boolean } = {}): PointSet {
  const xs: number[] = [], ys: number[] = [], zs: number[] = [], cs: number[] = [];
  for (let y = -20; y < 20; y++) for (let x = -20; x < 20; x++) {
    if (opts.hole && Math.abs(x) < 4 && Math.abs(y) < 4) continue;
    const g = 100 + x * 0.05 + (opts.bump ? Math.max(0, 1.2 - Math.hypot(x, y) / 4) : 0);
    xs.push(x + 0.5); ys.push(y + 0.5); zs.push(g); cs.push(opts.cls ?? 2);
  }
  for (const t of opts.trees ?? []) { xs.push(t.x); ys.push(t.y); zs.push(100 + t.x * 0.05 + t.up); cs.push(1); }
  const z = Float32Array.from(zs);
  return {
    n: z.length, x: Float32Array.from(xs), y: Float32Array.from(ys), z, intensity: new Uint16Array(z.length), cls: Uint8Array.from(cs),
    zMin: Math.min(...zs), zMax: Math.max(...zs), iMax: 1, dataset: 'X', year: 2019, boxM: 40,
  };
}

test('height above ground is near zero on the ground and the stand-up height on a tree point', () => {
  const p = field({ trees: [{ x: 3.2, y: -5.7, up: 12 }, { x: -8.1, y: 9.4, up: 1.1 }] });
  const t = terrainOf(p);
  for (let i = 0; i < p.n - 2; i++) expect(Math.abs(t.hag[i])).toBeLessThan(0.05);
  expect(t.hag[p.n - 2]).toBeCloseTo(12, 1);
  expect(t.hag[p.n - 1]).toBeCloseTo(1.1, 1);
});

test('ground is class 2, plus unclassified points within the ground band; trees and noise are not ground', () => {
  const p = field({ trees: [{ x: 1.3, y: 1.3, up: GROUND_BAND_M / 2 }, { x: 2.3, y: 2.3, up: 6 }] });
  const noise = p.n; // add a noise point on the ground
  const grow = (a: Float32Array | Uint8Array | Uint16Array, v: number) => { const b = new (a.constructor as Float32ArrayConstructor)(a.length + 1); b.set(a as Float32Array); b[a.length] = v; return b; };
  const q: PointSet = { ...p, n: p.n + 1, x: grow(p.x, 5.5) as Float32Array, y: grow(p.y, 5.5) as Float32Array, z: grow(p.z, 100.3) as Float32Array, intensity: grow(p.intensity, 0) as unknown as Uint16Array, cls: grow(p.cls, 7) as unknown as Uint8Array };
  const t = terrainOf(q);
  expect(t.ground[0]).toBe(1);
  expect(t.ground[noise - 2]).toBe(1);
  expect(t.ground[noise - 1]).toBe(0);
  expect(t.ground[noise]).toBe(0);
});

test('relief is high on a mound and near zero on plain sloping ground, the slope taken off', () => {
  const p = field({ bump: true });
  const t = terrainOf(p, { radiusM: 15 });
  const at = (x: number, y: number) => { let best = 0, d = Infinity; for (let i = 0; i < p.n; i++) { const e = Math.hypot(p.x[i] - x, p.y[i] - y); if (e < d) { d = e; best = i; } } return t.relief[best]; };
  expect(at(0.5, 0.5)).toBeGreaterThan(0.8);
  expect(Math.abs(at(-17.5, -17.5))).toBeLessThan(0.25);
  expect(Math.abs(at(17.5, 17.5))).toBeLessThan(0.25);
});

test('a hole with no ground returns is filled from around it and counted against ground seen', () => {
  const p = field({ hole: true, trees: [{ x: 0.5, y: 0.5, up: 9 }] });
  const t = terrainOf(p);
  expect(t.hag[p.n - 1]).toBeCloseTo(9, 0);
  expect(t.groundSeen).toBeLessThan(1);
  expect(t.groundSeen).toBeGreaterThan(0.9);
  expect(terrainOf(field()).groundSeen).toBe(1);
});

test('with no ground class at all, the lowest point in each cell stands in for the ground', () => {
  const p = field({ cls: 1, trees: [{ x: 4.5, y: 4.5, up: 10 }] });
  const t = terrainOf(p);
  expect(t.hag[p.n - 1]).toBeCloseTo(10, 0);
  expect(t.ground[0]).toBe(1);
  expect(t.ground[p.n - 1]).toBe(0);
});

test('the ground height range leaves the tree tops out', () => {
  const p = field({ trees: [{ x: 3.5, y: 3.5, up: 25 }] });
  const t = terrainOf(p);
  expect(t.gMax).toBeLessThan(102);
  expect(t.gMin).toBeGreaterThanOrEqual(98.9);
});

test('an empty set gives empty fields', () => {
  const p = field(); const e: PointSet = { ...p, n: 0, x: new Float32Array(0), y: new Float32Array(0), z: new Float32Array(0), intensity: new Uint16Array(0), cls: new Uint8Array(0) };
  const t = terrainOf(e);
  expect(t.hag.length).toBe(0);
  expect(t.groundSeen).toBe(0);
});
