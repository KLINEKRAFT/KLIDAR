// The ridge pass: long, narrow, winding ridges such as effigy mounds. The dome scorer cannot see these.
// It drops them as too large when they are joined up, and penalises the pieces left as terraces, tree
// throws and pits. A ridge is a crest, so it is found from the surface's curvature across it, and judged
// on length, narrowness and how often it bends. A single straight or gently curved bank never qualifies.
import type { Grid } from './grid.js';
import { hull } from './blobs.js';
import { Heap, meanFilter } from './relief.js';
import { distanceToLine, type RoadUtm } from './roads.js';

export const RIDGE_ALT = 'Possible effigy or linear earthwork';

/** Scale of the curvature test: about the half-width of an effigy's body. */
export const RIDGE_SIGMA_M = 1.5;
/** Curvature across a crest, in 1/m: the surface must bend down at least this fast either side of it. */
export const RIDGE_CURVATURE = 0.06;
/** Along a crest the surface must bend no more than this share as much, or it is a peak, not a ridge. */
export const RIDGE_ALONG_SHARE = 0.4;
/** Fewest cells in a ridge to be measured at all. */
export const RIDGE_MIN_CELLS = 40;
export const RIDGE_MIN_LENGTH_M = 100;
export const RIDGE_MAX_WIDTH_M = 6;
/** Bend added up along the centreline, in degrees, and per metre of it. Gentle arcs and straight banks fall short. */
export const RIDGE_MIN_TURNING_DEG = 540;
export const RIDGE_MIN_BEND_DEG_PER_M = 2.5;
/** The centreline is sampled this far apart when its bends are added up. */
export const RIDGE_STEP_M = 5;
/** A ridge whose centreline stays this near a mapped road for half its length or more is a road bank. */
export const RIDGE_ROAD_REACH_M = 8;
export const RIDGE_ROAD_SHARE = 0.5;
/**
 * A ridge whose centreline stays this near open water for half its length or more is a bank or levee. Banks wind
 * for hundreds of metres beside a river or creek, and the benchmark's background ground gave two such false effigies
 * in 13.6 km2. They sat 4 to 14 m from the water; Serpent Mound is never nearer than 49 m.
 */
export const RIDGE_WATER_REACH_M = 20;
export const RIDGE_WATER_SHARE = 0.5;
/** Ground this far around the crest is compared with it for its height. */
const RELIEF_RADIUS_M = 8;
/** Highest score a ridge can get: the ridge pass is new and has few known effigies to be checked against. */
export const RIDGE_MAX_SCORE = 75;
export const MAX_RIDGES = 5;

export interface Ridge {
  /** UTM centre of the centreline. */
  cx: number;
  cy: number;
  /** Longest path along the ridge, in metres. */
  lengthM: number;
  /** Ridge area over that length. */
  widthM: number;
  /** Bend added up along the centreline, in degrees. */
  turningDeg: number;
  bendPerM: number;
  /** How far the crest stands above the ground within 8 m, in metres. */
  reliefM: number;
  /** UTM centreline, about RIDGE_STEP_M apart. */
  path: [number, number][];
  /** UTM outline of the whole ridge (convex hull). */
  outline: [number, number][];
}

function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(3 * sigma));
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) a += k[i + r] * src[y * w + Math.min(w - 1, Math.max(0, x + i))];
    tmp[y * w + x] = a;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0;
    for (let i = -r; i <= r; i++) a += k[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x];
    out[y * w + x] = a;
  }
  return out;
}

/** Cells on a crest: the surface curves down across them at RIDGE_CURVATURE or more, and much less along them. */
function crestMask(g: Grid): Uint8Array {
  const { w, h, cell } = g;
  const z = blur(g.data, w, h, RIDGE_SIGMA_M / cell);
  const margin = Math.ceil((3 * RIDGE_SIGMA_M) / cell) + 1;
  const mask = new Uint8Array(w * h);
  const scale = 1 / (cell * cell);
  for (let y = margin; y < h - margin; y++) for (let x = margin; x < w - margin; x++) {
    const i = y * w + x;
    const dxx = (z[i + 1] - 2 * z[i] + z[i - 1]) * scale;
    const dyy = (z[i + w] - 2 * z[i] + z[i - w]) * scale;
    const dxy = ((z[i + w + 1] - z[i + w - 1] - z[i - w + 1] + z[i - w - 1]) / 4) * scale;
    const mean = (dxx + dyy) / 2, spread = Math.hypot((dxx - dyy) / 2, dxy);
    const across = mean - spread, along = mean + spread;
    if (across < -RIDGE_CURVATURE && along > RIDGE_ALONG_SHARE * across) mask[i] = 1;
  }
  return mask;
}

/** 8-connected groups of mask cells with at least `min` cells. */
function groups(mask: Uint8Array, w: number, h: number, min: number): number[][] {
  const seen = new Uint8Array(mask.length), out: number[][] = [];
  for (let s = 0; s < mask.length; s++) {
    if (seen[s] || !mask[s]) continue;
    const cells: number[] = [], stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      const y = (i / w) | 0, x = i - y * w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if ((!dx && !dy) || yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
        const j = yy * w + xx;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (cells.length >= min) out.push(cells);
  }
  return out;
}

/** The longest shortest-path through a group, found by two sweeps: the centreline of a thin ribbon. Cells in grid units. */
function longestPath(cells: number[], w: number, slot: Int32Array): { length: number; path: number[] } {
  cells.forEach((c, k) => { slot[c] = k; });
  const sweep = (src: number) => {
    const dist = new Float64Array(cells.length).fill(Infinity), parent = new Int32Array(cells.length).fill(-1);
    const heap = new Heap(cells.length);
    dist[slot[src]] = 0;
    heap.push(0, src);
    while (heap.size) {
      const i = heap.pop(), d = heap.top, k = slot[i];
      if (d > dist[k]) continue;
      const y = (i / w) | 0, x = i - y * w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const j = (y + dy) * w + x + dx;
        const kj = j >= 0 ? slot[j] : -1;
        if (kj < 0 || cells[kj] !== j) continue;
        const nd = d + Math.hypot(dx, dy);
        if (nd < dist[kj]) { dist[kj] = nd; parent[kj] = k; heap.push(nd, j); }
      }
    }
    let far = 0;
    for (let k = 0; k < dist.length; k++) if (dist[k] !== Infinity && dist[k] > dist[far]) far = k;
    return { far, length: dist[far], parent };
  };
  const first = sweep(cells[0]);
  const second = sweep(cells[first.far]);
  const path: number[] = [];
  for (let k = second.far; k >= 0; k = second.parent[k]) path.push(cells[k]);
  for (const c of cells) slot[c] = -1;
  return { length: second.length, path };
}

/** Samples a path (grid cells) about stepM apart, in UTM. */
function sample(g: Grid, path: number[], stepM: number): [number, number][] {
  const at = (i: number): [number, number] => [g.x0 + ((i % g.w) + 0.5) * g.cell, g.y0 - (((i / g.w) | 0) + 0.5) * g.cell];
  const out: [number, number][] = [at(path[0])];
  let walked = 0, prev = out[0];
  for (let k = 1; k < path.length; k++) {
    const p = at(path[k]);
    walked += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
    if (walked >= stepM) { out.push(p); walked = 0; }
  }
  if (walked > 0) out.push(prev);
  return out;
}

/** Bend added up along a sampled line, in degrees. */
function turning(line: [number, number][]): number {
  let total = 0;
  for (let k = 2; k < line.length; k++) {
    const a = Math.atan2(line[k - 1][1] - line[k - 2][1], line[k - 1][0] - line[k - 2][0]);
    const b = Math.atan2(line[k][1] - line[k - 1][1], line[k][0] - line[k - 1][0]);
    let d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    total += Math.abs(d);
  }
  return (total * 180) / Math.PI;
}

/**
 * Ridges that are long, narrow and wind. Takes the cleaned grid. Roads are optional: a winding bank along
 * a mapped road is road fill, not an effigy. `openWater` is asked for at most once, and only when a ridge has
 * passed every other check: it should give a mask of every water surface of any size, river or pond, because a
 * winding bank beside water is a bank.
 */
export function findRidges(g: Grid, roads: RoadUtm[] = [], openWater?: () => Uint8Array): Ridge[] {
  const { w, h, cell } = g;
  const around = meanFilter(g, RELIEF_RADIUS_M);
  const slot = new Int32Array(w * h).fill(-1);
  const out: Ridge[] = [];
  let water: Uint8Array | undefined;
  const besideWater = (line: [number, number][]): boolean => {
    if (!openWater) return false;
    water ??= openWater();
    const r = Math.ceil(RIDGE_WATER_REACH_M / cell);
    let near = 0;
    for (const [x, y] of line) {
      const col = Math.floor((x - g.x0) / cell), row = Math.floor((g.y0 - y) / cell);
      let hit = false;
      for (let yy = Math.max(0, row - r); yy <= Math.min(h - 1, row + r) && !hit; yy++) {
        for (let xx = Math.max(0, col - r); xx <= Math.min(w - 1, col + r); xx++) {
          if (water[yy * w + xx] && Math.hypot(xx - col, yy - row) * cell <= RIDGE_WATER_REACH_M) { hit = true; break; }
        }
      }
      if (hit) near++;
    }
    return near / line.length >= RIDGE_WATER_SHARE;
  };
  for (const cells of groups(crestMask(g), w, h, RIDGE_MIN_CELLS)) {
    const { length, path } = longestPath(cells, w, slot);
    const lengthM = length * cell;
    if (lengthM < RIDGE_MIN_LENGTH_M) continue;
    const widthM = (cells.length * cell * cell) / lengthM;
    if (widthM > RIDGE_MAX_WIDTH_M) continue;
    const line = sample(g, path, RIDGE_STEP_M);
    const turningDeg = turning(line);
    const bendPerM = turningDeg / lengthM;
    if (turningDeg < RIDGE_MIN_TURNING_DEG || bendPerM < RIDGE_MIN_BEND_DEG_PER_M) continue;
    if (roads.length) {
      const near = line.filter(([x, y]) => roads.some((r) => distanceToLine(x, y, r.line) <= RIDGE_ROAD_REACH_M)).length;
      if (near / line.length >= RIDGE_ROAD_SHARE) continue;
    }
    if (besideWater(line)) continue;
    let relief = 0;
    for (const i of path) relief += g.data[i] - around[i];
    let sx = 0, sy = 0;
    for (const [x, y] of line) { sx += x; sy += y; }
    out.push({
      cx: sx / line.length, cy: sy / line.length, lengthM, widthM, turningDeg, bendPerM,
      reliefM: relief / path.length, path: line, outline: hull(g, Uint32Array.from(cells)),
    });
  }
  return out.sort((a, b) => b.lengthM - a.lengthM).slice(0, MAX_RIDGES);
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Score 0 to 100 from length, how often it bends, narrowness and height. Held at RIDGE_MAX_SCORE. */
export function scoreRidge(r: Ridge): { score: number; evidence: string[]; alt: string } {
  const long = clamp((r.lengthM - RIDGE_MIN_LENGTH_M) / 200);
  const bends = clamp((r.bendPerM - RIDGE_MIN_BEND_DEG_PER_M) / 2.5);
  const narrow = clamp((8 - r.widthM) / 4);
  const high = clamp((r.reliefM - 0.15) / 0.35);
  const raw = Math.round(100 * (0.3 * long + 0.3 * bends + 0.2 * narrow + 0.2 * high));
  const evidence = [
    `Winding ridge about ${Math.round(r.lengthM)} m long and ${Math.round(r.widthM)} m wide`,
    `Bends ${Math.round(r.turningDeg)} degrees along its length`,
    `Crest stands ${r.reliefM.toFixed(1)} m above the ground around it`,
    'A long, narrow, winding ridge can be an effigy mound or a natural or modern feature; it is not a confirmed site',
  ];
  if (raw > RIDGE_MAX_SCORE) evidence.push(`Score held at ${RIDGE_MAX_SCORE}: the ridge check is new and has few known effigies to be tested against`);
  return { score: Math.min(raw, RIDGE_MAX_SCORE), evidence, alt: RIDGE_ALT };
}

/** Distance in metres from a point to the nearest part of a ridge's centreline. */
export function distanceToRidge(x: number, y: number, r: Ridge): number {
  return distanceToLine(x, y, r.path);
}
