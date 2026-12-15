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

test('the desktop chrome adds both scale bars at the bottom right and hands the keyboard to the app', async () => {
  const { addDesktopChrome } = await import('../../src/map/scale');
  const map = { addControl: vi.fn(), keyboard: { disable: vi.fn() } };
  addDesktopChrome(map as never);
  expect(map.addControl).toHaveBeenCalledTimes(2);
  for (const c of map.addControl.mock.calls) expect(c[1]).toBe('bottom-right');
  expect(map.keyboard.disable).toHaveBeenCalled();
});
