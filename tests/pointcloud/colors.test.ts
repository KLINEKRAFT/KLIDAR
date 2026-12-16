import { colorize, classGroup, DEFAULT_PALETTE, hexToRgb } from '../../src/pointcloud/colors';
import type { PointSet } from '../../src/pointcloud/types';

const set = (): PointSet => ({
  n: 3, x: new Float32Array(3), y: new Float32Array(3), z: new Float32Array([10, 15, 20]),
  intensity: new Uint16Array([0, 50, 100]), cls: new Uint8Array([2, 5, 6]),
  zMin: 10, zMax: 20, iMax: 100, dataset: 'X', year: 2019, boxM: 150,
});

test('hexToRgb reads #rrggbb into 0..1', () => {
  expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
});

test('classGroup sorts LAS classes into ground, vegetation, buildings, water and other', () => {
  expect([2, 3, 4, 5, 6, 9, 1, 7, 18].map(classGroup)).toEqual(['ground', 'vegetation', 'vegetation', 'vegetation', 'buildings', 'water', 'other', 'noise', 'noise']);
});

test('height colours ramp from low to high', () => {
  const c = colorize(set(), 'height', { ...DEFAULT_PALETTE, low: '#000000', high: '#ffffff' });
  expect([...c.slice(0, 3)]).toEqual([0, 0, 0]);
  expect(c[3]).toBeCloseTo(0.5);
  expect([...c.slice(6, 9)]).toEqual([1, 1, 1]);
});

test('class colours come from the palette and intensity uses the same ramp', () => {
  const p = { ...DEFAULT_PALETTE, ground: '#ff0000', vegetation: '#00ff00', buildings: '#0000ff', low: '#000000', high: '#ffffff' };
  const c = colorize(set(), 'class', p);
  expect([...c]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const i = colorize(set(), 'intensity', p);
  expect(i[3]).toBeCloseTo(0.5);
});

import { terrainOf } from '../../src/pointcloud/terrain';
import { RELIEF_FULL_M, RISE_HEX, SINK_HEX } from '../../src/pointcloud/colors';

/** Flat ground at 100 m (class 2) with a 1 m rise in one corner cell and a 15 m tree. */
function withTerrain(): PointSet {
  const xs: number[] = [], ys: number[] = [], zs: number[] = [], cs: number[] = [];
  for (let y = -10; y < 10; y++) for (let x = -10; x < 10; x++) { xs.push(x + 0.5); ys.push(y + 0.5); zs.push(x === 0 && y === 0 ? 101 : 100); cs.push(2); }
  xs.push(5.5); ys.push(5.5); zs.push(115); cs.push(1);
  const z = Float32Array.from(zs);
  const p: PointSet = { n: z.length, x: Float32Array.from(xs), y: Float32Array.from(ys), z, intensity: new Uint16Array(z.length), cls: Uint8Array.from(cs), zMin: 100, zMax: 115, iMax: 1, dataset: 'X', year: 2019, boxM: 20 };
  p.terrain = terrainOf(p, { radiusM: 5 });
  return p;
}
const rgbAt = (c: Float32Array, i: number) => [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]];

test('with terrain, the height ramp runs over the ground only, so a tree does not flatten it', () => {
  const p = withTerrain();
  const c = colorize(p, 'height', { ...DEFAULT_PALETTE, low: '#000000', high: '#ffffff' });
  const rise = 10 * 20 + 10;
  expect(c[rise * 3]).toBeGreaterThan(0.9);
  expect(rgbAt(c, p.n - 1)).toEqual([1, 1, 1]);
});

test('relief colours raised ground orange, level ground grey-blue, and non-ground by the vegetation colour', () => {
  const p = withTerrain();
  const c = colorize(p, 'relief', DEFAULT_PALETTE);
  const rise = 10 * 20 + 10;
  expect(p.terrain!.relief[rise]).toBeGreaterThan(RELIEF_FULL_M);
  hexToRgb(RISE_HEX).forEach((v, k) => expect(rgbAt(c, rise)[k]).toBeCloseTo(v, 5));
  hexToRgb(DEFAULT_PALETTE.vegetation).forEach((v, k) => expect(rgbAt(c, p.n - 1)[k]).toBeCloseTo(v, 5));
  expect(SINK_HEX).toBe('#4A90D9');
});

test('above ground colours ground by the ground colour and a tree in a vegetation green', () => {
  const p = withTerrain();
  const c = colorize(p, 'above', { ...DEFAULT_PALETTE, ground: '#ff0000' });
  expect(rgbAt(c, 0)).toEqual([1, 0, 0]);
  const [r, g, b] = rgbAt(c, p.n - 1);
  expect(g).toBeGreaterThan(r);
  expect(g).toBeGreaterThan(b);
});

test('without terrain, relief and above ground fall back to height and class', () => {
  const p = set();
  expect([...colorize(p, 'relief', DEFAULT_PALETTE)]).toEqual([...colorize(p, 'height', DEFAULT_PALETTE)]);
  expect([...colorize(p, 'above', DEFAULT_PALETTE)]).toEqual([...colorize(p, 'class', DEFAULT_PALETTE)]);
});
