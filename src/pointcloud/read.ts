// Fetch and decode the 3DEP points in a box. Runs in the point-cloud worker; kept free of
// worker globals so it can be tested with a fake decoder.
import { collectNodes, groundBox, keepEvery, readHeader, readRecord, type Ept } from './ept';
import type { PointSet } from './types';

/** The parts of the laz-perf module this uses. */
export interface LazModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  LASZip: new () => { open(p: number, n: number): void; getCount(): number; getPoint(p: number): void; delete(): void };
}

/** Ground size of the box around a spot, metres. */
export const BOX_M = 150;
/** Ground around a known site, as a multiple of its size. */
export const BOX_MARGIN = 1.6;
/** Largest box the 3D view reads, metres. */
export const BOX_MAX_M = 600;
/** Box side for a site of this size: the usual box when there is no size, otherwise the size with room around it. */
export function boxSizeFor(sizeM?: number | null): number {
  if (!sizeM || sizeM <= 0) return BOX_M;
  return Math.min(BOX_MAX_M, Math.max(BOX_M, Math.round(sizeM * BOX_MARGIN)));
}
/** Most points sent to the phone's GPU. */
export const MAX_POINTS = 600_000;
const PARALLEL = 6;

export class FetchError extends Error {}

async function getJson<T>(fetcher: typeof fetch, url: string): Promise<T> {
  let res: Response;
  try { res = await fetcher(url); } catch { throw new FetchError('offline'); }
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  try { return (await res.json()) as T; } catch { throw new FetchError('offline'); }
}

async function getBytes(fetcher: typeof fetch, url: string): Promise<Uint8Array> {
  let res: Response;
  try { res = await fetcher(url); } catch { throw new FetchError('offline'); }
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  try { return new Uint8Array(await res.arrayBuffer()); } catch { throw new FetchError('offline'); }
}

/** Read every point of one EPT dataset inside a box around the spot. */
export async function readPointsInBox(
  base: string, lat: number, lng: number, lp: LazModule,
  opts: {
    fetcher?: typeof fetch; sizeM?: number; cap?: number; retryMs?: number; onProgress?: (done: number, total: number) => void;
    /**
     * The cap the early thinning aims at, before the stored counts are known to be loose. Defaults to cap. A
     * reader that can hold more in memory than it keeps passes more, so a box whose tiles mostly lie outside it
     * is not thinned twice over; the result is still thinned to cap at the end.
     */
    strideCap?: number;
  } = {},
): Promise<PointSet> {
  const fetcher = opts.fetcher ?? fetch;
  const boxM = opts.sizeM ?? BOX_M;
  const box = groundBox(lng, lat, boxM);
  const ept = await getJson<Ept>(fetcher, `${base}/ept.json`);
  if (ept.dataType !== 'laszip') throw new Error(`unsupported ${ept.dataType}`);
  const nodes = await collectNodes(ept, k => getJson(fetcher, `${base}/ept-hierarchy/${k}.json`), box);
  const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;

  // Tiles reach past the box, so the stored count is an upper bound; thin by it to stay under the cap.
  const every = keepEvery(nodes.reduce((s, n) => s + n.count, 0) / 4, opts.strideCap ?? opts.cap ?? MAX_POINTS);
  const xs: number[] = [], ys: number[] = [], zs: number[] = [], is: number[] = [], cs: number[] = [];
  let seen = 0, done = 0;

  const decode = (buf: Uint8Array) => {
    const h = readHeader(new DataView(buf.buffer, buf.byteOffset, buf.byteLength));
    const fp = lp._malloc(buf.length), pp = lp._malloc(h.length);
    const z = new lp.LASZip();
    try {
      lp.HEAPU8.set(buf, fp);
      z.open(fp, buf.length);
      const n = z.getCount();
      for (let i = 0; i < n; i++) {
        z.getPoint(pp);
        const r = readRecord(new DataView(lp.HEAPU8.buffer, pp, h.length), h);
        if (r.x < box.minX || r.x > box.maxX || r.y < box.minY || r.y > box.maxY) continue;
        if (seen++ % every) continue;
        xs.push((r.x - cx) * box.scale); ys.push((r.y - cy) * box.scale); zs.push(r.z); is.push(r.intensity); cs.push(r.cls);
      }
    } finally {
      z.delete(); lp._free(fp); lp._free(pp);
    }
  };

  // A file that cannot be fetched is tried once more, then left out: one bad file should not cost the view.
  const queue = [...nodes];
  let failed = 0;
  let lastError: unknown = null;
  const worker = async () => {
    for (let n = queue.shift(); n; n = queue.shift()) {
      const url = `${base}/ept-data/${n.key}.laz`;
      try {
        decode(await getBytes(fetcher, url).catch(async () => {
          await new Promise((r) => setTimeout(r, opts.retryMs ?? 400));
          return getBytes(fetcher, url);
        }));
      } catch (e) {
        failed++;
        lastError = e;
      }
      opts.onProgress?.(++done, nodes.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, nodes.length) }, worker));
  if (nodes.length && failed === nodes.length) throw lastError;
  // The count guess above is rough, and runs low in a big box where more of each tile is inside it: cut what was
  // kept to the cap, keeping the ground.
  capKeepingGround([xs, ys, zs, is, cs], opts.cap ?? MAX_POINTS);
  return { ...toPointSet(xs, ys, zs, is, cs), boxM };
}

/**
 * Cut columns of points (x, y, z, intensity, class last) down to `cap` in place. Ground (class 2) goes last: the
 * other points are thinned first, as the 3D views can hide them and the ground is what is being read. Each kept
 * group is an even pick across what was read.
 */
export function capKeepingGround(cols: number[][], cap: number): void {
  const cs = cols[cols.length - 1], n = cs.length;
  if (n <= cap) return;
  let ground = 0;
  for (let i = 0; i < n; i++) if (cs[i] === 2) ground++;
  const keepG = Math.min(ground, cap), keepO = cap - keepG, others = n - ground;
  const keep = new Uint8Array(n);
  let g = 0, o = 0;
  for (let i = 0; i < n; i++) {
    if (cs[i] === 2) { if (Math.floor((g * keepG) / ground) !== Math.floor(((g + 1) * keepG) / ground)) keep[i] = 1; g++; }
    else { if (Math.floor((o * keepO) / others) !== Math.floor(((o + 1) * keepO) / others)) keep[i] = 1; o++; }
  }
  for (const a of cols) { let k = 0; for (let i = 0; i < n; i++) if (keep[i]) a[k++] = a[i]; a.length = k; }
}

export function toPointSet(xs: number[], ys: number[], zs: number[], is: number[], cs: number[]): Omit<PointSet, 'boxM'> {
  const z = Float32Array.from(zs);
  // Elevation range without noise classes, so a stray bird or pit does not flatten the ramp.
  const clean = zs.filter((_, i) => cs[i] !== 7 && cs[i] !== 18).sort((a, b) => a - b);
  const pick = (arr: number[], q: number) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(q * arr.length))] : 0);
  const sortedI = [...is].sort((a, b) => a - b);
  return {
    n: z.length, x: Float32Array.from(xs), y: Float32Array.from(ys), z,
    intensity: Uint16Array.from(is), cls: Uint8Array.from(cs),
    zMin: pick(clean, 0.005), zMax: pick(clean, 0.995), iMax: pick(sortedI, 0.98) || 1,
    dataset: '', year: 0,
  };
}
