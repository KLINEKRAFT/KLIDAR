import { lineSection, readProfile, covers, MAX_PROFILE_M } from '../../src/scan/profile';
import { dome, ditch, flat } from './synth';

const sec = (z: (d: number) => number, n = 101) => ({ d: [...Array(n).keys()], z: [...Array(n).keys()].map(z) });

test('lineSection samples every metre from a to b, and covers() says whether a grid holds a point', () => {
  const g = dome(flat(200, 200, 100), 100, 100, 15, 2);
  // y0 = 200, so row 100 is y = 99.5.
  const s = lineSection(g, [60, 99.5], [140, 99.5]);
  expect(s.d.length).toBe(81);
  expect(s.d[0]).toBe(0);
  expect(s.d[80]).toBe(80);
  expect(Math.max(...s.z)).toBeGreaterThan(101.8);
  expect(s.z[0]).toBeCloseTo(100, 3);
  expect(covers(g, 10, 10)).toBe(true);
  expect(covers(g, -5, 10)).toBe(false);
  expect(covers(g, 10, 201)).toBe(false);
});

test('lineSection never samples past the length cap', () => {
  const g = flat(800, 10);
  expect(lineSection(g, [0, 5], [790, 5]).d.length).toBe(MAX_PROFILE_M + 1);
});

test('a rounded bump reads as a possible mound, with height and width at half height', () => {
  const g = dome(flat(200, 200, 100), 100, 100, 15, 2);
  const r = readProfile(lineSection(g, [40, 99.5], [160, 99.5]));
  expect(r.kind).toBe('rise');
  expect(r.heightM).toBeCloseTo(2, 0);
  expect(r.widthM).toBeGreaterThan(12);
  expect(r.widthM).toBeLessThan(18);
  expect(r.text).toMatch(/^Rounded rise 2\.0 m high and 1\d m across/);
  expect(r.text).toMatch(/possible mound/);
});

test('a flat-topped rise reads as a possible platform, pad or fill', () => {
  const r = readProfile(sec((d) => (d >= 30 && d <= 70 ? 1.5 : d >= 25 && d < 30 ? (d - 25) * 0.3 : d > 70 && d <= 75 ? (75 - d) * 0.3 : 0) + 200));
  expect(r.kind).toBe('platform');
  expect(r.text).toMatch(/Flat-topped rise/);
  expect(r.text).toMatch(/pad or fill/);
});

test('a dip reads as a possible ditch or borrow pit', () => {
  const g = ditch(flat(200, 200, 100), 100, 100, 20, 26, 0.8);
  const r = readProfile(lineSection(g, [100, 99.5], [180, 99.5]));
  expect(r.kind).toBe('dip');
  expect(r.heightM).toBeCloseTo(0.8, 1);
  expect(r.text).toMatch(/^Dip 0\.8 m deep/);
  expect(r.text).toMatch(/ditch|borrow pit/);
});

test('a plain slope and flat ground say so; the baseline follows the slope', () => {
  expect(readProfile(sec((d) => 100 + d * 0.05)).kind).toBe('slope');
  expect(readProfile(sec((d) => 100 + d * 0.05)).text).toMatch(/^Steady slope, 5\.0 m over 100 m/);
  expect(readProfile(sec(() => 100)).kind).toBe('flat');
  // A bump riding on a slope is still a bump.
  const r = readProfile(sec((d) => 100 + d * 0.05 + (Math.abs(d - 50) < 10 ? 1 * Math.cos((Math.PI * (d - 50)) / 20) : 0)));
  expect(r.kind).toBe('rise');
  expect(r.heightM).toBeCloseTo(1, 0);
});

test('too short a line is not read', () => {
  expect(readProfile(sec(() => 100, 6)).kind).toBe('short');
});
