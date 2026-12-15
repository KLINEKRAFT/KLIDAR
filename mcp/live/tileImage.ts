// A finished tile's saved hillshade as a small grey PNG, for the live page.
import { toUtm } from '../../src/geo/utm.js';
import type { HuntTile } from '../../src/hunt/tiles.js';
import { tilesOf, type JobManager, type TileOverview } from '../jobs.js';
import { encodePng, raster, type Raster } from '../png.js';

/** Longest side of a tile image, in pixels. A tile is drawn at most a few hundred pixels wide, so more is wasted. */
export const TILE_PX = 160;
/** Most tile images kept in memory, and most bytes; the oldest goes first. At about 10 to 40 KB an image the count binds first. */
const MAX_CACHED = 2000;
const MAX_CACHED_BYTES = 64 * 1024 * 1024;

interface Cache { images: Map<string, Uint8Array>; bytes: number; tiles: Map<string, Map<number, HuntTile>> }

// One cache per JobManager, since job ids are only unique within one folder.
const caches = new WeakMap<JobManager, Cache>();

/** A job's tiles by index, worked out once per job. */
function tileOf(jobs: JobManager, cache: Cache, jobId: string, idx: number): HuntTile | undefined {
  let byIdx = cache.tiles.get(jobId);
  if (!byIdx) {
    const job = jobs.get(jobId);
    if (!job) return undefined;
    byIdx = new Map(tilesOf(job).map((t) => [t.idx, t]));
    cache.tiles.set(jobId, byIdx);
  }
  return byIdx.get(idx);
}

/**
 * The part of the overview under the tile core, at most maxSide pixels a side. The overview covers the scan window
 * (the core plus the overlap, on a UTM grid); the page draws the image into the core's rectangle, linear in longitude
 * and latitude. So each output pixel is placed by its share across the core, taken to UTM through the four core
 * corners (as composeOverview does), and given the mean of the overview cells under it, read from a summed-area
 * table so the cost is one pass over the overview however much it shrinks.
 */
export function coreRaster(o: TileOverview, core: HuntTile['core'], maxSide: number): Raster {
  const [cw, cs, ce, cn] = core;
  const z = o.win.zone;
  const c00 = toUtm(cw, cn, z), c10 = toUtm(ce, cn, z), c01 = toUtm(cw, cs, z), c11 = toUtm(ce, cs, z);
  const wM = (Math.hypot(c10[0] - c00[0], c10[1] - c00[1]) + Math.hypot(c11[0] - c01[0], c11[1] - c01[1])) / 2;
  const hM = (Math.hypot(c01[0] - c00[0], c01[1] - c00[1]) + Math.hypot(c11[0] - c10[0], c11[1] - c10[1])) / 2;
  // The core at the overview's own resolution, then scaled down to fit maxSide; the shape stays the core's.
  let W = Math.max(1, Math.round(wM / o.factor)), H = Math.max(1, Math.round(hM / o.factor));
  const f = Math.max(W, H) / maxSide;
  if (f > 1) { W = Math.max(1, Math.round(W / f)); H = Math.max(1, Math.round(H / f)); }

  const sw = o.w + 1;
  const sat = new Float64Array(sw * (o.h + 1));
  for (let row = 0; row < o.h; row++) {
    let line = 0;
    for (let col = 0; col < o.w; col++) {
      line += o.gray[row * o.w + col];
      sat[(row + 1) * sw + col + 1] = sat[row * sw + col + 1] + line;
    }
  }
  // Overview column and row (as fractions) at a share (u across, v down) of the core.
  const at = (u: number, v: number): [number, number] => {
    const ux = (1 - u) * (1 - v) * c00[0] + u * (1 - v) * c10[0] + (1 - u) * v * c01[0] + u * v * c11[0];
    const uy = (1 - u) * (1 - v) * c00[1] + u * (1 - v) * c10[1] + (1 - u) * v * c01[1] + u * v * c11[1];
    return [(ux - o.win.x0) / o.factor, (o.win.y0 - uy) / o.factor];
  };
  // Clamped: a core corner can sit a fraction of a cell past the window's edge.
  const clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, v));

  const out = raster(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [ca, ra] = at(x / W, y / H), [cb, rb] = at((x + 1) / W, (y + 1) / H);
    const c0 = clamp(Math.round(Math.min(ca, cb)), o.w), r0 = clamp(Math.round(Math.min(ra, rb)), o.h);
    const c1 = Math.max(c0 + 1, Math.min(o.w, Math.round(Math.max(ca, cb))));
    const r1 = Math.max(r0 + 1, Math.min(o.h, Math.round(Math.max(ra, rb))));
    const sum = sat[r1 * sw + c1] - sat[r0 * sw + c1] - sat[r1 * sw + c0] + sat[r0 * sw + c0];
    const g = Math.round(sum / ((c1 - c0) * (r1 - r0))), i = (y * W + x) * 3;
    out.rgb[i] = g; out.rgb[i + 1] = g; out.rgb[i + 2] = g;
  }
  return out;
}

/** The tile's hillshade under its core, at most TILE_PX a side, as a grey RGB PNG; null when there is no overview (no lidar, or not finished). Never throws. */
export function tilePng(jobs: JobManager, jobId: string, idx: number): Uint8Array | null {
  let cache = caches.get(jobs);
  if (!cache) caches.set(jobs, (cache = { images: new Map(), bytes: 0, tiles: new Map() }));
  const key = `${jobId}\n${idx}`;
  const hit = cache.images.get(key);
  if (hit) return hit;
  try {
    const tile = tileOf(jobs, cache, jobId, idx);
    if (!tile) return null;
    const o = jobs.overview(jobId, idx);
    if (!o || o.w < 1 || o.h < 1 || o.gray.length < o.w * o.h || !(o.factor > 0)) return null;
    const png = encodePng(coreRaster(o, tile.core, TILE_PX));
    cache.images.set(key, png);
    cache.bytes += png.length;
    while (cache.images.size > MAX_CACHED || (cache.bytes > MAX_CACHED_BYTES && cache.images.size > 1)) {
      const [oldest, img] = cache.images.entries().next().value as [string, Uint8Array];
      cache.images.delete(oldest);
      cache.bytes -= img.length;
    }
    return png;
  } catch (err) {
    console.error('live tile image failed:', err instanceof Error ? err.message : err);
    return null;
  }
}
