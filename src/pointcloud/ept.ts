// Reading 3DEP Entwine Point Tiles: which tiles cover a box, and the LAS point records.

export interface Ept { bounds: number[]; points: number; dataType: string; hierarchyType: string }
/** A box in EPSG:3857 metres; scale converts mercator metres to ground metres. */
export interface Box { minX: number; minY: number; maxX: number; maxY: number; scale?: number }
export interface Node { key: string; count: number }

const R = 6378137;

export function mercator(lng: number, lat: number): [number, number] {
  return [(R * lng * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
}

/** A square of `sizeM` ground metres centred on the point, in mercator metres. */
export function groundBox(lng: number, lat: number, sizeM: number): Required<Box> {
  const [x, y] = mercator(lng, lat);
  const scale = Math.cos((lat * Math.PI) / 180);
  const half = sizeM / 2 / scale;
  return { minX: x - half, minY: y - half, maxX: x + half, maxY: y + half, scale };
}

export function nodeBox(ept: Ept, key: string): Box {
  const [d, x, y] = key.split('-').map(Number);
  const [x0, y0, , x1] = ept.bounds;
  const s = (x1 - x0) / 2 ** d;
  return { minX: x0 + x * s, minY: y0 + y * s, maxX: x0 + (x + 1) * s, maxY: y0 + (y + 1) * s };
}

const overlaps = (a: Box, b: Box) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

/** Every non-empty tile that overlaps the box, reading sub-hierarchy files as needed. */
export async function collectNodes(ept: Ept, getHierarchy: (key: string) => Promise<Record<string, number>>, box: Box): Promise<Node[]> {
  const hier: Record<string, number> = { ...(await getHierarchy('0-0-0-0')) };
  const out: Node[] = [];
  const visit = async (d: number, x: number, y: number, z: number): Promise<void> => {
    const key = `${d}-${x}-${y}-${z}`;
    let n = hier[key];
    if (n === undefined) return;
    if (!overlaps(nodeBox(ept, key), box)) return;
    if (n === -1) {
      Object.assign(hier, await getHierarchy(key));
      n = hier[key];
    }
    if (n > 0) out.push({ key, count: n });
    for (const dx of [0, 1]) for (const dy of [0, 1]) for (const dz of [0, 1]) await visit(d + 1, 2 * x + dx, 2 * y + dy, 2 * z + dz);
  };
  await visit(0, 0, 0, 0);
  return out;
}

export interface LasHeader { format: number; length: number; scale: [number, number, number]; offset: [number, number, number] }

/** The fields of a LAS public header that point decoding needs. */
export function readHeader(v: DataView): LasHeader {
  const f = (o: number) => v.getFloat64(o, true);
  return { format: v.getUint8(104) & 0x3f, length: v.getUint16(105, true), scale: [f(131), f(139), f(147)], offset: [f(155), f(163), f(171)] };
}

/** One LAS point record: position in the file's CRS, intensity and classification. */
export function readRecord(v: DataView, h: LasHeader) {
  return {
    x: v.getInt32(0, true) * h.scale[0] + h.offset[0],
    y: v.getInt32(4, true) * h.scale[1] + h.offset[1],
    z: v.getInt32(8, true) * h.scale[2] + h.offset[2],
    intensity: v.getUint16(12, true),
    cls: h.format >= 6 ? v.getUint8(16) : v.getUint8(15) & 31,
  };
}

/** Keep every k-th point so that n points stay under the cap. */
export const keepEvery = (n: number, cap: number) => Math.max(1, Math.ceil(n / cap));
