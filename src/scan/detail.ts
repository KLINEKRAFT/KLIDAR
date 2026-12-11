import type { Grid } from './grid';

/** The four sun angles shown on candidate detail, clockwise from north. */
export const SUN_TILES = [
  { label: 'NW', azimuth: 315 },
  { label: 'NE', azimuth: 45 },
  { label: 'SE', azimuth: 135 },
  { label: 'SW', azimuth: 225 },
] as const;

/** Sun height above the horizon for the detail tiles, degrees. */
export const SUN_ALTITUDE = 35;
/** Vertical exaggeration for the detail tiles: low rises read better a little stretched. */
export const TILE_EXAGGERATION = 3;
const MAX_HALF = 100;

export interface Tile { label: string; azimuth: number; size: number; pixels: Uint8ClampedArray }
export interface Section { d: number[]; z: number[] }
export interface Detail {
  /** Tile edge in cells (metres at 1 m). */
  size: number;
  tiles: Tile[];
  long: Section;
  short: Section;
  longM: number;
  shortM: number;
}

const clampIdx = (v: number, n: number) => (v < 0 ? 0 : v >= n ? n - 1 : v);

/**
 * Grey hillshade (0 to 255) of a square of 2 * half cells centred on a cell.
 * Cells outside the grid repeat the nearest edge cell.
 */
export function hillshade(g: Grid, centre: { col: number; row: number }, half: number, azimuth: number, exaggeration = 1, altitude = SUN_ALTITUDE): Uint8ClampedArray {
  const size = half * 2;
  const out = new Uint8ClampedArray(size * size);
  const az = (azimuth * Math.PI) / 180, alt = (altitude * Math.PI) / 180;
  const lx = Math.sin(az) * Math.cos(alt), ly = Math.cos(az) * Math.cos(alt), lz = Math.sin(alt);
  const z = (c: number, r: number) => g.data[clampIdx(r, g.h) * g.w + clampIdx(c, g.w)];
  const k = exaggeration / (2 * g.cell);
  for (let r = 0; r < size; r++) {
    const row = centre.row - half + r;
    for (let c = 0; c < size; c++) {
      const col = centre.col - half + c;
      const dzdx = (z(col + 1, row) - z(col - 1, row)) * k; // rises to the east
      const dzdy = (z(col, row - 1) - z(col, row + 1)) * k; // rises to the north (row 0 is north)
      const n = Math.hypot(dzdx, dzdy, 1);
      const shade = (-dzdx * lx - dzdy * ly + lz) / n;
      out[r * size + c] = Math.round(255 * Math.max(0, shade));
    }
  }
  return out;
}

/** Bilinear elevation at a UTM point, clamped to the grid. */
export function sample(g: Grid, x: number, y: number): number {
  const fc = (x - g.x0) / g.cell - 0.5, fr = (g.y0 - y) / g.cell - 0.5;
  const c0 = Math.floor(fc), r0 = Math.floor(fr), tx = fc - c0, ty = fr - r0;
  const z = (c: number, r: number) => g.data[clampIdx(r, g.h) * g.w + clampIdx(c, g.w)];
  return (z(c0, r0) * (1 - tx) + z(c0 + 1, r0) * tx) * (1 - ty) + (z(c0, r0 + 1) * (1 - tx) + z(c0 + 1, r0 + 1) * tx) * ty;
}

/** Elevation profile through a UTM point along an angle (radians from east), every metre from -half to +half. */
export function crossSection(g: Grid, centre: [number, number], angle: number, half: number): Section {
  const n = Math.round(half);
  const d: number[] = [], z: number[] = [];
  const ux = Math.cos(angle), uy = Math.sin(angle);
  for (let s = -n; s <= n; s++) {
    d.push(s);
    z.push(sample(g, centre[0] + ux * s, centre[1] + uy * s));
  }
  return { d, z };
}

/** Long-axis angle (radians from east) and the outline's extent along both axes. */
export function principalAxes(outline: [number, number][], centre: [number, number]): { angle: number; longM: number; shortM: number } {
  if (outline.length < 3) return { angle: 0, longM: 0, shortM: 0 };
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of outline) {
    const dx = x - centre[0], dy = y - centre[1];
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ext = (a: number) => {
    const ux = Math.cos(a), uy = Math.sin(a);
    let lo = Infinity, hi = -Infinity;
    for (const [x, y] of outline) { const p = (x - centre[0]) * ux + (y - centre[1]) * uy; lo = Math.min(lo, p); hi = Math.max(hi, p); }
    return hi - lo;
  };
  const a = ext(angle), b = ext(angle + Math.PI / 2);
  return a >= b ? { angle, longM: a, shortM: b } : { angle: angle + Math.PI / 2, longM: b, shortM: a };
}

/** Everything candidate detail draws from the scan grid. Null when the spot is not on the grid. */
export function candidateDetail(g: Grid, c: { x: number; y: number; outline: [number, number][]; diameterM: number }): Detail | null {
  const col = Math.floor((c.x - g.x0) / g.cell), row = Math.floor((g.y0 - c.y) / g.cell);
  if (col < 0 || row < 0 || col >= g.w || row >= g.h) return null;
  const half = Math.min(MAX_HALF, Math.max(30, Math.ceil(c.diameterM * 1.5)));
  const tiles = SUN_TILES.map((t) => ({ label: t.label, azimuth: t.azimuth, size: half * 2, pixels: hillshade(g, { col, row }, half, t.azimuth, TILE_EXAGGERATION) }));
  const ax = principalAxes(c.outline, [c.x, c.y]);
  const reach = (m: number) => Math.min(MAX_HALF, Math.max(15, Math.ceil(m || c.diameterM)));
  return {
    size: half * 2,
    tiles,
    long: crossSection(g, [c.x, c.y], ax.angle, reach(ax.longM)),
    short: crossSection(g, [c.x, c.y], ax.angle + Math.PI / 2, reach(ax.shortM)),
    longM: ax.longM || c.diameterM,
    shortM: ax.shortM || c.diameterM,
  };
}
