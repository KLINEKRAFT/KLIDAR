import type { Grid } from './grid.js';

/**
 * Box mean of side 2r+1 cells around each cell (radius in metres), using an
 * integral image so the cost does not depend on the radius. Edges average the
 * cells that exist.
 */
export function meanFilter(g: Grid, radiusM: number): Float32Array {
  const { w, h, data } = g;
  const r = Math.max(1, Math.round(radiusM / g.cell));
  const W = w + 1;
  const sat = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      sat[(y + 1) * W + x + 1] = sat[y * W + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const s = sat[y1 * W + x1] - sat[y0 * W + x1] - sat[y1 * W + x0] + sat[y0 * W + x0];
      out[y * w + x] = s / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

/**
 * Simple local relief model: elevation minus its local mean (after RVT's
 * "simple local relief model", Kokalj and Hesse 2017). Positive values are rises.
 */
export function localRelief(g: Grid, radiusM: number): Float32Array {
  const m = meanFilter(g, radiusM);
  const out = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) out[i] = g.data[i] - m[i];
  return out;
}

/**
 * Binary min-heap of (priority, index) on preallocated typed arrays. A scan pushes
 * every cell once, millions of times, so nothing is allocated per step. `pop`
 * returns the index and leaves its priority in `top`.
 */
export class Heap {
  private p: Float64Array;
  private v: Int32Array;
  private n = 0;
  /** Priority of the entry the last pop returned. */
  top = 0;
  constructor(capacity = 1024) {
    this.p = new Float64Array(Math.max(1, capacity));
    this.v = new Int32Array(Math.max(1, capacity));
  }
  get size() { return this.n; }
  push(pri: number, val: number) {
    if (this.n === this.v.length) this.grow();
    const p = this.p, v = this.v;
    let i = this.n++;
    p[i] = pri; v[i] = val;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (p[j] <= p[i]) break;
      const tp = p[i]; p[i] = p[j]; p[j] = tp;
      const tv = v[i]; v[i] = v[j]; v[j] = tv;
      i = j;
    }
  }
  pop(): number {
    const p = this.p, v = this.v;
    this.top = p[0];
    const out = v[0];
    const last = --this.n;
    if (last > 0) {
      p[0] = p[last]; v[0] = v[last];
      let i = 0;
      for (;;) {
        const a = 2 * i + 1, b = a + 1;
        let m = i;
        if (a < last && p[a] < p[m]) m = a;
        if (b < last && p[b] < p[m]) m = b;
        if (m === i) break;
        const tp = p[i]; p[i] = p[m]; p[m] = tp;
        const tv = v[i]; v[i] = v[m]; v[m] = tv;
        i = m;
      }
    }
    return out;
  }
  private grow() {
    const p = new Float64Array(this.p.length * 2); p.set(this.p); this.p = p;
    const v = new Int32Array(this.v.length * 2); v.set(this.v); this.v = v;
  }
}

/**
 * Flipped terrain (after Iowa's LiDAR Surveyor): invert the surface so rises
 * become pits, fill pits with a priority flood from the grid edge, and return
 * the fill depth, which is each cell's height above the level where its rise
 * would "spill" on the original surface.
 */
export function riseHeight(g: Grid): Float32Array {
  const { w, h, data } = g;
  const n = w * h;
  const filled = new Float32Array(n);
  const done = new Uint8Array(n);
  const heap = new Heap(n);
  const seed = (i: number) => { if (!done[i]) { done[i] = 1; filled[i] = -data[i]; heap.push(filled[i], i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (heap.size) {
    const i = heap.pop(), lvl = heap.top;
    const y = (i / w) | 0, x = i - y * w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
      const j = yy * w + xx;
      if (done[j]) continue;
      done[j] = 1;
      filled[j] = Math.max(-data[j], lvl);
      heap.push(filled[j], j);
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = filled[i] + data[i];
  return out;
}
