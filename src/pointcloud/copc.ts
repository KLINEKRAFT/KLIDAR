// Reading a COPC file (LAS 1.4 with a copc info VLR and a clustered octree) by byte ranges: the header, the
// projection WKT and the hierarchy of nodes that touch a box. Nothing here decodes points.

export interface ByteSource { size: number; read(start: number, end: number): Promise<Uint8Array> }

/** Byte ranges from a File or Blob, read in place with slice. */
export function fileSource(f: Blob): ByteSource {
  return { size: f.size, read: async (start, end) => new Uint8Array(await f.slice(start, end).arrayBuffer()) };
}

export class CopcError extends Error {
  code: 'not-copc' | 'unreadable';
  constructor(code: 'not-copc' | 'unreadable', message?: string) {
    super(message ?? code);
    this.name = 'CopcError';
    this.code = code;
  }
}

type V3 = [number, number, number];

export interface CopcFile {
  format: number;
  recordLength: number;
  scale: V3;
  offset: V3;
  min: V3;
  max: V3;
  pointCount: number;
  center: V3;
  halfSize: number;
  rootHierarchy: { offset: number; size: number };
  wkt: string | null;
}

const HEADER = 375;
const VLR_HEAD = 54;
const COPC_BODY = 160;
const MAX_VLR_BYTES = 16 * 1024 * 1024;
const ENTRY = 32;

async function readRange(src: ByteSource, start: number, end: number): Promise<Uint8Array> {
  try {
    return await src.read(start, end);
  } catch {
    throw new CopcError('unreadable', 'Could not read the file.');
  }
}

const text = (b: Uint8Array, at: number, len: number) => {
  let s = '';
  for (let i = 0; i < len && b[at + i] !== 0; i++) s += String.fromCharCode(b[at + i]);
  return s;
};

/** Read and check the header, the copc VLR and the projection record. */
export async function readCopc(src: ByteSource): Promise<CopcFile> {
  const head = await readRange(src, 0, Math.min(HEADER, src.size));
  if (head.length < 4 || text(head, 0, 4) !== 'LASF') throw new CopcError('not-copc', 'Not a LAS file.');
  if (head.length < 26) throw new CopcError('unreadable', 'The file is cut short.');
  if (head[24] !== 1 || head[25] < 4) throw new CopcError('not-copc', 'Older LAS versions are not COPC.');
  if (head.length < HEADER) throw new CopcError('unreadable', 'The file is cut short.');

  const h = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (h.getUint16(94, true) !== HEADER) throw new CopcError('not-copc', 'Unexpected header size.');
  const pointData = h.getUint32(96, true);
  const vlrCount = h.getUint32(100, true);
  const vlrBytes = pointData - HEADER;
  if (vlrBytes < VLR_HEAD + COPC_BODY || vlrBytes > MAX_VLR_BYTES) throw new CopcError('not-copc', 'No copc record.');
  if (src.size < pointData) throw new CopcError('unreadable', 'The file is cut short.');

  const vlr = await readRange(src, HEADER, pointData);
  if (vlr.length < vlrBytes) throw new CopcError('unreadable', 'The file is cut short.');
  const v = new DataView(vlr.buffer, vlr.byteOffset, vlr.byteLength);

  // A LAS VLR header is a reserved u16, the user id (16 bytes), the record id u16, the length u16 and a description.
  if (text(vlr, 2, 16) !== 'copc' || v.getUint16(18, true) !== 1) throw new CopcError('not-copc', 'The copc record is not first.');
  const b = VLR_HEAD;
  const center: V3 = [v.getFloat64(b, true), v.getFloat64(b + 8, true), v.getFloat64(b + 16, true)];
  const halfSize = v.getFloat64(b + 24, true);
  const rootOffset = Number(v.getBigUint64(b + 40, true));
  const rootSize = Number(v.getBigUint64(b + 48, true));
  if (!(halfSize > 0) || rootOffset + rootSize > src.size || rootSize < ENTRY) throw new CopcError('unreadable', 'The file is cut short.');

  let wkt: string | null = null;
  let p = VLR_HEAD + COPC_BODY;
  for (let i = 1; i < vlrCount && p + VLR_HEAD <= vlr.length; i++) {
    const len = v.getUint16(p + 20, true);
    const id = v.getUint16(p + 18, true);
    if (text(vlr, p + 2, 16) === 'LASF_Projection' && (id === 2112 || id === 2111) && p + VLR_HEAD + len <= vlr.length) {
      wkt = text(vlr, p + VLR_HEAD, len).trim() || null;
      break;
    }
    p += VLR_HEAD + len;
  }

  const f = (o: number) => h.getFloat64(o, true);
  return {
    format: head[104] & 0x3f,
    recordLength: h.getUint16(105, true),
    scale: [f(131), f(139), f(147)],
    offset: [f(155), f(163), f(171)],
    max: [f(179), f(195), f(211)],
    min: [f(187), f(203), f(219)],
    pointCount: Number(h.getBigUint64(247, true)),
    center,
    halfSize,
    rootHierarchy: { offset: rootOffset, size: rootSize },
    wkt,
  };
}

export interface CopcNode { key: string; offset: number; size: number; count: number }
interface Entry { offset: number; size: number; count: number }

async function readPage(src: ByteSource, offset: number, size: number): Promise<Map<string, Entry>> {
  const b = await readRange(src, offset, offset + size);
  if (b.length < size) throw new CopcError('unreadable', 'The file is cut short.');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = new Map<string, Entry>();
  for (let at = 0; at + ENTRY <= b.length; at += ENTRY) {
    const key = `${v.getInt32(at, true)}-${v.getInt32(at + 4, true)}-${v.getInt32(at + 8, true)}-${v.getInt32(at + 12, true)}`;
    out.set(key, { offset: Number(v.getBigUint64(at + 16, true)), size: v.getInt32(at + 24, true), count: v.getInt32(at + 28, true) });
  }
  return out;
}

export interface FileBox { minX: number; minY: number; maxX: number; maxY: number }

/** Every non-empty node whose x and y extent overlaps the box (in file units), following child pages as needed. */
export async function collectCopcNodes(src: ByteSource, file: CopcFile, box: FileBox): Promise<CopcNode[]> {
  const entries = await readPage(src, file.rootHierarchy.offset, file.rootHierarchy.size);
  const loaded = new Set<string>();
  const out: CopcNode[] = [];
  const x0 = file.center[0] - file.halfSize;
  const y0 = file.center[1] - file.halfSize;

  const visit = async (d: number, x: number, y: number, z: number): Promise<void> => {
    const key = `${d}-${x}-${y}-${z}`;
    let e = entries.get(key);
    if (!e) return;
    const s = (file.halfSize * 2) / 2 ** d;
    const minX = x0 + x * s;
    const minY = y0 + y * s;
    if (!(minX < box.maxX && minX + s > box.minX && minY < box.maxY && minY + s > box.minY)) return;
    if (e.count === -1 && !loaded.has(key)) {
      loaded.add(key);
      for (const [k, v] of await readPage(src, e.offset, e.size)) entries.set(k, v);
      e = entries.get(key);
    }
    if (e && e.count > 0) out.push({ key, offset: e.offset, size: e.size, count: e.count });
    for (const dx of [0, 1]) for (const dy of [0, 1]) for (const dz of [0, 1]) await visit(d + 1, 2 * x + dx, 2 * y + dy, 2 * z + dz);
  };
  await visit(0, 0, 0, 0);
  return out;
}
