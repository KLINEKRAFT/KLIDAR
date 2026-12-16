import { tileLngLatBounds, createPendingTiles, outlineAlpha } from '../../src/map/loadingGrid';

test('tile bounds: z0 covers the web mercator world', () => {
  const b = tileLngLatBounds({ z: 0, x: 0, y: 0 });
  expect(b.west).toBeCloseTo(-180);
  expect(b.east).toBeCloseTo(180);
  expect(b.north).toBeCloseTo(85.0511, 3);
  expect(b.south).toBeCloseTo(-85.0511, 3);
});

test('tile bounds: z1 x1 y0 is the north-east quarter', () => {
  const b = tileLngLatBounds({ z: 1, x: 1, y: 0 });
  expect(b.west).toBeCloseTo(0);
  expect(b.east).toBeCloseTo(180);
  expect(b.south).toBeCloseTo(0);
});

test('a tile shows only after it has waited past the delay', () => {
  const p = createPendingTiles({ delayMs: 500 });
  p.start({ z: 14, x: 1, y: 2 }, 1000);
  expect(p.visible(1400)).toEqual([]);
  expect(p.visible(1600).map((t) => t.key)).toEqual(['14/1/2']);
});

test('a loaded, failed or aborted tile leaves the grid', () => {
  const p = createPendingTiles({ delayMs: 0 });
  p.start({ z: 14, x: 1, y: 2 }, 0);
  p.start({ z: 14, x: 1, y: 3 }, 0);
  p.done({ z: 14, x: 1, y: 2 });
  expect(p.visible(10).map((t) => t.key)).toEqual(['14/1/3']);
  p.done({ z: 14, x: 1, y: 3 });
  expect(p.size()).toBe(0);
});

test('a second start keeps the first wait time', () => {
  const p = createPendingTiles({ delayMs: 500 });
  p.start({ z: 3, x: 1, y: 1 }, 0);
  p.start({ z: 3, x: 1, y: 1 }, 400);
  expect(p.visible(600)).toHaveLength(1);
});

test('tiles stuck far longer than any request are dropped', () => {
  const p = createPendingTiles({ delayMs: 0, maxAgeMs: 30000 });
  p.start({ z: 5, x: 0, y: 0 }, 0);
  expect(p.visible(29000)).toHaveLength(1);
  expect(p.visible(31000)).toHaveLength(0);
  expect(p.size()).toBe(0);
});

test('outline breathes between 10% and 20% over 2 s; reduced motion holds it at 15%', () => {
  const vals = Array.from({ length: 40 }, (_, i) => outlineAlpha(i * 50, false));
  expect(Math.min(...vals)).toBeGreaterThanOrEqual(0.1 - 1e-9);
  expect(Math.max(...vals)).toBeLessThanOrEqual(0.2 + 1e-9);
  expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0.09);
  expect(outlineAlpha(0, false)).toBeCloseTo(outlineAlpha(2000, false));
  expect(outlineAlpha(700, true)).toBe(0.15);
});
