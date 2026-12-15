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
