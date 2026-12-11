import { knownFeatures, siteMarker } from '../../src/map/knownLayer';
import { createLongPress } from '../../src/map/longPress';
import type { KnownSite } from '../../src/data/knownSites';

const s = (p: Partial<KnownSite>): KnownSite => ({ id: 'a', name: 'A', kind: 'house', lat: 35.3, lng: -94.5, precision_m: 15, is_test: true, ...p });

test('coarse sites get a circle the size of their uncertainty; exact ones do not', () => {
  const fc = knownFeatures([s({ id: 'exact' }), s({ id: 'coarse', precision_m: 5550 })]);
  expect(fc.features).toHaveLength(1);
  expect(fc.features[0].properties!.id).toBe('coarse');
  const ring = (fc.features[0].geometry as { coordinates: number[][][] }).coordinates[0];
  const dLat = Math.max(...ring.map((c) => c[1])) - 35.3;
  expect(dLat * 111000).toBeGreaterThan(5400);
  expect(dLat * 111000).toBeLessThan(5700);
});

test('site markers are labelled diamonds', () => {
  const m = siteMarker(s({ name: 'Craig Mound' }));
  expect(m.className).toContain('site-mark');
  expect(m.getAttribute('aria-label')).toBe('Known site: Craig Mound');
});

test('long-press fires after 600 ms without movement, and not if the finger moves', () => {
  vi.useFakeTimers();
  const fired = vi.fn();
  const lp = createLongPress(fired);
  lp.start({ x: 10, y: 10 }, { lat: 1, lng: 2 });
  vi.advanceTimersByTime(650);
  expect(fired).toHaveBeenCalledWith({ lat: 1, lng: 2 });
  lp.start({ x: 10, y: 10 }, { lat: 1, lng: 2 });
  lp.move({ x: 30, y: 10 });
  vi.advanceTimersByTime(650);
  expect(fired).toHaveBeenCalledTimes(1);
  lp.start({ x: 10, y: 10 }, { lat: 1, lng: 2 });
  lp.end();
  vi.advanceTimersByTime(650);
  expect(fired).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});
