// Offline areas: the base-map tiles for a box, saved to Cache Storage on this phone.
// The service worker (public/sw.js) answers matching tile requests from these caches.
import type { Result } from '../data/knownSites';
import { canadaTileUrl, exportImageTileUrl } from '../map/terrain';
import { planZooms, tilesIn, tileUrl } from './tiles';
import { safeLocal } from '../state/storage';

export interface OfflineArea {
  id: string;
  name: string;
  bounds: [number, number, number, number];
  zMin: number;
  zMax: number;
  tiles: number;
  failed: number;
  bytes: number;
  savedAt: string;
}

export const AREAS_KEY = 'klidar.offlineAreas';
export const CACHE_PREFIX = 'klidar-area-';
export const cacheName = (id: string) => `${CACHE_PREFIX}${id}`;
const PARALLEL = 6;
/** NRCan HRDEM's footprint; its tiles are clear elsewhere, so they are only saved where they could show. */
const CANADA: [number, number, number, number] = [-141, 41.6, -52.6, 84];

const overlaps = (a: number[], b: number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** The base-map layers to save: the hillshade (relief and sky are computed from 1 m data and need a connection). */
export function templatesFor(b: [number, number, number, number]): string[] {
  const t = [exportImageTileUrl('hillshade')];
  if (overlaps(b, CANADA)) t.push(canadaTileUrl('hillshade'));
  return t;
}

export function listAreas(storage: Storage = safeLocal()): OfflineArea[] {
  try {
    const v = JSON.parse(storage.getItem(AREAS_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
/** Write the list. False when the phone refused it (storage full or blocked), checked by reading it back. */
function writeAreas(storage: Storage, a: OfflineArea[]): boolean {
  try {
    const text = JSON.stringify(a);
    storage.setItem(AREAS_KEY, text);
    return storage.getItem(AREAS_KEY) === text;
  } catch { return false; }
}

export interface SaveDeps {
  caches: CacheStorage;
  fetch: typeof fetch;
  storage: Storage;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
  id?: string;
  now?: () => string;
}

/** Save an area's tiles. Errors: 'too-big' (zoom in), 'cancelled', 'storage' (the phone refused the space). */
export async function saveArea(req: { name: string; bounds: [number, number, number, number]; zoom: number }, deps: SaveDeps): Promise<Result<OfflineArea>> {
  const plan = planZooms(req.bounds, req.zoom);
  if (!plan.count) return { error: 'too-big' };
  const urls: string[] = [];
  for (const t of templatesFor(req.bounds)) {
    for (let z = plan.zMin; z <= plan.zMax; z++) for (const p of tilesIn(req.bounds, z)) urls.push(tileUrl(t, p.x, p.y, p.z));
  }
  const id = deps.id ?? Math.random().toString(36).slice(2, 10);
  const name = cacheName(id);
  let cache: Cache;
  try { cache = await deps.caches.open(name); } catch { return { error: 'storage' }; }
  let done = 0, failed = 0, bytes = 0, next = 0, storageFull = false;
  const lane = async () => {
    while (next < urls.length && !deps.signal?.aborted && !storageFull) {
      const url = urls[next++];
      try {
        const res = await deps.fetch(url, { signal: deps.signal });
        if (!res.ok) throw new Error(String(res.status));
        const buf = await res.arrayBuffer();
        try {
          await cache.put(url, new Response(buf, { headers: { 'content-type': res.headers.get('content-type') ?? 'image/png' } }));
        } catch { storageFull = true; break; }
        bytes += buf.byteLength;
      } catch { if (!deps.signal?.aborted) failed++; }
      done++;
      deps.onProgress?.(done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, lane));
  if (deps.signal?.aborted || storageFull) {
    await deps.caches.delete(name);
    return { error: storageFull ? 'storage' : 'cancelled' };
  }
  const area: OfflineArea = {
    id, name: req.name.trim().slice(0, 60) || 'Offline area', bounds: req.bounds, zMin: plan.zMin, zMax: plan.zMax,
    tiles: urls.length - failed, failed, bytes, savedAt: deps.now?.() ?? new Date().toISOString(),
  };
  // An area that cannot be listed could never be found or deleted again, so its tiles are not kept.
  if (!writeAreas(deps.storage, [...listAreas(deps.storage).filter((a) => a.id !== id), area])) {
    await deps.caches.delete(name).catch(() => false);
    return { error: 'storage' };
  }
  return { data: area };
}

export async function deleteArea(id: string, deps: { caches: CacheStorage; storage: Storage }): Promise<void> {
  await deps.caches.delete(cacheName(id)).catch(() => false);
  writeAreas(deps.storage, listAreas(deps.storage).filter((a) => a.id !== id));
}
