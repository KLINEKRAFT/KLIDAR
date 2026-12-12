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

// KL-070
test('markers outside the view are out of the Tab order and come back when the map moves to them', async () => {
  const { mountKnownLayer } = await import('../../src/map/knownLayer');
  const { createStore, initialState } = await import('../../src/state/store');
  const handlers: Record<string, () => void> = {};
  let box = { w: -95, e: -94, s: 35, n: 36 };
  const map = {
    isStyleLoaded: () => true, once: () => {}, getSource: () => ({ setData: () => {} }), addSource: () => {}, addLayer: () => {},
    on: (ev: string, fn: () => void) => { handlers[ev] = fn; },
    getBounds: () => ({ contains: ([lng, lat]: [number, number]) => lng >= box.w && lng <= box.e && lat >= box.s && lat <= box.n }),
  };
  const nodes: HTMLElement[] = [];
  class Marker {
    constructor(public o: { element: HTMLElement }) { nodes.push(o.element); }
    setLngLat() { return this; } addTo() { return this; } remove() {}
  }
  const store = createStore({ ...initialState(), showKnown: true, knownSites: [s({ id: 'in', lat: 35.3, lng: -94.5 }), s({ id: 'out', lat: 40, lng: -80 })] });
  mountKnownLayer(map as never, store, Marker as never);
  expect(nodes[0].tabIndex).toBe(0);
  expect(nodes[1].tabIndex).toBe(-1);
  box = { w: -81, e: -79, s: 39, n: 41 };
  handlers.moveend();
  expect(nodes[0].tabIndex).toBe(-1);
  expect(nodes[1].tabIndex).toBe(0);
});
