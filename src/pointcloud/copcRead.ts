// Read the points of a COPC file inside a box around a spot. Runs in the point-cloud worker; free of worker
// globals so it can be tested with a fake decoder. Nothing leaves the device: the bytes come from a ByteSource.
import { collectCopcNodes, CopcError, type ByteSource, type CopcFile } from './copc';
import type { Crs } from './crs';
import { keepEvery, readRecord, type LasHeader } from './ept';
import { BOX_M, MAX_POINTS, toPointSet } from './read';
import type { PointSet } from './types';

/** The parts of the laz-perf module this uses. */
export interface CopcLaz {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  ChunkDecoder: new () => { open(format: number, length: number, p: number): void; getPoint(p: number): void; delete(): void };
}

const PARALLEL = 6;

export async function readCopcPointsInBox(
  src: ByteSource, file: CopcFile, crs: Crs, lat: number, lng: number, lp: CopcLaz,
  opts: { sizeM?: number; cap?: number; retryMs?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<PointSet> {
  const sizeM = opts.sizeM ?? BOX_M;
  const cap = opts.cap ?? MAX_POINTS;
  const u = crs.unitM;
  const [cx, cy] = crs.fromLngLat(lng, lat);
  const half = sizeM / 2 / u;
  const box = { minX: cx - half, minY: cy - half, maxX: cx + half, maxY: cy + half };
  const nodes = await collectCopcNodes(src, file, box);
  const h: LasHeader = { format: file.format, length: file.recordLength, scale: file.scale, offset: file.offset };

  // Nodes reach past the box, so the stored count is an upper bound; thin by it, then trim to the cap at the end.
  const every = keepEvery(nodes.reduce((s, n) => s + n.count, 0) / 4, cap);
  const xs: number[] = [], ys: number[] = [], zs: number[] = [], is: number[] = [], cs: number[] = [];
  let seen = 0, ground = 0, done = 0;

  const decode = (buf: Uint8Array, count: number) => {
    const cp = lp._malloc(buf.length), pp = lp._malloc(h.length);
    const d = new lp.ChunkDecoder();
    try {
      lp.HEAPU8.set(buf, cp);
      d.open(h.format, h.length, cp);
      for (let i = 0; i < count; i++) {
        d.getPoint(pp);
        const r = readRecord(new DataView(lp.HEAPU8.buffer, pp, h.length), h);
        if (r.x < box.minX || r.x > box.maxX || r.y < box.minY || r.y > box.maxY) continue;
        if (r.cls === 2) ground++;
        if (seen++ % every) continue;
        xs.push((r.x - cx) * u); ys.push((r.y - cy) * u); zs.push(r.z * u); is.push(r.intensity); cs.push(r.cls);
      }
    } finally {
      d.delete(); lp._free(cp); lp._free(pp);
    }
  };

  const load = async (offset: number, size: number) => {
    const b = await src.read(offset, offset + size);
    if (b.length < size) throw new CopcError('unreadable', 'The file is cut short.');
    return b;
  };

  // A node that cannot be read is tried once more, then left out: one bad node should not cost the view.
  const queue = [...nodes];
  let failed = 0;
  let lastError: unknown = null;
  const worker = async () => {
    for (let n = queue.shift(); n; n = queue.shift()) {
      try {
        const buf = await load(n.offset, n.size).catch(async () => {
          await new Promise((r) => setTimeout(r, opts.retryMs ?? 400));
          return load(n.offset, n.size);
        });
        decode(buf, n.count);
      } catch (e) {
        failed++;
        lastError = e;
      }
      opts.onProgress?.(++done, nodes.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, nodes.length) }, worker));
  if (nodes.length && failed === nodes.length) {
    throw lastError instanceof CopcError ? lastError : new CopcError('unreadable', 'Could not read the file.');
  }

  // The estimate above can leave a few more than the cap; a plain stride brings it under.
  const k = xs.length > cap ? Math.ceil(xs.length / cap) : 1;
  const pick = <T>(a: T[]) => (k === 1 ? a : a.filter((_, i) => i % k === 0));
  const set: PointSet = { ...toPointSet(pick(xs), pick(ys), pick(zs), pick(is), pick(cs)), boxM: sizeM };
  set.stats = { densityPerM2: seen / (sizeM * sizeM), groundShare: seen ? ground / seen : 0 };
  return set;
}
