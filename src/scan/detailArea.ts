// The pinned detail area: a box read once at 1 m and drawn at half-metre pixels so it stays sharp up close.
import type { Grid } from './grid';
import type { UtmWindow } from '../elevation/window';

/** Radii offered in Layers, metres. */
export const DETAIL_RADII = [250, 500, 1000] as const;
export type DetailRadius = (typeof DETAIL_RADII)[number];
/** Largest crop that is drawn at half-metre pixels (about 1.1 km a side); bigger stays at 1 m. */
export const DETAIL_MAX_CELLS = 1100 * 1100;

const M_PER_DEG = 111320;

/** The lng/lat box around a point, `radiusM` out on each side. */
export function detailBounds(lng: number, lat: number, radiusM: number): [number, number, number, number] {
  const dLat = radiusM / M_PER_DEG, dLng = radiusM / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));
  return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
}

/** The cells of a grid inside a UTM window, clipped to the grid. */
export function cropGrid(g: Grid, win: UtmWindow): Grid {
  const c0 = Math.max(0, Math.floor((win.x0 - g.x0) / g.cell));
  const r0 = Math.max(0, Math.floor((g.y0 - win.y0) / g.cell));
  const c1 = Math.min(g.w, Math.ceil((win.x0 + win.w - g.x0) / g.cell));
  const r1 = Math.min(g.h, Math.ceil((g.y0 - (win.y0 - win.h)) / g.cell));
  const w = Math.max(0, c1 - c0), h = Math.max(0, r1 - r0);
  const data = new Float32Array(w * h);
  for (let r = 0; r < h; r++) data.set(g.data.subarray((r0 + r) * g.w + c0, (r0 + r) * g.w + c0 + w), r * w);
  return { ...g, w, h, x0: g.x0 + c0 * g.cell, y0: g.y0 - r0 * g.cell, data };
}

/**
 * Half-size cells over the same ground, by bilinear interpolation. The lidar is
 * still 1 m; shading computed on the finer grid stays smooth when zoomed in,
 * where a 1 m picture would turn into blocks.
 */
export function upsample2(g: Grid): Grid {
  const w = g.w * 2, h = g.h * 2;
  const data = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    // Centre of the fine cell in coarse-cell units, clamped to the outer centres.
    const fy = Math.min(g.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(g.h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(g.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(g.w - 1, x0 + 1), tx = fx - x0;
      const a = g.data[y0 * g.w + x0], b = g.data[y0 * g.w + x1], c = g.data[y1 * g.w + x0], d = g.data[y1 * g.w + x1];
      data[y * w + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return { ...g, w, h, cell: g.cell / 2, data };
}

/** Whether a grid holds the whole window. */
export const coversWindow = (g: Grid, win: UtmWindow): boolean =>
  g.zone === win.zone && win.x0 >= g.x0 && win.x0 + win.w <= g.x0 + g.w * g.cell && win.y0 <= g.y0 && win.y0 - win.h >= g.y0 - g.h * g.cell;
