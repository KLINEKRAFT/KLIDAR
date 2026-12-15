import type { PointResult } from './types';
import type { PointsIn, PointsOut } from './worker';

type Datasets = PointsIn['datasets'];

/** 3DEP point-cloud datasets covering a point, through the app's own server function. */
export async function datasetsAt(lat: number, lng: number, fetcher: typeof fetch = fetch): Promise<{ data: Datasets } | { error: 'offline' | 'unavailable' }> {
  // About 100 m is enough to pick a dataset; the box itself is cut on the phone.
  const r = (v: number) => Math.round(v * 1000) / 1000;
  let res: Response;
  try {
    res = await fetcher(`/api/pointclouds?lat=${r(lat)}&lng=${r(lng)}`);
  } catch {
    return { error: 'offline' };
  }
  // An answer that is an error, or not the list we expect, means the service is in trouble, not that the phone is offline.
  if (!res.ok) return { error: 'unavailable' };
  try {
    const datasets = ((await res.json()) as { datasets?: Datasets }).datasets;
    return Array.isArray(datasets) ? { data: datasets } : { error: 'unavailable' };
  } catch {
    return { error: 'unavailable' };
  }
}

const makeWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

/** Points in a box around the spot (150 m unless a size is given), read in a background worker. Never throws. */
export async function loadPoints(
  lat: number, lng: number, onProgress: (done: number, total: number) => void,
  deps: { datasets?: typeof datasetsAt; worker?: () => Worker; sizeM?: number } = {},
): Promise<PointResult> {
  const ds = await (deps.datasets ?? datasetsAt)(lat, lng);
  if ('error' in ds) return ds;
  if (!ds.data.length) return { error: 'no-data' };
  const w = (deps.worker ?? makeWorker)();
  return new Promise<PointResult>((resolve) => {
    const finish = (r: PointResult) => { w.terminate(); resolve(r); };
    w.onmessage = (e: MessageEvent<PointsOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.done, m.total);
      else if (m.type === 'done') finish({ data: m.points });
      else finish({ error: m.error });
    };
    w.onerror = () => finish({ error: 'unavailable' });
    w.postMessage({ lat, lng, datasets: ds.data, ...(deps.sizeM ? { sizeM: deps.sizeM } : {}) } satisfies PointsIn);
  });
}
