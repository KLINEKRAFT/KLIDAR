// The ground under a point cloud, worked out from its own points: each point's height above the ground, which
// points are ground, and how far the ground stands above or below the ground around it (local relief).
//
// Most public 3DEP lidar labels only ground (class 2) and leaves trees, brush and buildings unclassified, so the
// vegetation classes cannot be relied on. Height above the provider's ground is what separates the canopy.
// Runs in the point-cloud worker and in the Mac connector; free of DOM and worker globals.
import type { PointSet } from './types';

/** Unclassified points this close to the ground count as ground (grass, ploughed soil, a missed ground return). */
export const GROUND_BAND_M = 0.25;
/** Local relief is read against the mean ground this far around each point, as in the report's relief panel. */
export const RELIEF_RADIUS_M = 15;
/** Largest ground grid side, cells; a bigger box gets coarser cells. */
const MAX_CELLS = 1200;
/** Fewer class 2 points than this share means the file has no usable ground class. */
const MIN_GROUND_SHARE = 0.01;

export interface Terrain {
  /** Metres above the ground under each point. */
  hag: Float32Array;
  /** Metres above (or below, negative) the mean ground within RELIEF_RADIUS_M, the block's tilt taken off. */
  relief: Float32Array;
  /** 1 where the point is ground. */
  ground: Uint8Array;
  /** Share of ground cells with at least one point that had a ground return, 0 to 1. */
  groundSeen: number;
  /** About the 0.5th and 99.5th percentile of ground heights, for a height ramp that ignores the canopy. */
  gMin: number;
  gMax: number;
  /** Ground cell size, metres. */
  cellM: number;
}

const isNoise = (c: number) => c === 7 || c === 18;

export function terrainOf(p: PointSet, opts: { cellM?: number; radiusM?: number } = {}): Terrain {
  const n = p.n;
  if (!n) return { hag: new Float32Array(0), relief: new Float32Array(0), ground: new Uint8Array(0), groundSeen: 0, gMin: 0, gMax: 0, cellM: opts.cellM ?? 1 };
  let half = 0.5;
  for (let i = 0; i < n; i++) half = Math.max(half, Math.abs(p.x[i]), Math.abs(p.y[i]));
  const cell = Math.max(opts.cellM ?? 1, (2 * half) / MAX_CELLS);
  // Cells on whole multiples of the cell size from the spot, so the grid does not shift with the farthest point.
  half = Math.ceil(half / cell) * cell;
  const W = Math.ceil((2 * half) / cell) + 1, N = W * W;
  const cx = (v: number) => Math.min(W - 1, Math.max(0, Math.floor((v + half) / cell)));
  const cellOf = (i: number) => cx(p.x[i]) + W * cx(p.y[i]);

  let classed = 0;
  for (let i = 0; i < n; i++) if (p.cls[i] === 2) classed++;
  const useClass = classed >= Math.max(1, n * MIN_GROUND_SHARE);

  // The ground grid: mean of class 2 points per cell, or the lowest non-noise point when there is no ground class.
  const sum = new Float64Array(N), cnt = new Uint32Array(N), any = new Uint8Array(N);
  const low = new Float64Array(N).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const k = cellOf(i);
    any[k] = 1;
    if (useClass) { if (p.cls[i] === 2) { sum[k] += p.z[i]; cnt[k]++; } }
    else if (!isNoise(p.cls[i]) && p.z[i] < low[k]) low[k] = p.z[i];
  }
  const G = new Float64Array(N).fill(NaN);
  let seen = 0, cells = 0;
  for (let k = 0; k < N; k++) {
    if (useClass ? cnt[k] : Number.isFinite(low[k])) { G[k] = useClass ? sum[k] / cnt[k] : low[k]; seen++; }
    if (any[k]) cells++;
  }
  if (!seen) {
    const z0 = p.zMin;
    return { hag: Float32Array.from(p.z, (z) => z - z0), relief: new Float32Array(n), ground: new Uint8Array(n), groundSeen: 0, gMin: p.zMin, gMax: p.zMax, cellM: cell };
  }
  fillHoles(G, W);

  // Ground under a spot: bilinear between cell centres.
  const groundAt = (x: number, y: number) => {
    const fx = Math.min(W - 1, Math.max(0, (x + half) / cell - 0.5)), fy = Math.min(W - 1, Math.max(0, (y + half) / cell - 0.5));
    const q0 = Math.min(W - 2, Math.floor(fx)), r0 = Math.min(W - 2, Math.floor(fy));
    if (W < 2) return G[0];
    const tx = fx - q0, ty = fy - r0, k = r0 * W + q0;
    return (G[k] * (1 - tx) + G[k + 1] * tx) * (1 - ty) + (G[k + W] * (1 - tx) + G[k + W + 1] * tx) * ty;
  };

  // The block's tilt, fitted to the ground grid, comes off before the local mean, or a window cut short at the
  // edge reads a slope as a rise or a dip.
  const mid = (W - 1) / 2;
  let sxz = 0, syz = 0, sxx = 0, syy = 0, sz = 0;
  for (let r = 0; r < W; r++) for (let q = 0; q < W; q++) { const z = G[r * W + q], dx = q - mid, dy = r - mid; sz += z; sxz += dx * z; syz += dy * z; sxx += dx * dx; syy += dy * dy; }
  const z0 = sz / N, bx = sxx ? sxz / sxx : 0, by = syy ? syz / syy : 0;
  const plane = (q: number, r: number) => z0 + bx * (q - mid) + by * (r - mid);
  // Summed-area table of the levelled ground, for the mean in a square around each cell.
  const S = W + 1, sat = new Float64Array(S * S);
  for (let r = 0; r < W; r++) { let row = 0; for (let q = 0; q < W; q++) { row += G[r * W + q] - plane(q, r); sat[(r + 1) * S + q + 1] = sat[r * S + q + 1] + row; } }
  const R = Math.max(1, Math.round((opts.radiusM ?? RELIEF_RADIUS_M) / cell));
  const meanAt = (q: number, r: number) => {
    const q0 = Math.max(0, q - R), q1 = Math.min(W, q + R + 1), r0 = Math.max(0, r - R), r1 = Math.min(W, r + R + 1);
    return (sat[r1 * S + q1] - sat[r0 * S + q1] - sat[r1 * S + q0] + sat[r0 * S + q0]) / ((q1 - q0) * (r1 - r0));
  };

  const hag = new Float32Array(n), relief = new Float32Array(n), ground = new Uint8Array(n);
  const gz: number[] = [];
  for (let i = 0; i < n; i++) {
    const h = p.z[i] - groundAt(p.x[i], p.y[i]);
    hag[i] = h;
    const c = p.cls[i];
    const g = !isNoise(c) && (c === 2 || c === 9 || h < GROUND_BAND_M);
    ground[i] = g ? 1 : 0;
    const q = cx(p.x[i]), r = cx(p.y[i]);
    relief[i] = p.z[i] - plane((p.x[i] + half) / cell - 0.5, (p.y[i] + half) / cell - 0.5) - meanAt(q, r);
    if (g) gz.push(p.z[i]);
  }
  gz.sort((a, b) => a - b);
  const pick = (f: number) => (gz.length ? gz[Math.min(gz.length - 1, Math.floor(f * gz.length))] : 0);
  return { hag, relief, ground, groundSeen: cells ? seen / cells : 0, gMin: pick(0.005), gMax: pick(0.995), cellM: cell };
}

/** Fill empty cells outward from the cells that have ground, each from the mean of its filled neighbours. */
function fillHoles(G: Float64Array, W: number): void {
  const queue = new Int32Array(W * W);
  let head = 0, tail = 0;
  const queued = new Uint8Array(W * W);
  for (let k = 0; k < W * W; k++) if (!Number.isNaN(G[k])) { queue[tail++] = k; queued[k] = 1; }
  while (head < tail) {
    const k = queue[head++], r = Math.floor(k / W), q = k - r * W;
    for (const [dq, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const qq = q + dq, rr = r + dr;
      if (qq < 0 || rr < 0 || qq >= W || rr >= W) continue;
      const m = rr * W + qq;
      if (queued[m]) continue;
      let s = 0, c = 0;
      for (let y = Math.max(0, rr - 1); y <= Math.min(W - 1, rr + 1); y++) for (let x = Math.max(0, qq - 1); x <= Math.min(W - 1, qq + 1); x++) {
        const v = G[y * W + x];
        if (!Number.isNaN(v)) { s += v; c++; }
      }
      G[m] = s / c;
      queued[m] = 1;
      queue[tail++] = m;
    }
  }
}
