import type { Grid } from './grid.js';

/** Mean ground height minus the box mean, over a rise's core, that counts as "seen" at a scale. */
export const PERSIST_M = 0.25;
/** Smallest radius a rise is read at. */
export const MIN_SCALE_M = 5;
/** The core of a rise, for reading its scales, is the ground at this share of its own height or more. */
const CORE_SHARE = 0.5;

/** Summed-area table of a grid, (w + 1) x (h + 1), built once for any number of box means. */
export interface Integral { w: number; h: number; cell: number; sat: Float64Array }

export function integralImage(g: Grid): Integral {
  const { w, h, data } = g;
  const W = w + 1;
  const sat = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      sat[(y + 1) * W + x + 1] = sat[y * W + x + 1] + row;
    }
  }
  return { w, h, cell: g.cell, sat };
}

/** Mean of the box of side 2r+1 cells (radius in metres) around (x, y), as meanFilter gives it: edges average the cells that exist. */
export function boxMean(I: Integral, x: number, y: number, radiusM: number): number {
  const { w, h, sat } = I;
  const W = w + 1;
  const r = Math.max(1, Math.round(radiusM / I.cell));
  const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
  const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
  return (sat[y1 * W + x1] - sat[y0 * W + x1] - sat[y1 * W + x0] + sat[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
}

/** The three radii a rise is read at: R, 2R and 4R, with R half its width and none under MIN_SCALE_M. */
export function scaleRadii(diameterM: number): number[] {
  const R = diameterM / 2;
  return [R, 2 * R, 4 * R].map((r) => Math.max(MIN_SCALE_M, r));
}

/** Cells of a rise at CORE_SHARE of its own height or more, measured from its foot (baseM) on the raster that traced it. */
export function coreCells(rise: Float32Array, cells: ArrayLike<number>, baseM: number, heightM: number): number[] {
  const floor = baseM + CORE_SHARE * heightM;
  const out: number[] = [];
  for (let k = 0; k < cells.length; k++) if (rise[cells[k]] >= floor) out.push(cells[k]);
  return out;
}

/**
 * How many of the rise's three scales it stands out at (0 to 3). At each radius the mean, over the
 * core, of ground height minus the box mean must be over PERSIST_M. Radii follow the rise's size,
 * so a wide mound is read against a wide box and a small one against a small box.
 */
export function scalesSeen(g: Grid, I: Integral, core: ArrayLike<number>, diameterM: number): number {
  if (!core.length) return 0;
  let seen = 0;
  for (const r of scaleRadii(diameterM)) {
    let sum = 0;
    for (let k = 0; k < core.length; k++) {
      const i = core[k], y = (i / g.w) | 0, x = i - y * g.w;
      sum += g.data[i] - boxMean(I, x, y, r);
    }
    if (sum / core.length > PERSIST_M) seen++;
  }
  return seen;
}

/** Share of a rise's core cells below the height reported for it: the top 5% are passed over as spikes. */
const HEIGHT_PERCENTILE = 0.95;
/** The ground a rise stands on is read in a ring from its half-width out to this many times that. */
const RING_OUTER = 1.5;

/**
 * Height of a rise above the ground it stands on: the 95th percentile of its core above a
 * least-squares plane fitted to a ring of ground from R to 1.5R around its centre (col, row, in
 * cells), with R its half-width. On level ground this is its height above the surrounding field; on
 * a slope the plane follows the fall, so a mound on a hillside is measured from the hillside.
 */
export function planeHeight(g: Grid, core: ArrayLike<number>, col: number, row: number, radiusM: number): number {
  if (!core.length) return 0;
  const { w, h, data, cell } = g;
  const r0 = Math.max(1, radiusM / cell), r1 = Math.max(r0 + 1, RING_OUTER * r0);
  // Normal equations for z = a + b dx + c dy, with dx and dy taken from the centre to keep them small.
  let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  const ya = Math.max(0, Math.floor(row - r1)), yb = Math.min(h - 1, Math.ceil(row + r1));
  const xa = Math.max(0, Math.floor(col - r1)), xb = Math.min(w - 1, Math.ceil(col + r1));
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    const dx = x - col, dy = y - row, d = Math.hypot(dx, dy);
    if (d < r0 || d > r1) continue;
    const z = data[y * w + x];
    n++; sx += dx; sy += dy; sz += z; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; sxz += dx * z; syz += dy * z;
  }
  let a: number, b = 0, c = 0;
  const det = n * (sxx * syy - sxy * sxy) - sx * (sx * syy - sxy * sy) + sy * (sx * sxy - sxx * sy);
  if (n >= 3 && Math.abs(det) > 1e-9) {
    // Cramer's rule on [[n, sx, sy], [sx, sxx, sxy], [sy, sxy, syy]] [a b c] = [sz sxz syz].
    a = (sz * (sxx * syy - sxy * sxy) - sx * (sxz * syy - sxy * syz) + sy * (sxz * sxy - sxx * syz)) / det;
    b = (n * (sxz * syy - sxy * syz) - sz * (sx * syy - sxy * sy) + sy * (sx * syz - sxz * sy)) / det;
    c = (n * (sxx * syz - sxz * sxy) - sx * (sx * syz - sxz * sy) + sz * (sx * sxy - sxx * sy)) / det;
  } else if (n) a = sz / n;
  else return 0;
  const above = new Float64Array(core.length);
  for (let k = 0; k < core.length; k++) {
    const i = core[k], y = (i / w) | 0, x = i - y * w;
    above[k] = data[i] - (a + b * (x - col) + c * (y - row));
  }
  above.sort();
  return Math.max(0, above[Math.floor(HEIGHT_PERCENTILE * (above.length - 1))]);
}

/** Ground height minus its box mean at radiusM, for every cell, from an integral image already built (localRelief without building another). */
export function reliefFrom(g: Grid, I: Integral, radiusM: number): Float32Array {
  const { w, h, data } = g;
  const W = w + 1, sat = I.sat;
  const r = Math.max(1, Math.round(radiusM / g.cell));
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const s = sat[y1 * W + x1] - sat[y0 * W + x1] - sat[y1 * W + x0] + sat[y0 * W + x0];
      out[y * w + x] = data[y * w + x] - s / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}
