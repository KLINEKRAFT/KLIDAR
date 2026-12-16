/// <reference lib="webworker" />
// Point-cloud worker: fetches and decodes 3DEP LAZ tiles off the main thread.
import createLazPerf from 'laz-perf/lib/worker/laz-perf.js';
import wasmUrl from 'laz-perf/lib/worker/laz-perf.wasm?url';
import { FetchError, readPointsInBox, type LazModule } from './read';
import { fileSource, readCopc } from './copc';
import { readCopcPointsInBox, type CopcLaz } from './copcRead';
import { crsFromWkt } from './crs';
import { readD25PointsInBox } from './d25Read';
import type { D25Tile } from './d25Index';
import { D25_TIMEOUT_MS, POINTS_TIMEOUT_MS, timedFetch } from '../elevation/deadline';
import type { PointSet } from './types';
import { terrainOf } from './terrain';

export type PointsIn = { lat: number; lng: number; datasets: { base: string; name: string; year: number }[]; sizeM?: number };
/** The user's own COPC file, read in place from the File. Tells itself apart from PointsIn by `kind`. */
export type OwnPointsIn = { kind: 'file'; file: File; wkt: string; name: string; lat: number; lng: number };
/** Tiles of the USGS 2025 lidar, read whole through the app's own relay with the user's sign-in token. */
export type D25PointsIn = { kind: 'd25'; tiles: D25Tile[]; lat: number; lng: number; token: string; sizeM?: number };
export type PointsOut =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; points: PointSet }
  | { type: 'error'; error: 'no-data' | 'offline' | 'unavailable' };

/** Fewer points than this means the dataset footprint was loose; try the next one. */
const MIN_POINTS = 1000;

let lazPerf: Promise<LazModule> | null = null;
const post = (m: PointsOut, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

/** Work out the ground under the points here, off the main thread, then hand every buffer over without a copy. */
const finish = (p: PointSet) => {
  p.terrain = terrainOf(p);
  const t = p.terrain;
  post({ type: 'done', points: p }, [p.x.buffer, p.y.buffer, p.z.buffer, p.intensity.buffer, p.cls.buffer, t.hag.buffer, t.relief.buffer, t.ground.buffer]);
};

async function readOwn(m: OwnPointsIn, lp: LazModule) {
  const src = fileSource(m.file);
  const file = await readCopc(src);
  const crs = crsFromWkt(m.wkt, [file.center[0], file.center[1]]);
  if (!crs) throw new Error('unknown-crs');
  const p = await readCopcPointsInBox(src, file, crs, m.lat, m.lng, lp as unknown as CopcLaz, { onProgress: (done, total) => post({ type: 'progress', done, total }) });
  p.dataset = m.name;
  return p;
}

/** One whole tile from the relay. A refused or failed answer is a plain Error; no answer at all is a FetchError. */
async function getTile(t: D25Tile, token: string): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await timedFetch(D25_TIMEOUT_MS)(`/api/d25-tile?block=${t.block}&x=${t.x}&y=${t.y}`, { headers: { authorization: `Bearer ${token}` } });
  } catch { throw new FetchError('offline'); }
  if (!res.ok) throw new Error(`tile ${res.status}`);
  try { return new Uint8Array(await res.arrayBuffer()); } catch { throw new FetchError('offline'); }
}

self.onmessage = async (e: MessageEvent<PointsIn | OwnPointsIn | D25PointsIn>) => {
  try {
    lazPerf ??= createLazPerf({ locateFile: () => wasmUrl }) as unknown as Promise<LazModule>;
    const lp = await lazPerf;
    if ('kind' in e.data && e.data.kind === 'd25') {
      const { tiles, lat, lng, token, sizeM } = e.data;
      const p = await readD25PointsInBox(tiles, lat, lng, lp, { sizeM, fetcher: (t) => getTile(t, token), onProgress: (done, total) => post({ type: 'progress', done, total }) });
      finish(p);
      return;
    }
    if ('kind' in e.data) {
      const p = await readOwn(e.data, lp);
      finish(p);
      return;
    }
    const { lat, lng, datasets, sizeM } = e.data;
    for (const d of datasets) {
      const p = await readPointsInBox(d.base, lat, lng, lp, { sizeM, fetcher: timedFetch(POINTS_TIMEOUT_MS), onProgress: (done, total) => post({ type: 'progress', done, total }) });
      if (p.n < MIN_POINTS) continue;
      p.dataset = d.name;
      p.year = d.year;
      finish(p);
      return;
    }
    post({ type: 'error', error: 'no-data' });
  } catch (err) {
    post({ type: 'error', error: err instanceof FetchError ? 'offline' : 'unavailable' });
  }
};
