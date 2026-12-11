import { getTileBBox } from '@mapbox/whoots-js';
import { tileBBox, tilesIn, planZooms, tileUrl, MAX_TILES } from '../../src/offline/tiles';

test('tileBBox matches the string MapLibre puts in {bbox-epsg-3857}, so cached tiles are found', () => {
  expect(tileBBox(0, 0, 1)).toBe('-20037508.342789244,0,0,20037508.342789244');
  for (const [x, y, z] of [[0, 0, 0], [3708, 6491, 14], [14834, 25966, 16], [118672, 207730, 19]]) expect(tileBBox(x, y, z)).toBe(getTileBBox(x, y, z));
  expect(tileUrl('https://h/x?bbox={bbox-epsg-3857}&f=image', 1, 0, 1)).toBe('https://h/x?bbox=0,0,20037508.342789244,20037508.342789244&f=image');
});

test('tilesIn lists the tiles covering a box at one zoom', () => {
  // A box inside one z14 tile.
  expect(tilesIn([-95.99, 36.15, -95.989, 36.151], 14)).toHaveLength(1);
  const t = tilesIn([-96, 36, -95.9, 36.1], 14);
  const xs = new Set(t.map((p) => p.x)), ys = new Set(t.map((p) => p.y));
  expect(t.length).toBe(xs.size * ys.size);
  expect(xs.size).toBeGreaterThan(3);
});

test('planZooms goes as deep as it can, up to zoom 17, without passing the tile cap', () => {
  const small = planZooms([-96, 36.14, -95.99, 36.15], 14);
  expect(small.zMax).toBe(17);
  expect(small.zMin).toBe(12);
  expect(small.count).toBeLessThanOrEqual(MAX_TILES);
  const big = planZooms([-96.3, 36, -95.7, 36.4], 10);
  expect(big.zMax).toBeLessThan(17);
  expect(big.count).toBeLessThanOrEqual(MAX_TILES);
  expect(big.count).toBeGreaterThan(0);
  expect(planZooms([-100, 30, -90, 40], 14).count).toBe(0);
});
