import { runPipeline } from '../../src/scan/pipeline';
import { loadFixture } from './synth';

// Serpent Mound, Adams County, Ohio: a public National Historic Landmark, so its fixture is committed.
// The scan cannot yet see long, winding ridges. The engine's dome scorer drops the whole serpent as
// "too large" and then penalises the curve fragments that are left as terraces, tree throws and pits.
// Pass rule (Colin, 2026-12-15): the serpent comes back as ONE ranked, labelled effigy possibility.
// The box is read from the fixture's hillshade: oval head at the top left, S-curves down the body,
// coiled tail at the bottom, between columns 255 to 385 and rows 245 to 425 of the 700 m window.
const BOX = { west: 255, east: 385, north: 245, south: 425 };
const EFFIGY = 'Possible effigy or linear earthwork';

// Expected to fail until the ridge detector exists (docs/ROADMAP.md). Change test.fails to test when it lands.
test.fails('Serpent Mound: comes back as one ranked effigy possibility, not as fragments', () => {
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
