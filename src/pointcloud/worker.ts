/// <reference lib="webworker" />
// Point-cloud worker: fetches and decodes 3DEP LAZ tiles off the main thread.
import createLazPerf from 'laz-perf/lib/worker/laz-perf.js';
import wasmUrl from 'laz-perf/lib/worker/laz-perf.wasm?url';
import { FetchError, readPointsInBox, type LazModule } from './read';
import { fileSource, readCopc } from './copc';
import { readCopcPointsInBox, type CopcLaz } from './copcRead';
import { crsFromWkt } from './crs';
import { POINTS_TIMEOUT_MS, timedFetch } from '../elevation/deadline';
import type { PointSet } from './types';

export type PointsIn = { lat: number; lng: number; datasets: { base: string; name: string; year: number }[]; sizeM?: number };
/** The user's own COPC file, read in place from the File. Tells itself apart from PointsIn by `kind`. */
export type OwnPointsIn = { kind: 'file'; file: File; wkt: string; name: string; lat: number; lng: number };
export type PointsOut =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; points: PointSet }
  | { type: 'error'; error: 'no-data' | 'offline' | 'unavailable' };

/** Fewer points than this means the dataset footprint was loose; try the next one. */
const MIN_POINTS = 1000;

let lazPerf: Promise<LazModule> | null = null;
const post = (m: PointsOut, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

const transferable = (p: PointSet) => [p.x.buffer, p.y.buffer, p.z.buffer, p.intensity.buffer, p.cls.buffer];

async function readOwn(m: OwnPointsIn, lp: LazModule) {
  const src = fileSource(m.file);
  const file = await readCopc(src);
  const crs = crsFromWkt(m.wkt, [file.center[0], file.center[1]]);
  if (!crs) throw new Error('unknown-crs');
  const p = await readCopcPointsInBox(src, file, crs, m.lat, m.lng, lp as unknown as CopcLaz, { onProgress: (done, total) => post({ type: 'progress', done, total }) });
  p.dataset = m.name;
  return p;
}

self.onmessage = async (e: MessageEvent<PointsIn | OwnPointsIn>) => {
  try {
    lazPerf ??= createLazPerf({ locateFile: () => wasmUrl }) as unknown as Promise<LazModule>;
    const lp = await lazPerf;
    if ('kind' in e.data) {
      const p = await readOwn(e.data, lp);
      post({ type: 'done', points: p }, transferable(p));
      return;
    }
    const { lat, lng, datasets, sizeM } = e.data;
    for (const d of datasets) {
      const p = await readPointsInBox(d.base, lat, lng, lp, { sizeM, fetcher: timedFetch(POINTS_TIMEOUT_MS), onProgress: (done, total) => post({ type: 'progress', done, total }) });
      if (p.n < MIN_POINTS) continue;
      p.dataset = d.name;
      p.year = d.year;
      post({ type: 'done', points: p }, transferable(p));
      return;
    }
    post({ type: 'error', error: 'no-data' });
  } catch (err) {
    post({ type: 'error', error: err instanceof FetchError ? 'offline' : 'unavailable' });
  }
};
