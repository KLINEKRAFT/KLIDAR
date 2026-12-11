// Field mode location: the phone's GPS and compass while location is on.
// The position lives only in the store (memory); it is never saved or sent anywhere.
import type { AppState, GpsState, Store } from '../state/store';

export const FIELD_NOTICE_KEY = 'klidar.fieldNotice';
const OFF: GpsState = { on: false, status: 'off', fix: null, heading: null };

export interface GpsDeps { geo?: Geolocation; win?: Window; doc?: Document }

type OrientationEvt = Event & { webkitCompassHeading?: number; absolute?: boolean; alpha?: number | null };

/** Ask for the compass on iOS (needs a tap); elsewhere it needs no permission. */
const defaultOrientation = async (): Promise<string> => {
  const D = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
  return D?.requestPermission ? D.requestPermission().catch(() => 'denied') : 'granted';
};

/** Turn location on. Call from a tap so iOS can ask for the compass. */
export async function startGps(store: Store<AppState>, opts: { requestOrientation?: () => Promise<string> } = {}): Promise<void> {
  await (opts.requestOrientation ?? defaultOrientation)();
  store.set({ gps: { ...OFF, on: true, status: 'locating' } });
}

export const stopGps = (store: Store<AppState>) => store.set({ gps: OFF });

export function mountGps(store: Store<AppState>, deps: GpsDeps = {}): void {
  const geo = deps.geo ?? (typeof navigator !== 'undefined' ? navigator.geolocation : undefined);
  const win = deps.win ?? window;
  const doc = deps.doc ?? document;
  let watch: number | null = null;

  const onFix = (p: GeolocationPosition) => {
    if (!store.get().gps.on) return;
    store.set({ gps: { ...store.get().gps, status: 'ok', fix: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } } });
  };
  const onError = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) store.set({ gps: { ...OFF, status: 'denied' } });
    else if (store.get().gps.on) store.set({ gps: { ...store.get().gps, status: 'unavailable' } });
  };
  const onTurn = (e: Event) => {
    const o = e as OrientationEvt;
    let h: number | null = null;
    if (typeof o.webkitCompassHeading === 'number') h = o.webkitCompassHeading;
    else if (o.absolute && typeof o.alpha === 'number') h = (360 - o.alpha) % 360;
    if (h === null) return;
    const g = store.get().gps;
    if (!g.on || (g.heading !== null && Math.abs(((h - g.heading + 540) % 360) - 180) < 2)) return;
    store.set({ gps: { ...g, heading: h } });
  };

  const begin = () => {
    if (watch !== null || !geo) return;
    watch = geo.watchPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    win.addEventListener('deviceorientation', onTurn);
    win.addEventListener('deviceorientationabsolute', onTurn);
  };
  const end = () => {
    if (watch !== null && geo) geo.clearWatch(watch);
    watch = null;
    win.removeEventListener('deviceorientation', onTurn);
    win.removeEventListener('deviceorientationabsolute', onTurn);
  };

  doc.addEventListener('visibilitychange', () => {
    if (!store.get().gps.on) return;
    if (doc.visibilityState === 'hidden') end(); else begin();
  });
  let was = false;
  store.subscribe((s) => {
    if (s.gps.on === was) return;
    was = s.gps.on;
    if (was) {
      if (!geo) { store.set({ gps: { ...OFF, status: 'unavailable' } }); return; }
      begin();
    } else end();
  });
}
