import { crsFromWkt } from '../../src/pointcloud/crs';
import { d25TilesFor, WKT_NORTH, WKT_SOUTH } from '../../src/pointcloud/d25';
import { hasTile } from '../../src/pointcloud/d25Index';

test('Muskogee needs the one block 3 tile that holds it', () => {
  expect(d25TilesFor(35.7484, -95.3694)).toEqual([{ block: 3, x: 2748000, y: 282000 }]);
});

test('a spot on a tile corner needs the neighbours that exist, nearest first, once each', () => {
  const crs = crsFromWkt(WKT_NORTH, [2748000, 282000])!;
  const [lng, lat] = crs.toLngLat(2750000, 284000);
  const tiles = d25TilesFor(lat, lng);
  expect(tiles.length).toBe(4);
  expect(new Set(tiles.map((t) => `${t.block}/${t.x}/${t.y}`)).size).toBe(4);
  expect(tiles.every(hasTile)).toBe(true);
  expect(tiles.map((t) => [t.x, t.y]).sort()).toEqual([[2748000, 282000], [2748000, 284000], [2750000, 282000], [2750000, 284000]]);
});

test('at the edge of the coverage only tiles that exist are asked for', () => {
  // Find a block 3 tile whose eastern neighbour is not published, and stand on the shared edge.
  let edge: { x: number; y: number } | null = null;
  for (let y = 200000; y < 400000 && !edge; y += 2000) {
    for (let x = 2700000; x < 2820000; x += 2000) {
      if (hasTile({ block: 3, x, y }) && !hasTile({ block: 3, x: x + 2000, y }) && !hasTile({ block: 4, x: x + 2000, y })) { edge = { x, y }; break; }
    }
  }
  expect(edge).not.toBeNull();
  const [lng, lat] = crsFromWkt(WKT_NORTH, [2748000, 282000])!.toLngLat(edge!.x + 2000, edge!.y + 1000);
  const tiles = d25TilesFor(lat, lng);
  expect(tiles).toContainEqual({ block: 3, ...edge });
  expect(tiles.every(hasTile)).toBe(true);
  expect(tiles).not.toContainEqual({ block: 3, x: edge!.x + 2000, y: edge!.y });
});

test.each([
  ['Spiro', 35.24, -94.62, 6],
  ['Lawton', 34.6, -98.4, 5],
  ['Woodward', 36.43, -99.39, 2],
])('%s is covered, by block %i', (_n, lat, lng, block) => {
  const tiles = d25TilesFor(lat, lng);
  expect(tiles.length).toBeGreaterThan(0);
  expect(tiles.every((t) => t.block === block)).toBe(true);
});

test.each([
  ['Tulsa', 36.15, -95.99],
  ['Oklahoma City', 35.47, -97.52],
  ['Dallas', 32.78, -96.8],
  ['the middle of the Atlantic', 0, 0],
])('%s is not covered', (_n, lat, lng) => {
  expect(d25TilesFor(lat, lng)).toEqual([]);
});

test('a wider box needs at least the tiles a narrow one does', () => {
  const narrow = d25TilesFor(35.7484, -95.3694);
  const wide = d25TilesFor(35.7484, -95.3694, 600);
  for (const t of narrow) expect(wide).toContainEqual(t);
});

test('south tiles come from the south system: the first block 5 tile lands near Lawton', () => {
  const [lng, lat] = crsFromWkt(WKT_SOUTH, [1720000, 534000])!.toLngLat(1721000, 535000);
  expect(lng).toBeGreaterThan(-98.9);
  expect(lng).toBeLessThan(-98.1);
  expect(lat).toBeGreaterThan(34.1);
  expect(lat).toBeLessThan(34.9);
});
