// "Seen at scales", fair to every size (engine 0.11.0).
//
// Until 0.11.0 relief was read at three fixed radii (5, 15 and 36 m) at the one cell at a rise's
// centre. A rise under 10 m across cleared all three almost always; the centre of a wide flat-topped
// rise sits level with its 5 m and 15 m box means, so it almost never did. The part worth 30% of the
// score had become a size test. Here the radii follow the rise's own size and the reading is taken
// over its core, not one cell.
import type { Grid } from './grid.js';
import type { Blob } from './blobs.js';

/**
 * Mean relief over the core that counts as "seen" at a scale. 0.25 m with the old fixed radii. With
 * radii tied to a rise's size 0.25 m lifted ordinary ground too (background at 70+ from 1.2 to 2.9 per
 * km2 on the benchmark); 0.35 m keeps every labelled mound's standing at 1.2 to 2.4 (Colin, 2026-12-16).
 */
export const PERSIST_M = 0.35;
/** No radius is read below this, so a small rise is never compared with its own crest. */
export const MIN_SCALE_M = 5;
/** Multiples of the rise's half width. */
export const SCALE_MULTIPLES = [1, 2, 4] as const;
/** The core is the ground at this share of the peak or higher. */
export const CORE_SHARE = 0.5;

/** One integral image of a grid, so any box mean costs the same at any radius. */
export interface BoxSums { sat: Float64Array; W: number }

export function boxSums(g: Grid): BoxSums {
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
  return { sat, W };
}

/** Mean of the box of radius r cells round (x, y); edges average the cells that exist, as meanFilter does. */
function boxMean(s: BoxSums, g: Grid, x: number, y: number, r: number): number {
  const { sat, W } = s;
  const y0 = Math.max(0, y - r), y1 = Math.min(g.h, y + r + 1);
  const x0 = Math.max(0, x - r), x1 = Math.min(g.w, x + r + 1);
  return (sat[y1 * W + x1] - sat[y0 * W + x1] - sat[y1 * W + x0] + sat[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
}

/** The cells of a rise at CORE_SHARE of its peak or higher, on the raster it was traced from. */
export function coreCells(b: Pick<Blob, 'cells' | 'heightM' | 'baseM'>, rise: Float32Array): number[] {
  const floor = b.baseM + CORE_SHARE * b.heightM;
  const out: number[] = [];
  for (const i of b.cells) if (rise[i] >= floor) out.push(i);
  return out.length ? out : Array.from(b.cells);
}

/** How many of the three size-tied scales see the rise: 0 to 3. */
export function scalesSeen(s: BoxSums, g: Grid, b: Pick<Blob, 'cells' | 'heightM' | 'baseM' | 'diameterM'>, rise: Float32Array): number {
  const core = coreCells(b, rise);
  const half = b.diameterM / 2;
  let seen = 0;
  for (const m of SCALE_MULTIPLES) {
    const r = Math.max(1, Math.round(Math.max(MIN_SCALE_M, m * half) / g.cell));
    let sum = 0;
    for (const i of core) {
      const y = (i / g.w) | 0, x = i - y * g.w;
      sum += g.data[i] - boxMean(s, g, x, y, r);
    }
    if (sum / core.length > PERSIST_M) seen++;
  }
  return seen;
}
