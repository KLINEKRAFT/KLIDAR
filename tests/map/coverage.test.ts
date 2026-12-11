import { isLikelyCovered } from '../../src/map/coverage';

test.each([
  [-95.99, 36.15, true],
  [-79.4, 43.7, true],
  [-123.1, 49.28, true],
  [-99.1, 19.4, false],
  [-140, 30, false],
  [-100, 70, false],
  [0, 51.5, false],
])('coverage %f,%f is %s', (lng, lat, want) => {
  expect(isLikelyCovered(lng, lat)).toBe(want);
});
