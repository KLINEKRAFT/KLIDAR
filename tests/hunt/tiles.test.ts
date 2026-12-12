import { areaKm2, huntTiles, inCore, inPolygon, MAX_AREA_KM2, OVERLAP_M, TILE_CORE_M, type Ring } from '../../src/hunt/tiles';
import { windowForView, MAX_SIDE_M } from '../../src/elevation/window';

const box = (w: number, s: number, e: number, n: number): Ring => [[w, s], [e, s], [e, n], [w, n], [w, s]];

test('areaKm2 measures a lng/lat ring on the ground', () => {
  // 0.1 degree square at 36 N: 11.1 km by about 9.0 km.
  const a = areaKm2(box(-96, 36, -95.9, 36.1));
  expect(a).toBeGreaterThan(98);
  expect(a).toBeLessThan(102);
  // Orientation does not matter.
  expect(areaKm2([...box(-96, 36, -95.9, 36.1)].reverse())).toBeCloseTo(a, 6);
});

test('inPolygon tells inside from outside', () => {
  const tri: Ring = [[0, 0], [1, 0], [0, 1], [0, 0]];
  expect(inPolygon(0.2, 0.2, tri)).toBe(true);
  expect(inPolygon(0.8, 0.8, tri)).toBe(false);
});

test('huntTiles covers the area with overlapping tiles whose cores tile it exactly', () => {
  const ring = box(-96, 36, -95.95, 36.05);
  const tiles = huntTiles(ring);
  expect(tiles.length).toBeGreaterThan(4);
  tiles.forEach((t, i) => expect(t.idx).toBe(i));
  // Every point in the area falls in exactly one core.
  for (const [lng, lat] of [[-95.99, 36.01], [-95.951, 36.049], [-95.975, 36.025], [-95.9999, 36.0001]]) {
    expect(tiles.filter((t) => inCore(lng, lat, t.core)).length).toBe(1);
  }
  // The scan window is the core plus the overlap on each side and fits the scan's size limit.
  const t = tiles[0];
  const win = windowForView(t.bbox);
  expect(win.w).toBeLessThanOrEqual(MAX_SIDE_M);
  expect(win.w).toBeGreaterThan(TILE_CORE_M + OVERLAP_M);
  expect(t.bbox[0]).toBeLessThan(t.core[0]);
  expect(t.bbox[3]).toBeGreaterThan(t.core[3]);
});

test('huntTiles skips tiles that miss the drawn shape', () => {
  // An L-shape: the empty corner gets no tiles.
  const L: Ring = [[-96, 36], [-95.9, 36], [-95.9, 36.02], [-95.98, 36.02], [-95.98, 36.1], [-96, 36.1], [-96, 36]];
  const tiles = huntTiles(L);
  const full = huntTiles(box(-96, 36, -95.9, 36.1));
  expect(tiles.length).toBeLessThan(full.length * 0.6);
  expect(tiles.some((t) => inCore(-95.92, 36.08, t.core))).toBe(false);
  expect(tiles.some((t) => inCore(-95.99, 36.08, t.core))).toBe(true);
  expect(tiles.some((t) => inCore(-95.92, 36.01, t.core))).toBe(true);
});

test('a county-sized area is allowed and the cap is stated in km2', () => {
  expect(MAX_AREA_KM2).toBe(3000);
  const tiles = huntTiles(box(-96, 36, -95.5, 36.4)); // about 45 x 44 km
  expect(tiles.length).toBeGreaterThan(500);
  expect(tiles.length).toBeLessThan(700);
});

// The server (hunt_create) refuses hunts over 2000 tiles and tile boxes wider than 0.1 degrees;
// the largest hunt the app allows must stay inside both, anywhere lidar is offered.
test.each([[25, 'south Texas'], [36, 'Oklahoma'], [49, 'the Canadian border'], [60, 'northern Canada']])('the largest allowed hunt at latitude %d (%s) fits the server limits', (lat) => {
  const sideKm = Math.sqrt(MAX_AREA_KM2) * 0.999;
  const dLat = sideKm / 111, dLng = sideKm / (111 * Math.cos((lat * Math.PI) / 180));
  const ring: Ring = [[-95, lat], [-95 + dLng, lat], [-95 + dLng, lat + dLat], [-95, lat + dLat]];
  expect(areaKm2(ring)).toBeLessThanOrEqual(MAX_AREA_KM2);
  const tiles = huntTiles(ring);
  expect(tiles.length).toBeLessThanOrEqual(2000);
  for (const t of tiles) for (const b of [t.bbox, t.core]) {
    expect(b[2] - b[0]).toBeGreaterThan(0);
    expect(b[2] - b[0]).toBeLessThanOrEqual(0.1);
    expect(b[3] - b[1]).toBeGreaterThan(0);
    expect(b[3] - b[1]).toBeLessThanOrEqual(0.1);
  }
});
