import { mountGps, startGps, stopGps, FIELD_NOTICE_KEY } from '../../src/field/gps';
import { createStore, initialState, type AppState } from '../../src/state/store';

function fakeGeo() {
  let ok: PositionCallback | null = null, fail: PositionErrorCallback | null | undefined = null;
  const geo = {
    watchPosition: vi.fn((s: PositionCallback, e?: PositionErrorCallback | null) => { ok = s; fail = e; return 7; }),
    clearWatch: vi.fn(),
    getCurrentPosition: vi.fn(),
  };
  return {
    geo: geo as unknown as Geolocation,
    spy: geo,
    fix: (lat: number, lng: number, accuracy = 8) => ok!({ coords: { latitude: lat, longitude: lng, accuracy } } as GeolocationPosition),
    error: (code: number) => fail!({ code, PERMISSION_DENIED: 1 } as GeolocationPositionError),
  };
}

const setup = () => {
  const store = createStore<AppState>(initialState());
  const g = fakeGeo();
  const win = new EventTarget() as unknown as Window;
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' }) as unknown as Document;
  mountGps(store, { geo: g.geo, win, doc });
  return { store, g, win, doc };
};

test('nothing is watched until location is turned on, and the position is kept only in memory', async () => {
  const { store, g } = setup();
  expect(g.spy.watchPosition).not.toHaveBeenCalled();
  await startGps(store, {});
  expect(store.get().gps.status).toBe('locating');
  expect(g.spy.watchPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), expect.objectContaining({ enableHighAccuracy: true }));
  g.fix(35.31, -94.57);
  expect(store.get().gps).toMatchObject({ on: true, status: 'ok', fix: { lat: 35.31, lng: -94.57, accuracy: 8 } });
  expect(JSON.stringify({ ...localStorage })).not.toContain('35.31');
});

test('turning it off stops the watch and forgets the position', async () => {
  const { store, g } = setup();
  await startGps(store, {});
  g.fix(35.31, -94.57);
  stopGps(store);
  expect(g.spy.clearWatch).toHaveBeenCalledWith(7);
  expect(store.get().gps).toEqual({ on: false, status: 'off', fix: null, heading: null });
});

test('a refused permission turns location off and says so', async () => {
  const { store, g } = setup();
  await startGps(store, {});
  g.error(1);
  expect(store.get().gps).toMatchObject({ on: false, status: 'denied' });
});

test('the compass heading comes from the phone, iOS asking permission on the tap', async () => {
  const { store, win } = setup();
  const ask = vi.fn(async () => 'granted' as const);
  await startGps(store, { requestOrientation: ask });
  expect(ask).toHaveBeenCalled();
  win.dispatchEvent(Object.assign(new Event('deviceorientation'), { webkitCompassHeading: 237.4 }));
  expect(store.get().gps.heading).toBeCloseTo(237.4);
  win.dispatchEvent(Object.assign(new Event('deviceorientationabsolute'), { absolute: true, alpha: 90 }));
  expect(store.get().gps.heading).toBeCloseTo(270);
});

test('the watch pauses while the app is in the background', async () => {
  const { store, g, doc } = setup();
  await startGps(store, {});
  (doc as unknown as { visibilityState: string }).visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(g.spy.clearWatch).toHaveBeenCalled();
  (doc as unknown as { visibilityState: string }).visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  expect(g.spy.watchPosition).toHaveBeenCalledTimes(2);
});

test('the field notice key is the one the rail checks', () => {
  expect(FIELD_NOTICE_KEY).toBe('klidar.fieldNotice');
});
