import { runPipeline } from '../../src/scan/pipeline';
import { dome, flat, loadFixture, meander, ridgeAlong } from './synth';

// Serpent Mound, Adams County, Ohio: a public National Historic Landmark, so its fixture is committed.
// The dome scorer cannot see long, winding ridges: it drops a joined-up serpent as too large and penalises
// the curve fragments that are left as terraces, tree throws and pits. The ridge pass (src/scan/ridges.ts) does.
// Pass rule (Colin, 2026-12-15): the serpent comes back as ONE ranked, labelled effigy possibility.
// The box is read from the fixture's hillshade: oval head at the top left, S-curves down the body,
// coiled tail at the bottom, between columns 255 to 385 and rows 245 to 425 of the 700 m window.
const BOX = { west: 255, east: 385, north: 245, south: 425 };
const EFFIGY = 'Possible effigy or linear earthwork';

test('Serpent Mound: comes back as one ranked effigy possibility, not as fragments', () => {
  const g = loadFixture('serpent');
  const inBox = (k: { x: number; y: number }) => {
    const col = k.x - g.x0, row = g.y0 - k.y;
    return col >= BOX.west && col <= BOX.east && row >= BOX.north && row <= BOX.south;
  };
  const found = runPipeline(g, { minScore: 30 }).filter(inBox);
  const effigies = found.filter((k) => k.alt === EFFIGY);
  expect(effigies).toHaveLength(1);
  expect(effigies[0].score).toBeGreaterThanOrEqual(60);
  // Every other piece of the serpent is part of that one possibility, not a candidate of its own.
  expect(found).toHaveLength(1);
});

test('a round mound away from a winding ridge is still scored on its own, and the ridge is added beside it', () => {
  const g = ridgeAlong(flat(500, 300), meander(40, 120, 8, 12), 7, 1);
  dome(g, 400, 220, 14, 1.5);
  const found = runPipeline(g, { minScore: 30 });
  const ridge = found.filter((k) => k.alt === EFFIGY);
  const mound = found.filter((k) => k.alt !== EFFIGY && Math.hypot(k.x - g.x0 - 400, g.y0 - k.y - 220) < 15);
  expect(ridge).toHaveLength(1);
  expect(ridge[0].evidence.join(' ')).toMatch(/not a confirmed site/);
  expect(mound).toHaveLength(1);
  expect(found.filter((k) => k !== ridge[0] && k !== mound[0])).toEqual([]);
});

// Man Mound, Baraboo, Wisconsin: a public county park and National Register site, so its fixture is committed.
// A human-form effigy about 45 m long and only a few tenths of a metre high, with two long parallel limbs at the
// north end and a rounded head at the south. Part of the original figure was cut away in the 1800s. It is short,
// nearly straight and very low, so the winding-ridge pass (100 m or more, real bends) cannot see it, and the dome
// scorer finds no candidate on it. The figure sits about 50 m south-west of the published park point.
// Pass rule (Colin, 2026-12-15): one ranked, labelled effigy possibility on the figure.
// The box is read from the fixture's hillshade: columns 245 to 285, rows 305 to 375 of the 600 m window.
const MAN = { west: 245, east: 285, north: 305, south: 375 };

// Known miss. Expected to fail until a detector for short, low, branched figures exists (not a ridge-pass tuning job:
// loosening the winding gates would admit every field edge and berm). Change test.fails to test when it lands.
test.fails('Man Mound: comes back as one ranked effigy possibility on the figure', () => {
  const g = loadFixture('man-mound');
  const found = runPipeline(g, { minScore: 30 }).filter((k) => {
    const col = k.x - g.x0, row = g.y0 - k.y;
    return col >= MAN.west && col <= MAN.east && row >= MAN.north && row <= MAN.south;
  });
  expect(found.filter((k) => k.alt === EFFIGY)).toHaveLength(1);
  expect(found).toHaveLength(1);
});

test('Man Mound: the winding-ridge pass leaves this short straight figure and its field edges alone', () => {
  const g = loadFixture('man-mound');
  expect(runPipeline(g, { minScore: 30 }).filter((k) => k.alt === EFFIGY)).toEqual([]);
});

// A river bank: the crest of a bank or levee beside open water winds for hundreds of metres, so the ridge pass
// once reported it as an effigy. Missouri River bluffs, ordinary ground with no known site. The bank was found in
// the engine benchmark's background areas (2 false effigies in 13.6 km2) and again beside Brush Creek at Serpent Mound.
test('a river bank beside open water is not an effigy', () => {
  const g = loadFixture('river-bank');
  expect(runPipeline(g, { minScore: 30 }).filter((k) => k.alt === EFFIGY)).toEqual([]);
});
