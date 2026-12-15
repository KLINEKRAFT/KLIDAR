/// <reference lib="webworker" />
// Point-cloud worker: fetches and decodes 3DEP LAZ tiles off the main thread.
import createLazPerf from 'laz-perf/lib/worker/laz-perf.js';
import wasmUrl from 'laz-perf/lib/worker/laz-perf.wasm?url';
import { FetchError, readPointsInBox, type LazModule } from './read';
import { POINTS_TIMEOUT_MS, timedFetch } from '../elevation/deadline';
import type { PointSet } from './types';

export type PointsIn = { lat: number; lng: number; datasets: { base: string; name: string; year: number }[]; sizeM?: number };
export type PointsOut =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; points: PointSet }
  | { type: 'error'; error: 'no-data' | 'offline' | 'unavailable' };

/** Fewer points than this means the dataset footprint was loose; try the next one. */
const MIN_POINTS = 1000;

let lazPerf: Promise<LazModule> | null = null;
const post = (m: PointsOut, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<PointsIn>) => {
  const { lat, lng, datasets, sizeM } = e.data;
  try {
    lazPerf ??= createLazPerf({ locateFile: () => wasmUrl }) as unknown as Promise<LazModule>;
    const lp = await lazPerf;
    for (const d of datasets) {
      const p = await readPointsInBox(d.base, lat, lng, lp, { sizeM, fetcher: timedFetch(POINTS_TIMEOUT_MS), onProgress: (done, total) => post({ type: 'progress', done, total }) });
      if (p.n < MIN_POINTS) continue;
      p.dataset = d.name;
      p.year = d.year;
      post({ type: 'done', points: p }, [p.x.buffer, p.y.buffer, p.z.buffer, p.intensity.buffer, p.cls.buffer]);
      return;
    }
    post({ type: 'error', error: 'no-data' });
  } catch (err) {
    post({ type: 'error', error: err instanceof FetchError ? 'offline' : 'unavailable' });
  }
};
