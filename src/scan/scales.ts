import type { Grid } from './grid.js';

/**
 * Mean ground height minus the box mean, over a rise's core, that counts as "seen" at a scale. 0.25 m in
 * 0.11.0 to 0.12.0; 0.35 m from 0.12.1, which on the benchmark kept every labelled mound's standing and
 * held background at 70+ lower (Colin, 2026-12-16).
 */
export const PERSIST_M = 0.35;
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
