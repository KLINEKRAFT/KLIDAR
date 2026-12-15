vi.mock('maplibre-gl', () => ({
  default: { ScaleControl: class { constructor(public options: { unit: string; maxWidth: number }) {} } },
}));

import { scaleControls } from '../../src/map/scale';

test('the scale bar comes in metres and in feet and miles, 120 px at most', () => {
  const c = scaleControls() as unknown as { options: { unit: string; maxWidth: number } }[];
  expect(c).toHaveLength(2);
  expect(c.map((x) => x.options.unit).sort()).toEqual(['imperial', 'metric']);
  for (const x of c) expect(x.options.maxWidth).toBe(120);
});
