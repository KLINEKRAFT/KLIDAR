// The user's own point cloud: look at a picked file, and keep the File itself in this module. The File never
// goes into the store (not serializable) or anywhere off the device.
import { CopcError, fileSource, readCopc, type ByteSource } from './copc';
import type { AppState, Store } from '../state/store';
import { crsFromWkt } from './crs';

export interface OwnCloud {
  name: string;
  /** West, south, east, north in degrees. */
  bounds: [number, number, number, number];
  points: number;
  wkt: string;
}

export type OwnError = 'not-copc' | 'unknown-crs' | 'unreadable';

/** Read the header only. Never throws. */
export async function inspectOwnFile(src: ByteSource, name: string): Promise<{ data: OwnCloud } | { error: OwnError }> {
  try {
    const f = await readCopc(src);
    const crs = f.wkt ? crsFromWkt(f.wkt, [f.center[0], f.center[1]]) : null;
    if (!f.wkt || !crs) return { error: 'unknown-crs' };
    const corners = [[f.min[0], f.min[1]], [f.min[0], f.max[1]], [f.max[0], f.min[1]], [f.max[0], f.max[1]]].map(([x, y]) => crs.toLngLat(x, y));
    const lngs = corners.map(c => c[0]);
    const lats = corners.map(c => c[1]);
    if (![...lngs, ...lats].every(Number.isFinite)) return { error: 'unknown-crs' };
    return {
      data: { name, bounds: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], points: f.pointCount, wkt: f.wkt },
    };
  } catch (e) {
    return { error: e instanceof CopcError ? e.code : 'unreadable' };
  }
}

let held: File | null = null;
export const setOwnFile = (f: File | null): void => { held = f; };
export const getOwnFile = (): File | null => held;

/** What the person reads when a picked file is refused. */
export const OWN_ERROR_TEXT: Record<OwnError, string> = {
  'not-copc': 'This is not a COPC file. Plain LAS and LAZ files come in a later version.',
  'unknown-crs': "KLIDAR cannot read this file's coordinate system.",
  unreadable: 'Could not read this file.',
};

/** Use a picked file. A cancelled picker (null) changes nothing; a refused file leaves the old one in place. */
export async function adoptOwnFile(store: Store<AppState>, file: File | null): Promise<OwnError | null> {
  if (!file) return null;
  const r = await inspectOwnFile(fileSource(file), file.name);
  if ('error' in r) return r.error;
  setOwnFile(file);
  store.set({ ownCloud: r.data });
  return null;
}

export function removeOwnFile(store: Store<AppState>): void {
  setOwnFile(null);
  store.set({ ownCloud: null });
}
