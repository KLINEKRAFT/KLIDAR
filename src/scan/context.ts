import type { Grid } from './grid';
import type { Blob } from './blobs';
import { Heap } from './relief';

export type PenaltyKind = 'drainage' | 'mima-field' | 'flat-pad' | 'linear-ridge' | 'tree-throw';
export interface Penalty { kind: PenaltyKind; weight: number }

/** Upslope area (m2) at or above which a cell counts as a channel. */
export const CHANNEL_M2 = 20000;
/** Distance beyond a rise's edge searched for a channel, in metres. */
export const CHANNEL_REACH_M = 5;
export const MIMA_RADIUS_M = 80;
export const MIMA_MIN_NEIGHBOURS = 5;

/**
 * D8 flow accumulation (upslope area in m2) on the depression-filled surface.
 * Flats are given a tiny gradient by the fill so water always reaches the edge.
 */
export function flowAccumulation(g: Grid): Float32Array {
  const { w, h, data } = g;
  const n = w * h;
  const filled = new Float32Array(n);
  const done = new Uint8Array(n);
  const order = new Uint32Array(n);
  let k = 0;
  const heap = new Heap();
  const EPS = 1e-4;
  const seed = (i: number) => { if (!done[i]) { done[i] = 1; filled[i] = data[i]; heap.push(filled[i], i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (heap.size) {
    const [lvl, i] = heap.pop();
    order[k++] = i;
    const y = (i / w) | 0, x = i - y * w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
      const j = yy * w + xx;
      if (done[j]) continue;
      done[j] = 1;
      filled[j] = Math.max(data[j], lvl + EPS);
      heap.push(filled[j], j);
    }
  }
  const acc = new Float32Array(n).fill(g.cell * g.cell);
  for (let q = n - 1; q >= 0; q--) {
    const i = order[q];
    const y = (i / w) | 0, x = i - y * w;
    let best = -1, drop = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
      const j = yy * w + xx;
      const s = (filled[i] - filled[j]) / (dx && dy ? Math.SQRT2 : 1);
      if (s > drop) { drop = s; best = j; }
    }
    if (best >= 0) acc[best] += acc[i];
  }
  return acc;
}

/** Context checks for the common things that look like mounds but are not. */
export function penalties(g: Grid, b: Blob, all: Blob[], flow: Float32Array): Penalty[] {
  const out: Penalty[] = [];
  const { w, h, cell } = g;
  const mx = (b.cx - g.x0) / cell - 0.5, my = (g.y0 - b.cy) / cell - 0.5;
  const rEdge = b.lengthM / 2 / cell;
  const reach = rEdge + CHANNEL_REACH_M / cell;

  // Drainage: a channel runs through or right beside the rise (pond dams).
  let maxFlow = 0;
  let nearMin = Infinity, nearSum = 0, nn = 0, farSum = 0, nf = 0;
  const R = Math.ceil(reach + 12);
  const inBlob = new Set(b.cells);
  for (let y = Math.max(0, Math.floor(my - R)); y <= Math.min(h - 1, Math.ceil(my + R)); y++) {
    for (let x = Math.max(0, Math.floor(mx - R)); x <= Math.min(w - 1, Math.ceil(mx + R)); x++) {
      const i = y * w + x;
      const d = Math.hypot(x - mx, y - my);
      if (d <= reach && flow[i] > maxFlow) maxFlow = flow[i];
      if (inBlob.has(i)) continue;
      const out_ = d - b.diameterM / 2 / cell;
      if (out_ >= 1 && out_ <= 10) { nearSum += g.data[i]; nn++; nearMin = Math.min(nearMin, g.data[i]); }
      else if (out_ > 12) { farSum += g.data[i]; nf++; }
    }
  }
  if (maxFlow >= CHANNEL_M2) out.push({ kind: 'drainage', weight: 0.6 });

  // Natural mound field: many look-alike rises close by.
  const twins = all.filter((o) => o !== b
    && Math.hypot(o.cx - b.cx, o.cy - b.cy) <= MIMA_RADIUS_M
    && Math.abs(o.diameterM - b.diameterM) <= 0.4 * b.diameterM
    && Math.abs(o.heightM - b.heightM) <= 0.5 * b.heightM).length;
  if (twins >= MIMA_MIN_NEIGHBOURS) out.push({ kind: 'mima-field', weight: Math.min(0.6, 0.25 + 0.05 * twins) });

  // House or well pad: square sides and a flat top.
  if (b.rectangularity > 0.85 && b.flatTop > 0.5) out.push({ kind: 'flat-pad', weight: 0.35 });

  // Terrace or berm: long and narrow.
  if (b.elongation > 3) out.push({ kind: 'linear-ridge', weight: 0.4 });

  // Tree throw: a small rise with a pit on one side (not a ring ditch all round).
  if (b.diameterM < 16 && nn && nf) {
    const far = farSum / nf, near = nearSum / nn;
    const pit = far - nearMin, ring = far - near;
    if (pit > 0.3 * b.heightM && pit > 0.2 && ring < pit / 2) out.push({ kind: 'tree-throw', weight: 0.4 });
  }
  return out;
}
