// Read the points of USGS 2025 lidar (D25) tiles inside a box around a spot. Runs in the point-cloud worker;
// free of worker globals so it can be tested with a fake decoder. A tile is a plain LAZ file, not spatially
// range-readable, so each one is read whole, one at a time, and only the points in the box are kept.
import { crsFromWkt } from './crs';
import { TILE_FT, type D25Tile } from './d25Index';
import { keepEvery, readHeader, readRecord } from './ept';
import { BOX_M, MAX_POINTS, toPointSet, type LazModule } from './read';
import type { PointSet } from './types';

export const D25_DATASET = 'USGS_LPC_OK_ArkansasCacheLCimarron_D25';
export const D25_YEAR = 2025;

export class D25Error extends Error {}

const VLR_HEAD = 54;
const text = (b: Uint8Array, at: number, n: number) => new TextDecoder().decode(b.subarray(at, at + n)).replace(/\0.*$/s, '');

/** The projection text of a LAS file (record 2112 or 2111 of LASF_Projection), or null. Never throws. */
export function readLasWkt(buf: Uint8Array): string | null {
  if (buf.length < 107) return null;
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const count = v.getUint32(100, true);
  let p = v.getUint16(94, true);
  for (let i = 0; i < count && p + VLR_HEAD <= buf.length; i++) {
    const id = v.getUint16(p + 18, true), len = v.getUint16(p + 20, true);
    if (p + VLR_HEAD + len > buf.length) return null;
    if (text(buf, p + 2, 16) === 'LASF_Projection' && (id === 2112 || id === 2111)) return text(buf, p + VLR_HEAD, len).trim() || null;
    p += VLR_HEAD + len;
  }
  return null;
}

/** Share of a tile that the box covers, in file units. */
function overlap(t: D25Tile, box: { minX: number; minY: number; maxX: number; maxY: number }): number {
  const w = Math.max(0, Math.min(box.maxX, t.x + TILE_FT) - Math.max(box.minX, t.x));
  const h = Math.max(0, Math.min(box.maxY, t.y + TILE_FT) - Math.max(box.minY, t.y));
  return (w * h) / (TILE_FT * TILE_FT);
}

export async function readD25PointsInBox(
  tiles: D25Tile[], lat: number, lng: number, lp: LazModule,
  opts: { fetcher: (t: D25Tile) => Promise<Uint8Array>; sizeM?: number; cap?: number; retryMs?: number; onProgress?: (done: number, total: number) => void },
): Promise<PointSet> {
  const sizeM = opts.sizeM ?? BOX_M;
  const cap = opts.cap ?? MAX_POINTS;
  const xs: number[] = [], ys: number[] = [], zs: number[] = [], is: number[] = [], cs: number[] = [];
  let seen = 0, ground = 0;
  opts.onProgress?.(0, tiles.length);

  const load = async (t: D25Tile) => {
    try { return await opts.fetcher(t); } catch {
      await new Promise((r) => setTimeout(r, opts.retryMs ?? 400));
      return opts.fetcher(t);
    }
  };

  let done = 0;
  for (const t of tiles) {
    const buf = await load(t);
    const wkt = readLasWkt(buf);
    const crs = wkt ? crsFromWkt(wkt, [t.x, t.y]) : null;
    if (!crs) throw new D25Error('This tile has no usable coordinate system.');
    const u = crs.unitM;
    const [cx, cy] = crs.fromLngLat(lng, lat);
    const half = sizeM / 2 / u;
    const box = { minX: cx - half, minY: cy - half, maxX: cx + half, maxY: cy + half };
    const h = readHeader(new DataView(buf.buffer, buf.byteOffset, buf.byteLength));
    const fp = lp._malloc(buf.length), pp = lp._malloc(h.length);
    const z = new lp.LASZip();
    try {
      lp.HEAPU8.set(buf, fp);
      z.open(fp, buf.length);
      const n = z.getCount();
      // The tile reaches past the box, so thin by the share of its points that can fall inside; the stats below stay unthinned.
      const every = keepEvery(n * overlap(t, box), cap);
      let kept = 0;
      for (let i = 0; i < n; i++) {
        z.getPoint(pp);
        const r = readRecord(new DataView(lp.HEAPU8.buffer, pp, h.length), h);
        if (r.x < box.minX || r.x > box.maxX || r.y < box.minY || r.y > box.maxY) continue;
        seen++;
        if (r.cls === 2) ground++;
        if (kept++ % every) continue;
        xs.push((r.x - cx) * u); ys.push((r.y - cy) * u); zs.push(r.z * u); is.push(r.intensity); cs.push(r.cls);
      }
    } finally {
      z.delete(); lp._free(fp); lp._free(pp);
    }
    opts.onProgress?.(++done, tiles.length);
  }

  // An even pick of exactly `cap` points from the union of the tiles; a whole-number stride would throw away up to half.
  const total = xs.length;
  const pick = <T>(a: T[]): T[] => (total <= cap ? a : Array.from({ length: cap }, (_, i) => a[Math.floor((i * total) / cap)]));
  const set: PointSet = { ...toPointSet(pick(xs), pick(ys), pick(zs), pick(is), pick(cs)), boxM: sizeM };
  set.dataset = D25_DATASET;
  set.year = D25_YEAR;
  set.stats = { densityPerM2: seen / (sizeM * sizeM), groundShare: seen ? ground / seen : 0 };
  return set;
}
