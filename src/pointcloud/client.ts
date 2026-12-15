import type { PointResult } from './types';
import type { OwnCloud } from './ownFile';
import { d25TilesFor } from './d25';
import { getClient } from '../data/supabase';
import type { D25PointsIn, OwnPointsIn, PointsIn, PointsOut } from './worker';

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
  deps: { datasets?: typeof datasetsAt; worker?: () => Worker; sizeM?: number; signal?: AbortSignal } = {},
): Promise<PointResult> {
  const ds = await (deps.datasets ?? datasetsAt)(lat, lng);
  if ('error' in ds) return ds;
  if (!ds.data.length) return { error: 'no-data' };
  return ask(deps.worker ?? makeWorker, { lat, lng, datasets: ds.data, ...(deps.sizeM ? { sizeM: deps.sizeM } : {}) } satisfies PointsIn, onProgress, deps.signal);
}

/**
 * Start a worker, post one message, relay its progress, resolve with its answer, then stop it. An aborted
 * signal stops the worker at once and answers unavailable; one that is already aborted starts nothing.
 */
function ask(make: () => Worker, message: PointsIn | OwnPointsIn | D25PointsIn, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<PointResult> {
  return new Promise<PointResult>((resolve) => {
    if (signal?.aborted) return resolve({ error: 'unavailable' });
    const w = make();
    let settled = false;
    const onAbort = () => finish({ error: 'unavailable' });
    const finish = (r: PointResult) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      w.terminate();
      resolve(r);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    w.onmessage = (e: MessageEvent<PointsOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.done, m.total);
      else if (m.type === 'done') finish(m.points.n < 1 ? { error: 'no-data' } : { data: m.points });
      else finish({ error: m.error });
    };
    w.onerror = () => finish({ error: 'unavailable' });
    w.postMessage(message);
  });
}

/** Points from the user's own COPC file in a 150 m box around the spot, read in a background worker. Never throws. */
export function loadOwnPoints(
  file: File, own: OwnCloud, lat: number, lng: number, onProgress: (done: number, total: number) => void,
  deps: { worker?: () => Worker; signal?: AbortSignal } = {},
): Promise<PointResult> {
  return ask(deps.worker ?? makeWorker, { kind: 'file', file, wkt: own.wkt, name: own.name, lat, lng }, onProgress, deps.signal);
}

/** The signed-in user's access token, or null. The 2025 lidar relay only answers a signed-in phone. */
async function accessToken(): Promise<string | null> {
  try {
    const { data } = (await getClient()?.auth.getSession()) ?? { data: null };
    return data?.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/** Points from the USGS 2025 lidar tiles around the spot, read in a background worker. Never throws. */
export async function loadD25Points(
  lat: number, lng: number, onProgress: (done: number, total: number) => void,
  deps: { tiles?: typeof d25TilesFor; token?: () => Promise<string | null>; worker?: () => Worker; sizeM?: number; signal?: AbortSignal } = {},
): Promise<PointResult> {
  const tiles = (deps.tiles ?? d25TilesFor)(lat, lng, deps.sizeM);
  if (!tiles.length) return { error: 'no-data' };
  const token = await (deps.token ?? accessToken)();
  if (!token) return { error: 'unavailable' };
  return ask(deps.worker ?? makeWorker, { kind: 'd25', tiles, lat, lng, token, ...(deps.sizeM ? { sizeM: deps.sizeM } : {}) } satisfies D25PointsIn, onProgress, deps.signal);
}
