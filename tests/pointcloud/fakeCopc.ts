// A synthetic COPC file for tests: LAS 1.4 header, copc VLR, optional WKT VLR, hierarchy page(s) and raw point
// records as node "chunks" (the fake decoder in the copcRead tests reads them as-is). Never real data.
import type { ByteSource } from '../../src/pointcloud/copc';

export interface FakeNode { key: string; points: [x: number, y: number, z: number, cls: number][] }
export interface BuildOpts {
  nodes: FakeNode[];
  wkt?: string | null;
  scale?: number;
  offset?: [number, number, number];
  center?: [number, number, number];
  halfSize?: number;
  format?: number;
  /** Put these node keys in a second hierarchy page, reached through a count of -1 entry for `key`. */
  childPage?: { key: string; nodes: string[] };
  /** Leave the copc VLR out, as a plain LAS 1.4 file would. */
  noCopcVlr?: boolean;
}

export const RECORD = 36;
const HEADER = 375;
const VLR_HEAD = 54;

export function bytesSource(bytes: Uint8Array): ByteSource {
  return { size: bytes.length, read: async (s, e) => bytes.slice(s, Math.min(e, bytes.length)) };
}

const ascii = (u: Uint8Array, at: number, s: string) => { for (let i = 0; i < s.length; i++) u[at + i] = s.charCodeAt(i); };

export function buildCopc(o: BuildOpts): { bytes: Uint8Array; src: ByteSource } {
  const scale = o.scale ?? 0.01;
  const offset = o.offset ?? [0, 0, 0];
  const center = o.center ?? [0, 0, 0];
  const halfSize = o.halfSize ?? 1000;
  const format = o.format ?? 7;
  const wkt = o.wkt === undefined ? null : o.wkt;
  const wktBytes = wkt ? new TextEncoder().encode(wkt + '\0') : null;

  const vlrs: { user: string; id: number; body: Uint8Array }[] = [];
  const copcBody = new Uint8Array(160);
  if (!o.noCopcVlr) vlrs.push({ user: 'copc', id: 1, body: copcBody });
  if (wktBytes) vlrs.push({ user: 'LASF_Projection', id: 2112, body: wktBytes });
  const vlrSize = vlrs.reduce((n, v) => n + VLR_HEAD + v.body.length, 0);
  const pointData = HEADER + vlrSize;

  const inChild = new Set(o.childPage?.nodes ?? []);
  const chunks = o.nodes.map(n => {
    const b = new Uint8Array(n.points.length * RECORD);
    const v = new DataView(b.buffer);
    n.points.forEach(([x, y, z, cls], i) => {
      const at = i * RECORD;
      v.setInt32(at, Math.round((x - offset[0]) / scale), true);
      v.setInt32(at + 4, Math.round((y - offset[1]) / scale), true);
      v.setInt32(at + 8, Math.round((z - offset[2]) / scale), true);
      v.setUint16(at + 12, 100, true);
      v.setUint8(at + 16, cls);
    });
    return { key: n.key, bytes: b, count: n.points.length };
  });

  const entry = (v: DataView, at: number, key: string, off: number, size: number, count: number) => {
    const [d, x, y, z] = key.split('-').map(Number);
    v.setInt32(at, d, true); v.setInt32(at + 4, x, true); v.setInt32(at + 8, y, true); v.setInt32(at + 12, z, true);
    v.setBigUint64(at + 16, BigInt(off), true); v.setInt32(at + 24, size, true); v.setInt32(at + 28, count, true);
  };

  const rootKeys = chunks.filter(c => !inChild.has(c.key));
  const childKeys = chunks.filter(c => inChild.has(c.key));
  const rootEntries = rootKeys.length + (o.childPage ? 1 : 0);
  const rootPageSize = rootEntries * 32;
  const childPageSize = childKeys.length * 32;
  const rootPageAt = pointData;
  const childPageAt = rootPageAt + rootPageSize;
  let cursor = childPageAt + childPageSize;
  const at = new Map<string, number>();
  for (const c of chunks) { at.set(c.key, cursor); cursor += c.bytes.length; }

  const total = cursor;
  const bytes = new Uint8Array(total);
  const v = new DataView(bytes.buffer);
  ascii(bytes, 0, 'LASF');
  bytes[24] = 1; bytes[25] = 4;
  v.setUint16(94, HEADER, true);
  v.setUint32(96, pointData, true);
  v.setUint32(100, vlrs.length, true);
  bytes[104] = format;
  v.setUint16(105, RECORD, true);
  [scale, scale, scale].forEach((s, i) => v.setFloat64(131 + i * 8, s, true));
  offset.forEach((s, i) => v.setFloat64(155 + i * 8, s, true));
  const all = o.nodes.flatMap(n => n.points);
  const ext = (i: number) => (all.length ? [Math.max(...all.map(p => p[i])), Math.min(...all.map(p => p[i]))] : [0, 0]);
  [ext(0), ext(1), ext(2)].forEach(([mx, mn], i) => { v.setFloat64(179 + i * 16, mx, true); v.setFloat64(187 + i * 16, mn, true); });
  v.setBigUint64(247, BigInt(all.length), true);

  let p = HEADER;
  for (const vlr of vlrs) {
    // LAS VLR header: reserved u16, user id (16), record id u16, length u16, description (32).
    ascii(bytes, p + 2, vlr.user);
    v.setUint16(p + 18, vlr.id, true);
    v.setUint16(p + 20, vlr.body.length, true);
    bytes.set(vlr.body, p + VLR_HEAD);
    p += VLR_HEAD + vlr.body.length;
  }
  if (!o.noCopcVlr) {
    const b = HEADER + VLR_HEAD;
    center.forEach((c, i) => v.setFloat64(b + i * 8, c, true));
    v.setFloat64(b + 24, halfSize, true);
    v.setFloat64(b + 32, (halfSize * 2) / 128, true);
    v.setBigUint64(b + 40, BigInt(rootPageAt), true);
    v.setBigUint64(b + 48, BigInt(rootPageSize), true);
  }

  rootKeys.forEach((c, i) => entry(v, rootPageAt + i * 32, c.key, at.get(c.key)!, c.bytes.length, c.count));
  if (o.childPage) entry(v, rootPageAt + rootKeys.length * 32, o.childPage.key, childPageAt, childPageSize, -1);
  childKeys.forEach((c, i) => entry(v, childPageAt + i * 32, c.key, at.get(c.key)!, c.bytes.length, c.count));
  for (const c of chunks) bytes.set(c.bytes, at.get(c.key)!);

  return { bytes, src: bytesSource(bytes) };
}

/** jsdom's Blob has no arrayBuffer(); browsers and workers do. Lets fileSource work on a jsdom File. */
export function polyfillBlobBytes(): void {
  if (typeof Blob.prototype.arrayBuffer === 'function') return;
  Blob.prototype.arrayBuffer = function (this: Blob) {
    return new Promise<ArrayBuffer>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result as ArrayBuffer);
      r.onerror = () => rej(r.error);
      r.readAsArrayBuffer(this);
    });
  };
}

const UTM15 = 'PROJCS["WGS 84 / UTM zone 15N",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",-93],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["metre",1]]';

/** A jsdom File holding a small synthetic COPC file near Tulsa (UTM 15N), or other bytes. */
export function copcFile(name = 'site.copc.laz', wkt: string | null = UTM15): File {
  const { bytes } = buildCopc({
    nodes: [{ key: '0-0-0-0', points: [[230000, 4000000, 200, 2], [230500, 4000300, 210, 2]] }],
    center: [230250, 4000150, 200], halfSize: 1000, wkt,
  });
  return new File([bytes as BlobPart], name);
}
