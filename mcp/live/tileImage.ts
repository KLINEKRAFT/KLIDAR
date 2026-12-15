// A finished tile's saved hillshade as a small grey PNG, for the live page.
import type { JobManager } from '../jobs.js';
import { encodePng, pasteGray, raster } from '../png.js';

/** Most tile images kept in memory; the oldest goes first. */
const MAX_CACHED = 2000;

// One cache per JobManager, since job ids are only unique within one folder.
const caches = new WeakMap<JobManager, Map<string, Uint8Array>>();

/** The tile's overview as a grey RGB PNG, or null when there is no overview (no lidar, or not finished). Never throws. */
export function tilePng(jobs: JobManager, jobId: string, idx: number): Uint8Array | null {
  let cache = caches.get(jobs);
  if (!cache) caches.set(jobs, (cache = new Map()));
  const key = `${jobId}\n${idx}`;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const o = jobs.overview(jobId, idx);
    if (!o || o.w < 1 || o.h < 1 || o.gray.length < o.w * o.h) return null;
    const r = raster(o.w, o.h);
    pasteGray(r, o.gray, o.w, o.h, 0, 0);
    const png = encodePng(r);
    cache.set(key, png);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
    return png;
  } catch (err) {
    console.error('live tile image failed:', err instanceof Error ? err.message : err);
    return null;
  }
}
