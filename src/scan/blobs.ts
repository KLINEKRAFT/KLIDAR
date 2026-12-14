import type { Grid } from './grid.js';

export interface Blob {
  id: number;
  cells: Uint32Array;
  /** UTM centroid. */
  cx: number;
  cy: number;
  areaM2: number;
  /** Equivalent diameter, 2 * sqrt(area / pi). */
  diameterM: number;
  /** Longest extent along the main axis. */
  lengthM: number;
  /** Peak height above the spill level. */
  heightM: number;
  /** Area / area of the circle through the farthest cell. 1 for a disc. */
  circularity: number;
  /** Area / area of the main-axis bounding box. 1 for a rectangle, about 0.79 for a disc. */
  rectangularity: number;
  /** Ratio of main to cross axis spread. 1 for a disc. */
  elongation: number;
  /** Share of cells at 80 % of peak height or more. */
  flatTop: number;
  /** How far the lowest ring of ground around the rise sits below the ground beyond it, in metres. */
  ditch: number;
  /** Share of the eight directions in which that ring dips at least 0.1 m: 1 is a ditch all the way round. */
  ditchRing: number;
  /** UTM outline (convex hull), at most 48 points. */
  outline: [number, number][];
}

/** Rise below this counts as ground when tracing a footprint. */
const EDGE_M = 0.02;
export const MIN_DIAM_M = 8;
export const MAX_DIAM_M = 60;
const MAX_OUTLINE = 48;
/** A direction counts toward a ring ditch when the near ring sits this far below the ground beyond it. */
const DITCH_DIP_M = 0.1;

/**
 * Connected rises from a rise-height raster. A footprint is every 4-connected
 * cell above EDGE_M; it is kept when its peak reaches minHeightM and its
 * equivalent diameter is 8 to 60 m.
 */
export function findBlobs(g: Grid, rise: Float32Array, minHeightM = 0.3, minDiamM = MIN_DIAM_M, maxDiamM = MAX_DIAM_M): Blob[] {
  const { w, h, cell } = g;
  const label = new Int32Array(w * h);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  let next = 0;
  for (let s = 0; s < rise.length; s++) {
    if (label[s] || rise[s] <= EDGE_M) continue;
    next++;
    const cells: number[] = [];
    label[s] = next; stack.push(s);
    let peak = 0;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      if (rise[i] > peak) peak = rise[i];
      const y = (i / w) | 0, x = i - y * w;
      if (x > 0) visit(i - 1); if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w); if (y < h - 1) visit(i + w);
    }
    if (peak < minHeightM) continue;
    const area = cells.length * cell * cell;
    const diameter = 2 * Math.sqrt(area / Math.PI);
    if (diameter < minDiamM || diameter > maxDiamM) continue;
    blobs.push(measure(g, rise, Uint32Array.from(cells), peak, next, label));
  }
  return blobs;

  function visit(j: number) {
    if (!label[j] && rise[j] > EDGE_M) { label[j] = next; stack.push(j); }
  }
}

function measure(g: Grid, rise: Float32Array, cells: Uint32Array, peak: number, id: number, label: Int32Array): Blob {
  const { w, h, cell } = g;
  const n = cells.length;
  let sx = 0, sy = 0, flat = 0;
  for (const i of cells) {
    const y = (i / w) | 0, x = i - y * w;
    sx += x; sy += y;
    if (rise[i] >= 0.8 * peak) flat++;
  }
  const mx = sx / n, my = sy / n;
  let cxx = 0, cyy = 0, cxy = 0, rmax = 0;
  for (const i of cells) {
    const y = (i / w) | 0, x = i - y * w;
    const dx = x - mx, dy = y - my;
    cxx += dx * dx; cyy += dy * dy; cxy += dx * dy;
    rmax = Math.max(rmax, Math.hypot(dx, dy) + 0.5);
  }
  cxx /= n; cyy /= n; cxy /= n;
  const tr = cxx + cyy, det = cxx * cyy - cxy * cxy;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc, l2 = Math.max(1e-9, tr / 2 - disc);
  const ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const ux = Math.cos(ang), uy = Math.sin(ang);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const i of cells) {
    const y = (i / w) | 0, x = i - y * w;
    const a = (x - mx) * ux + (y - my) * uy, b = -(x - mx) * uy + (y - my) * ux;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
  }
  const boxArea = (a1 - a0 + 1) * (b1 - b0 + 1);

  // Ditch: the lowest ring of ground around the rise against the ground 8 to 15 cells beyond its
  // edge. The rings start inside the footprint, because a rise standing in its own ditch is
  // traced from the ditch floor and so its footprint takes the ditch in.
  const r0 = Math.floor(rmax * 0.5), nr = Math.ceil(rmax) + 16 - r0;
  const sum = new Float64Array(9 * nr), cnt = new Float64Array(9 * nr);
  const R = Math.ceil(rmax + 16);
  for (let y = Math.max(0, Math.floor(my - R)); y <= Math.min(h - 1, Math.ceil(my + R)); y++) {
    for (let x = Math.max(0, Math.floor(mx - R)); x <= Math.min(w - 1, Math.ceil(mx + R)); x++) {
      const k = Math.floor(Math.hypot(x - mx, y - my)) - r0;
      if (k < 0 || k >= nr) continue;
      const sector = Math.floor(((Math.atan2(y - my, x - mx) + Math.PI) / (2 * Math.PI)) * 8) % 8;
      const v = g.data[y * w + x];
      sum[sector * nr + k] += v; cnt[sector * nr + k]++;
      sum[8 * nr + k] += v; cnt[8 * nr + k]++;
    }
  }
  // For one sector (or 8, the whole ring): how far the lowest ring sits below the ground beyond.
  const dip = (sector: number): number => {
    const o = sector * nr, edge = Math.ceil(rmax) - r0;
    let far = 0, nf = 0, low = Infinity;
    for (let k = 0; k < nr; k++) {
      if (cnt[o + k] < 2) continue;
      if (k >= edge + 8) { far += sum[o + k]; nf += cnt[o + k]; }
      else if (k <= edge + 6) low = Math.min(low, sum[o + k] / cnt[o + k]);
    }
    return nf && Number.isFinite(low) ? far / nf - low : 0;
  };
  const ditch = Math.max(0, dip(8));
  let dips = 0;
  for (let k = 0; k < 8; k++) if (dip(k) >= DITCH_DIP_M) dips++;

  const area = n * cell * cell;
  return {
    id,
    cells,
    cx: g.x0 + (mx + 0.5) * cell,
    cy: g.y0 - (my + 0.5) * cell,
    areaM2: area,
    diameterM: 2 * Math.sqrt(area / Math.PI),
    lengthM: (a1 - a0 + 1) * cell,
    heightM: peak,
    circularity: Math.min(1, n / (Math.PI * rmax * rmax)),
    rectangularity: Math.min(1, n / boxArea),
    elongation: Math.sqrt(l1 / l2),
    flatTop: flat / n,
    ditch,
    ditchRing: dips / 8,
    outline: hull(g, cells),
  };
}

/** Convex hull of footprint cell corners, thinned to MAX_OUTLINE points, in UTM. */
function hull(g: Grid, cells: Uint32Array): [number, number][] {
  const { w, cell } = g;
  const pts: [number, number][] = [];
  for (const i of cells) {
    const y = (i / w) | 0, x = i - y * w;
    pts.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
  }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let k = pts.length - 1; k >= 0; k--) {
    const p = pts[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  let ring = lower.slice(0, -1).concat(upper.slice(0, -1));
  if (ring.length > MAX_OUTLINE) {
    const step = ring.length / MAX_OUTLINE;
    ring = Array.from({ length: MAX_OUTLINE }, (_, k) => ring[Math.floor(k * step)]);
  }
  return ring.map(([x, y]) => [g.x0 + x * cell, g.y0 - y * cell]);
}
