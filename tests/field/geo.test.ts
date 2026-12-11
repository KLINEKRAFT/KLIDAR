import { bearingDeg, compassPoint, distanceM, formatDistance } from '../../src/field/geo';

test('distanceM is the great-circle distance in metres', () => {
  expect(distanceM({ lat: 36, lng: -96 }, { lat: 36, lng: -96 })).toBe(0);
  // One degree of latitude is about 111.2 km.
  expect(distanceM({ lat: 36, lng: -96 }, { lat: 37, lng: -96 })).toBeCloseTo(111195, -2);
  expect(distanceM({ lat: 35.31, lng: -94.57 }, { lat: 35.3109, lng: -94.57 })).toBeCloseTo(100, 0);
});

test('bearingDeg is clockwise from true north', () => {
  const o = { lat: 36, lng: -96 };
  expect(bearingDeg(o, { lat: 36.01, lng: -96 })).toBeCloseTo(0, 1);
  expect(bearingDeg(o, { lat: 36, lng: -95.99 })).toBeCloseTo(90, 0);
  expect(bearingDeg(o, { lat: 35.99, lng: -96 })).toBeCloseTo(180, 1);
  expect(bearingDeg(o, { lat: 36, lng: -96.01 })).toBeCloseTo(270, 0);
});

test('compassPoint names eight directions', () => {
  expect([0, 44, 46, 90, 180, 225, 270, 337, 359].map(compassPoint)).toEqual(['N', 'NE', 'NE', 'E', 'S', 'SW', 'W', 'NW', 'N']);
});

test('formatDistance follows the units setting', () => {
  expect(formatDistance(30, 'ft')).toBe('98 ft');
  expect(formatDistance(1000, 'ft')).toBe('0.62 mi');
  expect(formatDistance(250, 'm')).toBe('250 m');
  expect(formatDistance(2500, 'm')).toBe('2.5 km');
});
