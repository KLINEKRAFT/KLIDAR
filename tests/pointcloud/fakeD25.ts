// A stand-in for a USGS D25 tile (LAS 1.4, point format 6, one projection record) and for laz-perf's LASZip,
// so the tile reader can be tested without the wasm module or a real 20 MB file.
import type { LazModule } from '../../src/pointcloud/read';

export interface FakePoint { x: number; y: number; z: number; cls: number }

const HEADER = 375;
const VLR_HEAD = 54;
const RECORD = 30;

/** Points are in file units (feet), written with scale 0.01 and no offset. `wkt: null` leaves the projection record out. */
export function makeTile(wkt: string | null, points: FakePoint[]): Uint8Array {
  const body = wkt === null ? new Uint8Array(0) : new TextEncoder().encode(`${wkt}\0`);
  const vlrBytes = wkt === null ? 0 : VLR_HEAD + body.length;
  const offset = HEADER + vlrBytes;
  const buf = new Uint8Array(offset + points.length * RECORD);
  const v = new DataView(buf.buffer);
  buf.set(new TextEncoder().encode('LASF'), 0);
  v.setUint16(94, HEADER, true);
  v.setUint32(96, offset, true);
  v.setUint32(100, wkt === null ? 0 : 1, true);
  v.setUint8(104, 6 | 0x80);
  v.setUint16(105, RECORD, true);
  [0.01, 0.01, 0.01, 0, 0, 0].forEach((n, i) => v.setFloat64(131 + 8 * i, n, true));
  if (wkt !== null) {
    buf.set(new TextEncoder().encode('LASF_Projection'), HEADER + 2);
    v.setUint16(HEADER + 18, 2112, true);
    v.setUint16(HEADER + 20, body.length, true);
    buf.set(body, HEADER + VLR_HEAD);
  }
  points.forEach((p, i) => {
    const o = offset + i * RECORD;
    v.setInt32(o, Math.round(p.x * 100), true);
    v.setInt32(o + 4, Math.round(p.y * 100), true);
    v.setInt32(o + 8, Math.round(p.z * 100), true);
    v.setUint16(o + 12, 100 + (i % 100), true);
    v.setUint8(o + 16, p.cls);
  });
  return buf;
}

/** A decoder that hands back a fake tile's records in order, as laz-perf would after decompressing. */
export function fakeLaz(): LazModule & { open: number } {
  const heap = new Uint8Array(4 << 20);
  let next = 8;
  let file = { at: 0, n: 0, len: 0, start: 0 };
  const out = {
    open: 0,
    HEAPU8: heap,
    _malloc: (n: number) => { const p = next; next += n + 8; return p; },
    _free: () => {},
    LASZip: class {
      open(p: number, n: number) {
        const v = new DataView(heap.buffer, p, n);
        const len = v.getUint16(105, true), offset = v.getUint32(96, true);
        file = { at: 0, n: (n - offset) / len, len, start: p + offset };
        out.open++;
      }
      getCount() { return file.n; }
      getPoint(dest: number) { heap.copyWithin(dest, file.start + file.at * file.len, file.start + (file.at + 1) * file.len); file.at++; }
      delete() {}
    },
  };
  return out as unknown as LazModule & { open: number };
}
