import { mountProfileTool, lineAround, clampLine } from '../../src/profile/profileTool';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { distanceM } from '../../src/field/geo';
import type { ProfileResult } from '../../src/scan/client';

function fakeMap() {
  const sources: Record<string, { data: unknown; setData?: (d: unknown) => void }> = {};
  const layers: string[] = [];
  const handlers: Record<string, (e: unknown) => void> = {};
  return {
    sources, layers, handlers,
    tap(lng: number, lat: number) { handlers.click?.({ lngLat: { lng, lat } }); },
    isStyleLoaded: () => true, once: () => {},
    on: (ev: string, fn: (e: unknown) => void) => { handlers[ev] = fn; },
    getSource: (id: string) => sources[id],
    addSource: (id: string, s: { data: unknown }) => { sources[id] = { ...s, setData(d) { sources[id].data = d; } }; },
    addLayer: (l: { id: string }) => { layers.push(l.id); },
  };
}

const bump = (): ProfileResult => {
  const d = [...Array(81).keys()];
  return { data: { d, z: d.map((x) => 100 + (Math.abs(x - 40) < 12 ? 1.5 * 0.5 * (1 + Math.cos((Math.PI * (x - 40)) / 12)) : 0)) } };
};

function setup(request = vi.fn(async (_a: [number, number], _b: [number, number]) => bump())) {
  document.body.innerHTML = '';
  const draw = document.createElement('div');
  const sheet = document.createElement('div');
  document.body.append(draw, sheet);
  const store = createStore<AppState>(initialState());
  const map = fakeMap();
  mountProfileTool(draw, sheet, map as never, store, request);
  return { store, map, draw, sheet, request };
}

test('taps do nothing until the tool is on', () => {
  const { store, map, request } = setup();
  map.tap(-95, 36);
  expect(store.get().profile).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

test('tap the start, tap the end, then the sheet shows the profile and a possible reading', async () => {
  const { store, map, draw, request } = setup();
  store.set({ profile: { a: null, b: null } });
  expect(draw.textContent).toMatch(/Tap the start/);
  map.tap(-95, 36);
  expect(store.get().profile).toEqual({ a: [-95, 36], b: null });
  expect(draw.textContent).toMatch(/Tap the end/);
  map.tap(-94.99911, 36);
  expect(store.get().sheet).toBe('profile');
  expect(draw.textContent).toBe('');
  expect(request).toHaveBeenCalledWith([-95, 36], [-94.99911, 36]);
  const sheet = document.querySelector('[data-sheet="profile"]')!;
  await vi.waitFor(() => expect(sheet.querySelector('svg.xsec')).not.toBeNull());
  expect(sheet.textContent).toMatch(/80 m line/);
  expect(sheet.textContent).toMatch(/Rounded rise 1\.5 m high/);
  expect(sheet.textContent).toMatch(/possible/);
  expect(sheet.textContent).not.toMatch(/not a confirmed site|do not go to the spot/i);
  const line = (map.sources['profile-line'].data as GeoJSON.FeatureCollection).features;
  expect(line.some((f) => f.geometry.type === 'LineString')).toBe(true);
});

test('Redraw starts over; closing the sheet clears the line', async () => {
  const { store, map } = setup();
  store.set({ profile: { a: [-95, 36], b: [-94.999, 36] }, sheet: 'profile' });
  const sheet = () => document.querySelector('[data-sheet="profile"]') as HTMLElement;
  [...sheet().querySelectorAll('button')].find((b) => b.textContent === 'Redraw')!.click();
  expect(store.get().profile).toEqual({ a: null, b: null });
  expect(store.get().sheet).toBe('none');
  store.set({ profile: { a: [-95, 36], b: [-94.999, 36] }, sheet: 'profile' });
  store.set({ sheet: 'none' });
  expect(store.get().profile).toBeNull();
  expect((map.sources['profile-line'].data as GeoJSON.FeatureCollection).features).toEqual([]);
});

test('Cancel leaves the tool; a failed read says why', async () => {
  const { store, draw } = setup(vi.fn(async () => ({ error: 'no-tiles' })));
  store.set({ profile: { a: null, b: null } });
  [...draw.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
  expect(store.get().profile).toBeNull();
  store.set({ profile: { a: [-95, 36], b: [-94.999, 36] }, sheet: 'profile' });
  await vi.waitFor(() => expect(document.querySelector('[data-sheet="profile"]')!.textContent).toMatch(/No 1 m lidar/));
});

test('lines are held to 500 m; a find gets an east-west line three times its width', () => {
  const [a, b] = clampLine([-95, 36], [-94.98, 36]);
  expect(a).toEqual([-95, 36]);
  expect(distanceM({ lat: a[1], lng: a[0] }, { lat: b[1], lng: b[0] })).toBeCloseTo(500, -1);
  const [p, q] = lineAround(36, -95, 40);
  expect(p[1]).toBeCloseTo(36, 6);
  expect(q[1]).toBeCloseTo(36, 6);
  expect(distanceM({ lat: p[1], lng: p[0] }, { lat: q[1], lng: q[0] })).toBeCloseTo(120, 0);
  const [s, t] = lineAround(36, -95, 5);
  expect(distanceM({ lat: s[1], lng: s[0] }, { lat: t[1], lng: t[0] })).toBeCloseTo(60, 0);
});

// KL-032
test('the profile line is not rebuilt for state changes that do not touch it', () => {
  const { store } = setup();
  const spy = vi.spyOn(JSON, 'stringify');
  for (let i = 0; i < 5; i++) store.set({ gps: { ...store.get().gps, heading: i } });
  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
});

// KL-061
test('when the elevation service does not answer, the sheet says so and Retry reads the line again', async () => {
  const replies: ProfileResult[] = [{ error: 'offline' }, bump()];
  const request = vi.fn(async () => replies.shift()!);
  const { store } = setup(request);
  store.set({ profile: { a: [-95, 36], b: [-94.999, 36] }, sheet: 'profile' });
  const sheet = () => document.querySelector('[data-sheet="profile"]') as HTMLElement;
  await vi.waitFor(() => expect(sheet().textContent).toMatch(/Elevation service not responding/));
  const retry = [...sheet().querySelectorAll('button')].find((b) => b.textContent === 'Retry')!;
  retry.click();
  await vi.waitFor(() => expect(sheet().querySelector('svg')).not.toBeNull());
  expect(request).toHaveBeenCalledTimes(2);
  expect([...sheet().querySelectorAll('button')].some((b) => b.textContent === 'Retry')).toBe(false);
});

test('a read that is taking a long time says the service is slow', () => {
  vi.useFakeTimers();
  try {
    const { store } = setup(vi.fn(() => new Promise<ProfileResult>(() => {})));
    store.set({ profile: { a: [-95, 36], b: [-94.999, 36] }, sheet: 'profile' });
    const sheet = document.querySelector('[data-sheet="profile"]') as HTMLElement;
    expect(sheet.textContent).toMatch(/Reading 1 m lidar/);
    vi.advanceTimersByTime(10_000);
    expect(sheet.textContent).toMatch(/slow to answer/);
  } finally { vi.useRealTimers(); }
});
