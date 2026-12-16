// Rises on sloping ground (engine 0.11.0).
//
// Flipped terrain measures a rise to the level where it would spill. On a slope the uphill ground
// is higher than the top of a low dome, so the dome never closes: on 8% ground a 1 m mound was not
// traced at all, and on 5% ground it read half its height. Two changes fix that: a second trace on
// ground with the slope taken out, and a height measured above a plane fitted to the ground round
// each rise.
import { meanFilter } from './relief.js';
import { coreCells } from './scales.js';
import type { Grid } from './grid.js';
import type { Blob } from './blobs.js';

/** Box radius of the trend taken out before the second trace. Its 101 m box takes only a few centimetres off a 30 m dome. */
export const DETREND_M = 50;
/** The plane is fitted to the ground between these multiples of the rise's half width from its centre. */
export const RING_INNER = 1;
export const RING_OUTER = 1.5;
/** Cells the ring is moved out from the traced footprint. */
export const RING_GAP = 2;
/** Ring cells this far above the first fit (a neighbouring mound, a bank) are left out of the second. */
export const RING_TRIM_M = 0.15;
/** Height is this percentile of the core above the plane, so one tall cell cannot set it. */
export const HEIGHT_PERCENTILE = 0.95;
/** Fewest ring cells for a plane; with fewer the traced height stands. */
const MIN_RING = 12;

/**
 * The ground with its trend taken out: the smoothed grid minus its DETREND_M box mean. A steady
 * slope becomes level and a mound keeps nearly all its height. Returns the detrended grid and its
 * positive part, which is the rise raster for the second trace. (A second flipped-terrain flood is
 * not used: near the tile edge the box is cut short, the detrended ground ramps, and a flood would
 * read the whole tile interior as one plateau.)
 */
export function detrended(g: Grid): { ground: Grid; rise: Float32Array } {
  const m = meanFilter(g, DETREND_M);
  const d = new Float32Array(m.length);
  const rise = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) {
    d[i] = g.data[i] - m[i];
    rise[i] = d[i] > 0 ? d[i] : 0;
  }
  return { ground: { ...g, data: d }, rise };
}

/** Least-squares plane z = a + bx + cy through points (x, y, z), x and y relative to the centre. */
function fitPlane(xs: number[], ys: number[], zs: number[], keep?: boolean[]): [number, number, number] | null {
  let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  for (let k = 0; k < xs.length; k++) {
    if (keep && !keep[k]) continue;
    const x = xs[k], y = ys[k], z = zs[k];
    n++; sx += x; sy += y; sz += z; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z;
  }
  if (n < MIN_RING) return null;
  // Normal equations, solved by Cramer's rule.
  const A = [[n, sx, sy], [sx, sxx, sxy], [sy, sxy, syy]], B = [sz, sxz, syz];
  const det = (M: number[][]) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det(A);
  if (Math.abs(D) < 1e-9) return null;
  const col = (j: number) => A.map((row, r) => row.map((v, c) => (c === j ? B[r] : v)));
  return [det(col(0)) / D, det(col(1)) / D, det(col(2)) / D];
}

/**
 * A rise's height above the ground round it: a plane fitted to the ring RING_INNER to RING_OUTER
 * half widths from its centre, refitted once without cells well above the first fit, and the
 * HEIGHT_PERCENTILE of its core above that plane. Returns null where the ring is too thin to fit
 * (cut by the tile edge), and the traced height should stand.
 */
export interface PlaneReading {
  /** Height of the core above the plane. */
  heightM: number;
  /** Root mean square of the kept ring cells about the plane: how well the ground round the rise is a plane. */
  ringRmsM: number;
}

export function planeHeight(g: Grid, b: Pick<Blob, 'cells' | 'heightM' | 'baseM' | 'diameterM' | 'cx' | 'cy'>, rise: Float32Array): PlaneReading | null {
  const { w, h, cell } = g;
  const mx = (b.cx - g.x0) / cell - 0.5, my = (g.y0 - b.cy) / cell - 0.5;
  const half = b.diameterM / 2 / cell;
  // The traced footprint stops a little inside a rise's true foot (the 2 cm edge and the smoothing),
  // so the ring is moved RING_GAP cells out to keep its inner edge off the rise.
  const r0 = RING_INNER * half + RING_GAP, r1 = RING_OUTER * half + RING_GAP + 1;
  const xs: number[] = [], ys: number[] = [], zs: number[] = [];
  for (let y = Math.max(0, Math.floor(my - r1)); y <= Math.min(h - 1, Math.ceil(my + r1)); y++) {
    for (let x = Math.max(0, Math.floor(mx - r1)); x <= Math.min(w - 1, Math.ceil(mx + r1)); x++) {
      const d = Math.hypot(x - mx, y - my);
      if (d < r0 || d > r1) continue;
      xs.push(x - mx); ys.push(y - my); zs.push(g.data[y * w + x]);
    }
  }
  let p = fitPlane(xs, ys, zs);
  if (!p) return null;
  const first = p;
  const keep = zs.map((z, k) => z - (first[0] + first[1] * xs[k] + first[2] * ys[k]) <= RING_TRIM_M);
  p = fitPlane(xs, ys, zs, keep) ?? p;
  let ss = 0, nk = 0;
  for (let k = 0; k < zs.length; k++) {
    if (!keep[k]) continue;
    const r = zs[k] - (p[0] + p[1] * xs[k] + p[2] * ys[k]);
    ss += r * r; nk++;
  }
  const above: number[] = [];
  for (const i of coreCells(b, rise)) {
    const y = (i / w) | 0, x = i - y * w;
    above.push(g.data[i] - (p[0] + p[1] * (x - mx) + p[2] * (y - my)));
  }
  above.sort((a, c) => a - c);
  return { heightM: Math.max(0, above[Math.min(above.length - 1, Math.floor(HEIGHT_PERCENTILE * above.length))]), ringRmsM: nk ? Math.sqrt(ss / nk) : 0 };
}
