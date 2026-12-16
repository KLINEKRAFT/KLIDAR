import { criteriaFor, smallParts } from '../../mcp/klss';
import { partsLine } from '../../mcp/report';
import type { ScoreComponents } from '../../src/scan/score';

const large: ScoreComponents = {
  persistence: 0, match: 0, roundness: 0, height: 0, penalties: [],
  large: { steep: 0.9, tall: 0.8, compact: 0.7, match: 0.6, platform: 0.5 },
};

test('a large rise has no small-rise criteria or score parts line, as before engine 0.11.0', () => {
  expect(smallParts(large)).toBeUndefined();
  expect(criteriaFor(large, 6)).toEqual([]);
  expect(partsLine({ components: large })).toBe('');
});

test('the relief criterion asks for the new full-marks band, 1 to 8 m', () => {
  const small: ScoreComponents = { persistence: 1, match: 1, roundness: 1, height: 1, penalties: [] };
  expect(criteriaFor(small, 6).find((c) => c.code === 'R1')?.needs).toBe('1.0 to 8.0 m');
});
