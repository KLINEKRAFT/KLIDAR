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
