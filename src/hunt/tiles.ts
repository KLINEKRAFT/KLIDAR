// Hunt tiling: split a drawn area into the scan's 2 km windows.
// Shared by the phone (to queue a hunt) and the server worker (to scan each tile).

/** A closed or open ring of [lng, lat]. */
export type Ring = [number, number][];
export type Bounds = [number, number, number, number];

export interface HuntTile {
  idx: number;
  /** The window scanned: the core plus OVERLAP_M on each side. */
  bbox: Bounds;
  /** The part this tile answers for: a candidate is kept only when its centre lies here. */
  core: Bounds;
}

/** Largest hunt, roughly a large Oklahoma county. */
export const MAX_AREA_KM2 = 3000;
/** Side of each tile's core. With the overlap the window stays under the scan's 2048 m limit. */
export const TILE_CORE_M = 1800;
/** Margin scanned beyond the core so rises on a core edge are seen whole by one tile. */
export const OVERLAP_M = 100;

const M_PER_DEG_LAT = 111000;
const mPerDegLng = (lat: number) => M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);

/** Ground area of a ring in km2 (flat projection about its middle; fine at county size). */
export function areaKm2(ring: Ring): number {
  if (ring.length < 3) return 0;
  const lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const kx = mPerDegLng(lat0) / 1000, ky = M_PER_DEG_LAT / 1000;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j][0] * kx * ring[i][1] * ky - ring[i][0] * kx * ring[j][1] * ky;
  }
  return Math.abs(a) / 2;
}

export function inPolygon(lng: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Half-open, so a point on a shared edge belongs to exactly one core. */
export const inCore = (lng: number, lat: number, c: Bounds): boolean => lng >= c[0] && lng < c[2] && lat >= c[1] && lat < c[3];

type P = [number, number];
const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const segsCross = (a: P, b: P, c: P, d: P) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;

function touches(c: Bounds, ring: Ring): boolean {
  const corners: P[] = [[c[0], c[1]], [c[2], c[1]], [c[2], c[3]], [c[0], c[3]]];
  if (corners.some(([x, y]) => inPolygon(x, y, ring)) || inPolygon((c[0] + c[2]) / 2, (c[1] + c[3]) / 2, ring)) return true;
  if (ring.some(([x, y]) => inCore(x, y, c))) return true;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    for (let k = 0; k < 4; k++) if (segsCross(ring[j], ring[i], corners[k], corners[(k + 1) % 4])) return true;
  }
  return false;
}

/** The tiles that cover a ring, north-west first, row by row. */
export function huntTiles(ring: Ring): HuntTile[] {
  if (ring.length < 3) return [];
  const lngs = ring.map((p) => p[0]), lats = ring.map((p) => p[1]);
  const w = Math.min(...lngs), e = Math.max(...lngs), s = Math.min(...lats), n = Math.max(...lats);
  const dLat = TILE_CORE_M / M_PER_DEG_LAT, oLat = OVERLAP_M / M_PER_DEG_LAT;
  const out: HuntTile[] = [];
  for (let top = n; top > s; top -= dLat) {
    const bottom = top - dLat;
    const mid = (top + bottom) / 2;
    const dLng = TILE_CORE_M / mPerDegLng(mid), oLng = OVERLAP_M / mPerDegLng(mid);
    for (let left = w; left < e; left += dLng) {
      const core: Bounds = [left, bottom, left + dLng, top];
      if (!touches(core, ring)) continue;
      out.push({ idx: out.length, core, bbox: [core[0] - oLng, core[1] - oLat, core[2] + oLng, core[3] + oLat] });
    }
  }
  return out;
}
