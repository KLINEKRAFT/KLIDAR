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
  /** Extent across the main axis, in metres. */
  widthM: number;
  /** Direction of the main axis in grid space, radians (x to the right, y down). */
  axisRad: number;
  /** Extent of the level top (cells at 80 % of peak or more) along and across the main axis, in metres. */
  topLengthM: number;
  topWidthM: number;
  /** Area over the area of the outline, at most 1: low for an L or a crescent. */
  solidity: number;
  /** Of eight directions from the centre (the main axis and every 45 degrees), how many fall away clear of the top: a pad against a bank or cut into a slope has fewer. */
  clearSides: number;
  /** Peak height above the spill level. */
  heightM: number;
  /** Rise level at the foot. 0 for a whole rise; the meeting level for a part split from a joined one. */
  baseM: number;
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

/** A side is clear when the ground CLEAR_NEAR_M to CLEAR_FAR_M beyond the footprint lies CLEAR_SHARE of the rise's height below its top. */
export const CLEAR_NEAR_M = 2;
export const CLEAR_FAR_M = 10;
export const CLEAR_SHARE = 0.6;

/** Rise below this counts as ground when tracing a footprint. */
const EDGE_M = 0.02;
export const MIN_DIAM_M = 8;
export const MAX_DIAM_M = 60;
const MAX_OUTLINE = 48;
/** A direction counts toward a ring ditch when the near ring sits this far below the ground beyond it. */
const DITCH_DIP_M = 0.1;
/** The core of a rise is the ground joined to its peak above this share of its height; it replaces a footprint more than 1 / CORE_MAX_SHARE times its size. */
const CORE_SHARE = 0.15;
const CORE_MAX_SHARE = 0.45;
/** A part split off a shared footprint is trimmed this far above its saddle, or this share of its height if more. */
const SADDLE_TRIM_M = 0.05;
const SADDLE_TRIM_SHARE = 0.1;

/**
 * Connected rises from a rise-height raster. A footprint is every 4-connected
 * cell above EDGE_M; it is kept when its peak reaches minHeightM and its
 * equivalent diameter is 8 to 60 m.
 */
export function findBlobs(g: Grid, rise: Float32Array, minHeightM = 0.3, minDiamM = MIN_DIAM_M, maxDiamM = MAX_DIAM_M, core = false): Blob[] {
  const { w, h, cell } = g;
  const label = new Int32Array(w * h);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  let next = 0;
  for (let s = 0; s < rise.length; s++) {
    if (label[s] || rise[s] <= EDGE_M) continue;
    next++;
    let cells: number[] = [];
    label[s] = next; stack.push(s);
    let peak = 0, peakAt = s;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      if (rise[i] > peak) { peak = rise[i]; peakAt = i; }
      const y = (i / w) | 0, x = i - y * w;
      if (x > 0) visit(i - 1); if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w); if (y < h - 1) visit(i + w);
    }
    if (peak < minHeightM) continue;
    if (core) {
      // A mound often stands in a thin apron or trails a low tail (an old wall, a field edge) that
      // is traced with it and spoils its shape. Where the ground still joined to the peak above
      // CORE_SHARE of its height is much smaller than the footprint, that core is the rise.
      const floor = CORE_SHARE * peak, kept: number[] = [];
      stack.push(peakAt); label[peakAt] = -next;
      while (stack.length) {
        const i = stack.pop()!;
        kept.push(i);
        const y = (i / w) | 0, x = i - y * w;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
          if (j >= 0 && label[j] === next && rise[j] >= floor) { label[j] = -next; stack.push(j); }
        }
      }
      for (const i of kept) label[i] = next;
      if (kept.length < CORE_MAX_SHARE * cells.length) cells = kept;
    }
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

/**
 * Rises that share one footprint. Mounds built close together stand on ground that never drops back
 * to the spill level between them, so findBlobs traces the whole group as a single wide rise. This
 * walks the rise raster from the top down: each peak grows its own patch, and where two patches that
 * each stand at least minHeightM above the meeting level touch, both are cut off there, at the
 * saddle. A part's height is measured from that saddle. Only the first cut of a patch is returned;
 * the whole footprint is still findBlobs' to report.
 */
export function splitBlobs(g: Grid, rise: Float32Array, minHeightM = 0.3, minDiamM = MIN_DIAM_M, maxDiamM = MAX_DIAM_M): Blob[] {
  const { w, h, cell } = g;
  const n = w * h;
  // Cells above the edge level, highest first (counting sort on centimetres).
  let top = 0;
  for (let i = 0; i < n; i++) if (rise[i] > top) top = rise[i];
  const levels = Math.floor(top * 100) + 2;
  const count = new Uint32Array(levels + 1);
  for (let i = 0; i < n; i++) if (rise[i] > EDGE_M) count[levels - 1 - Math.floor(rise[i] * 100)]++;
  let total = 0;
  for (let k = 0; k < levels; k++) { const c = count[k]; count[k] = total; total += c; }
  const order = new Uint32Array(total);
  for (let i = 0; i < n; i++) if (rise[i] > EDGE_M) order[count[levels - 1 - Math.floor(rise[i] * 100)]++] = i;

  const parent = new Int32Array(n).fill(-1);
  const peak = new Float32Array(n);
  /** Set once a patch has met another that also stands minHeightM clear: it is a group from then on. */
  const group = new Uint8Array(n);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const out: Blob[] = [];
  let id = 0;
  const peakAt = new Int32Array(n);
  const mark = new Int32Array(n);
  let stamp = 0;
  const emit = (root: number, level: number) => {
    // A patch creeps along the saddle before it meets its neighbour, so its foot is trimmed a
    // little above the meeting level and only the ground still joined to the peak is kept.
    const floor = level + Math.max(SADDLE_TRIM_M, SADDLE_TRIM_SHARE * (peak[root] - level));
    stamp++;
    const cells: number[] = [];
    const stack = [peakAt[root]];
    mark[peakAt[root]] = stamp;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      const y = (i / w) | 0, x = i - y * w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && mark[j] !== stamp && parent[j] >= 0 && rise[j] >= floor) { mark[j] = stamp; stack.push(j); }
      }
    }
    const d = 2 * Math.sqrt((cells.length * cell * cell) / Math.PI);
    if (d < minDiamM || d > maxDiamM) return;
    out.push(measure(g, rise, Uint32Array.from(cells), peak[root] - level, --id, undefined, level));
  };
  for (let q = 0; q < total; q++) {
    const i = order[q], level = rise[i];
    parent[i] = i; peak[i] = level; peakAt[i] = i;
    const y = (i / w) | 0, x = i - y * w;
    for (let dir = 0; dir < 4; dir++) {
      const j = dir === 0 ? (x > 0 ? i - 1 : -1) : dir === 1 ? (x < w - 1 ? i + 1 : -1) : dir === 2 ? (y > 0 ? i - w : -1) : (y < h - 1 ? i + w : -1);
      if (j < 0 || parent[j] < 0) continue;
      let a = find(i), b = find(j);
      if (a === b) continue;
      if (peak[a] < peak[b]) { const t = a; a = b; b = t; }
      const both = peak[b] - level >= minHeightM;
      if (both) {
        if (!group[a]) emit(a, level);
        if (!group[b]) emit(b, level);
      }
      parent[b] = a;
      if (both) group[a] = 1; else group[a] = group[a] | group[b];
    }
  }
  return out;
}

function measure(g: Grid, rise: Float32Array, cells: Uint32Array, peak: number, id: number, _label?: Int32Array, base = 0): Blob {
  const { w, h, cell } = g;
  const n = cells.length;
  let sx = 0, sy = 0, flat = 0;
  for (const i of cells) {
    const y = (i / w) | 0, x = i - y * w;
    sx += x; sy += y;
    if (rise[i] - base >= 0.8 * peak) flat++;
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

  // The level top: its extent on the main axes, and its mean ground height for the clear-side test.
  let ta0 = Infinity, ta1 = -Infinity, tb0 = Infinity, tb1 = -Infinity, topSum = 0, topN = 0;
  for (const i of cells) {
    if (rise[i] - base < 0.8 * peak) continue;
    const y = (i / w) | 0, x = i - y * w;
    const a = (x - mx) * ux + (y - my) * uy, b = -(x - mx) * uy + (y - my) * ux;
    ta0 = Math.min(ta0, a); ta1 = Math.max(ta1, a); tb0 = Math.min(tb0, b); tb1 = Math.max(tb1, b);
    topSum += g.data[i]; topN++;
  }
  const topLevel = topN ? topSum / topN : 0;
  // Clear sides: walk out from the centre to the first cell off the footprint, then average the
  // ground from CLEAR_NEAR_M to CLEAR_FAR_M beyond it. Leaving the grid before CLEAR_NEAR_M is not clear.
  // Footprint membership as a mask over its bounding box only, so no full-size array is made.
  let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
  for (const i of cells) {
    const y = (i / w) | 0, x = i - y * w;
    if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
  }
  const bw = bx1 - bx0 + 1, mask = new Uint8Array(bw * (by1 - by0 + 1));
  for (const i of cells) { const y = (i / w) | 0; mask[(y - by0) * bw + (i - y * w - bx0)] = 1; }
  const inside = (x: number, y: number) => x >= bx0 && x <= bx1 && y >= by0 && y <= by1 && mask[(y - by0) * bw + (x - bx0)] === 1;
  let clear = 0;
  for (let k = 0; k < 8; k++) {
    const t = ang + (k * Math.PI) / 4, dx = Math.cos(t), dy = Math.sin(t);
    let s = 0, gone = false;
    for (;; s++) {
      const x = Math.round(mx + dx * s), y = Math.round(my + dy * s);
      if (x < 0 || y < 0 || x >= w || y >= h) { gone = true; break; }
      if (!inside(x, y)) break;
    }
    if (gone) continue;
    let sumG = 0, nG = 0;
    for (let d = Math.ceil(CLEAR_NEAR_M / cell); d <= Math.floor(CLEAR_FAR_M / cell); d++) {
      const x = Math.round(mx + dx * (s + d)), y = Math.round(my + dy * (s + d));
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      sumG += g.data[y * w + x]; nG++;
    }
    if (nG && topLevel - sumG / nG >= CLEAR_SHARE * peak) clear++;
  }
  const outline = hull(g, cells);
  let hullArea = 0;
  for (let k = 0; k < outline.length; k++) {
    const [x1, y1] = outline[k], [x2, y2] = outline[(k + 1) % outline.length];
    hullArea += x1 * y2 - x2 * y1;
  }
  hullArea = Math.abs(hullArea) / 2;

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
    widthM: (b1 - b0 + 1) * cell,
    axisRad: ang,
    topLengthM: topN ? (ta1 - ta0 + 1) * cell : 0,
    topWidthM: topN ? (tb1 - tb0 + 1) * cell : 0,
    solidity: hullArea > 0 ? Math.min(1, (n * cell * cell) / hullArea) : 1,
    clearSides: clear,
    heightM: peak,
    baseM: base,
    circularity: Math.min(1, n / (Math.PI * rmax * rmax)),
    rectangularity: Math.min(1, n / boxArea),
    elongation: Math.sqrt(l1 / l2),
    flatTop: flat / n,
    ditch,
    ditchRing: dips / 8,
    outline,
  };
}

/** Convex hull of footprint cell corners, thinned to MAX_OUTLINE points, in UTM. */
export function hull(g: Grid, cells: Uint32Array): [number, number][] {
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
