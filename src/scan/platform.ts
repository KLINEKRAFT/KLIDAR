import type { Grid } from './grid.js';
import type { Blob } from './blobs.js';
import { flankSlope } from './large.js';
import { detrend, ncc } from './template.js';

/** Share of a rise's cells on its level top (80 % of peak or more) for it to count as flat-topped. */
export const PLATFORM_MIN_TOP = 0.3;
/** A platform stands at least this high; lower flat rises are pads, fields and road beds. */
export const PLATFORM_MIN_RISE_M = 1;
/** Average slope over its sides: a built platform has steep, even sides. */
export const PLATFORM_MIN_SLOPE = 0.15;
/** It stands clear of the ground on at least this many of eight sides, so it is not a bench cut into a slope. */
export const PLATFORM_MIN_CLEAR = 7;
/** Its footprint is solid: no L, crescent or ragged edge. */
export const PLATFORM_MIN_SOLIDITY = 0.85;

/**
 * The side slope of a rise that reads as a platform mound (a flat top, at least 1 m high, clear on
 * seven or eight sides, a solid footprint and steep sides), or null for any other rise. The slope is
 * read only once the cheap checks pass.
 */
export function platformSlope(g: Grid, rise: Float32Array, b: Blob): number | null {
  if (b.flatTop < PLATFORM_MIN_TOP || b.heightM < PLATFORM_MIN_RISE_M) return null;
  if (b.clearSides < PLATFORM_MIN_CLEAR || b.solidity < PLATFORM_MIN_SOLIDITY) return null;
  const slope = flankSlope(g, rise, b);
  return slope >= PLATFORM_MIN_SLOPE ? slope : null;
}

/**
 * As domeMatch, but against a flat-topped block on the rise's own axes: level inside, sloping down
 * over its edges. 1 is a perfect fit; values at or below 0 are returned as 0.
 */
export function platformMatch(g: Grid, b: Blob): number {
  const L = Math.max(3, b.lengthM / 2 / g.cell), W = Math.max(2, b.widthM / 2 / g.cell);
  const s = Math.max(2, 0.3 * Math.min(L, W));
  const reach = 1.4 * L, half = Math.ceil(reach);
  const cos = Math.cos(b.axisRad), sin = Math.sin(b.axisRad);
  const cx = (b.cx - g.x0) / g.cell - 0.5, cy = (g.y0 - b.cy) / g.cell - 0.5;
  const t: number[] = [], v: number[] = [], xs: number[] = [], ys: number[] = [];
  for (let y = Math.round(cy - half); y <= Math.round(cy + half); y++) {
    if (y < 0 || y >= g.h) continue;
    for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) {
      if (x < 0 || x >= g.w) continue;
      const dx = x - cx, dy = y - cy;
      if (Math.hypot(dx, dy) > reach) continue;
      const a = dx * cos + dy * sin, c = -dx * sin + dy * cos;
      t.push(Math.max(0, Math.min(1, Math.min(L - Math.abs(a), W - Math.abs(c)) / s)));
      v.push(g.data[y * g.w + x]); xs.push(x); ys.push(y);
    }
  }
  detrend(t, v, xs, ys);
  return Math.max(0, ncc(t, v));
}
