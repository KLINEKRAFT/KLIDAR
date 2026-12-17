import { settingOf, SETTING_WELL_RADIUS_M } from '../../src/scan/setting';
import { runPipeline } from '../../src/scan/pipeline';
import { flat, dome } from './synth';

const rise = { cx: 100, cy: 100, diameterM: 20 };
const sq = (cx: number, cy: number, r: number): [number, number][] => [[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r], [cx - r, cy - r]];
const well = (x: number, y: number) => ({ x, y, label: 'Oil well, plugged', name: 'ACME #1' });

test('counts state well records within 300 m and gives the nearest edge gap', () => {
  expect(SETTING_WELL_RADIUS_M).toBe(300);
  const s = settingOf(rise, [well(100, 150), well(100, 350), well(100, 500)], []);
  // 50 m from the centre is 40 m from a 20 m rise's edge; 250 m away is inside the circle; 400 m is not.
  expect(s).toEqual({ wells_300m: 2, well_m: 40, mine_m: null });
});

test('no wells or mine ground gives zero and nulls, and a rise on mine ground is 0 m from it', () => {
  expect(settingOf(rise, [], [])).toEqual({ wells_300m: 0, well_m: null, mine_m: null });
  expect(settingOf(rise, [], [{ ring: sq(100, 100, 50), label: 'Mapped tailings' }]).mine_m).toBe(0);
  expect(settingOf(rise, [], [{ ring: sq(200, 100, 20), label: 'Mapped tailings' }]).mine_m).toBe(70);
});

test('every candidate the pipeline returns carries its setting', () => {
  const g = dome(flat(300, 300), 150, 150, 15, 1.5);
  const base = runPipeline(structuredClone(g));
  expect(base.length).toBeGreaterThan(0);
  const c0 = base[0];
  const out = runPipeline(structuredClone(g), { wellsUtm: [well(c0.x, c0.y + 120)] });
  const c = out.find((x) => Math.hypot(x.x - c0.x, x.y - c0.y) < 1)!;
  expect(c.setting?.wells_300m).toBe(1);
  expect(c.setting?.well_m).toBeGreaterThan(100);
  expect(c.setting?.mine_m).toBeNull();
});
