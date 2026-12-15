import { findRidges, scoreRidge, RIDGE_ALT } from '../../src/scan/ridges';
import { fillNoData, smooth3 } from '../../src/scan/grid';
import { flat, tilted, dome, ridgeAlong, wave, meander, loadFixture } from './synth';

const clean = (g: ReturnType<typeof flat>) => smooth3(fillNoData(g));

test('a winding ridge is found as one ridge with its length, width and turning', () => {
  const g = ridgeAlong(flat(400, 260), meander(40, 130, 8, 12), 7, 1);
  const found = findRidges(clean(g));
  expect(found).toHaveLength(1);
  const [r] = found;
  expect(r.lengthM).toBeGreaterThan(250);
  expect(r.lengthM).toBeLessThan(340);
  expect(r.widthM).toBeLessThan(6);
  expect(r.turningDeg).toBeGreaterThan(500);
  expect(r.outline.length).toBeGreaterThanOrEqual(3);
});

test('a winding ridge on a hillside is still found: the slope is not read as ridge', () => {
  const g = ridgeAlong(tilted(400, 260), meander(40, 130, 8, 12), 7, 1);
  expect(findRidges(clean(g))).toHaveLength(1);
});

test('a long straight berm is not an effigy', () => {
  const g = ridgeAlong(flat(400, 260), [[40, 130], [360, 130]], 7, 1);
  expect(findRidges(clean(g))).toEqual([]);
});

test('a long gentle arc with one bend is not an effigy', () => {
  const arc = Array.from({ length: 321 }, (_, i) => [40 + i, 200 - 60 * Math.sin((Math.PI * i) / 320)] as [number, number]);
  expect(findRidges(clean(ridgeAlong(flat(400, 260), arc, 7, 1)))).toEqual([]);
});

test('a short wiggle is not an effigy', () => {
  const g = ridgeAlong(flat(400, 260), wave(150, 130, 70, 12, 40), 7, 1);
  expect(findRidges(clean(g))).toEqual([]);
});

test('round mounds and flat ground give no ridges', () => {
  const g = flat(300, 300);
  dome(g, 80, 80, 15, 1.5); dome(g, 200, 200, 12, 1);
  expect(findRidges(clean(g))).toEqual([]);
  expect(findRidges(clean(flat(300, 300)))).toEqual([]);
});

test('a winding ridge that follows a mapped road is a road bank, not an effigy', () => {
  const line = meander(40, 130, 8, 12);
  const g = ridgeAlong(flat(400, 260), line, 7, 1);
  const road = { name: 'County Rd', line: line.map(([x, y]) => [g.x0 + x, g.y0 - y] as [number, number]) };
  expect(findRidges(clean(g), [road])).toEqual([]);
});

test('a ridge scores as a possibility, held below the top of the scale, and says so', () => {
  const [r] = findRidges(clean(ridgeAlong(flat(400, 260), meander(40, 130, 8, 12), 7, 1)));
  const s = scoreRidge(r);
  expect(s.alt).toBe(RIDGE_ALT);
  expect(s.score).toBeGreaterThanOrEqual(60);
  expect(s.score).toBeLessThanOrEqual(75);
  const text = s.evidence.join(' ');
  expect(text).toMatch(/long/);
  expect(text).toMatch(/not a confirmed/i);
  expect(text).not.toMatch(/dome/i);
});

test('Serpent Mound: the real lidar gives exactly one ridge, at the serpent', () => {
  const g = clean(loadFixture('serpent'));
  const found = findRidges(g);
  expect(found).toHaveLength(1);
  const col = found[0].cx - g.x0, row = g.y0 - found[0].cy;
  expect(col).toBeGreaterThan(255); expect(col).toBeLessThan(385);
  expect(row).toBeGreaterThan(245); expect(row).toBeLessThan(425);
});

test('Spiro: no ridge in the mound plaza ground', () => {
  expect(findRidges(clean(loadFixture('spiro')))).toEqual([]);
});

/** A water mask with open water in a band 6 to 12 m either side of a centreline, as beside a bank. */
const waterBeside = (g: ReturnType<typeof flat>, line: [number, number][], nearM: number, farM: number) => {
  const mask = new Uint8Array(g.w * g.h);
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) {
    let d = Infinity;
    for (const [x, y] of line) d = Math.min(d, Math.hypot(c + 0.5 - x, r + 0.5 - y));
    if (d >= nearM && d <= farM) mask[r * g.w + c] = 1;
  }
  return mask;
};

test('a winding ridge with open water beside it is a bank, not an effigy', () => {
  const line = meander(40, 130, 8, 12);
  const g = clean(ridgeAlong(flat(400, 260), line, 7, 1));
  expect(findRidges(g)).toHaveLength(1);
  expect(findRidges(g, [], () => waterBeside(g, line, 6, 12))).toEqual([]);
});

test('open water far from a winding ridge does not stop it being found', () => {
  const line = meander(40, 130, 8, 12);
  const g = clean(ridgeAlong(flat(400, 260), line, 7, 1));
  const lake = new Uint8Array(g.w * g.h);
  for (let r = 230; r < 260; r++) for (let c = 300; c < 400; c++) lake[r * g.w + c] = 1;
  expect(findRidges(g, [], () => lake)).toHaveLength(1);
});
