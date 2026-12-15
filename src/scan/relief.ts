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
 * Four-ary min-heap with Float32 priorities and a fixed capacity, for the priority floods
 * (riseHeight, flowAccumulation). Every priority they push is read from a Float32Array, so the
 * narrower type compares exactly as Float64 would; a flood's result does not depend on the order in
 * which equal priorities come out. Half the memory traffic of Heap and a shallower tree.
 */
export class FloodHeap {
  private p: Float32Array;
  private v: Int32Array;
  private n = 0;
  /** Priority of the entry the last pop returned. */
  top = 0;
  constructor(capacity: number) {
    this.p = new Float32Array(Math.max(1, capacity));
    this.v = new Int32Array(Math.max(1, capacity));
  }
  get size() { return this.n; }
  push(pri: number, val: number) {
    const p = this.p, v = this.v;
    let i = this.n++;
    while (i > 0) {
      const j = (i - 1) >> 2;
      if (p[j] <= pri) break;
      p[i] = p[j]; v[i] = v[j];
      i = j;
    }
    p[i] = pri; v[i] = val;
  }
  pop(): number {
    const p = this.p, v = this.v;
    this.top = p[0];
    const out = v[0];
    const last = --this.n;
    if (last > 0) {
      const pri = p[last], val = v[last];
      let i = 0;
      for (;;) {
        const a = 4 * i + 1;
        if (a >= last) break;
        let m = a, mp = p[a];
        const end = Math.min(a + 4, last);
        for (let c = a + 1; c < end; c++) if (p[c] < mp) { mp = p[c]; m = c; }
        if (mp >= pri) break;
        p[i] = mp; v[i] = v[m];
        i = m;
      }
      p[i] = pri; v[i] = val;
    }
    return out;
  }
}

/**
 * Flipped terrain (after Iowa's LiDAR Surveyor): invert the surface so rises
 * become pits, fill pits with a priority flood from the grid edge, and return
 * the fill depth, which is each cell's height above the level where its rise
 * would "spill" on the original surface.
 */
export function riseHeight(g: Grid): Float32Array {
  // The fill of the flipped surface is its reconstruction by erosion from the grid edge (Vincent's
  // hybrid algorithm: a forward and a backward raster pass, then a queue for what they missed). It
  // gives the same fill as a priority flood, cell for cell, with no heap.
  const { w, h, data } = g;
  const n = w * h;
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = -data[i];
  const F = new Float32Array(n).fill(Infinity);
  for (let x = 0; x < w; x++) { F[x] = f[x]; F[(h - 1) * w + x] = f[(h - 1) * w + x]; }
  for (let y = 0; y < h; y++) { F[y * w] = f[y * w]; F[y * w + w - 1] = f[y * w + w - 1]; }
  // Forward pass: neighbours above and to the left.
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let m = F[i];
      const a = i - w;
      if (F[a - 1] < m) m = F[a - 1];
      if (F[a] < m) m = F[a];
      if (F[a + 1] < m) m = F[a + 1];
      if (F[i - 1] < m) m = F[i - 1];
      F[i] = m > f[i] ? m : f[i];
    }
  }
  // Backward pass: neighbours below and to the right; cells that can still lower a neighbour are queued.
  let q = new Int32Array(Math.max(1024, w + h));
  let head = 0, tail = 0, count = 0;
  const enqueue = (i: number) => {
    if (count === q.length) {
      const bigger = new Int32Array(q.length * 2);
      for (let k = 0; k < count; k++) bigger[k] = q[(head + k) % q.length];
      q = bigger; head = 0; tail = count;
    }
    q[tail] = i; tail = (tail + 1) % q.length; count++;
  };
  for (let y = h - 2; y >= 1; y--) {
    for (let x = w - 2; x >= 1; x--) {
      const i = y * w + x;
      let m = F[i];
      const b = i + w;
      if (F[b - 1] < m) m = F[b - 1];
      if (F[b] < m) m = F[b];
      if (F[b + 1] < m) m = F[b + 1];
      if (F[i + 1] < m) m = F[i + 1];
      const v = m > f[i] ? m : f[i];
      F[i] = v;
      for (const j of [i + 1, b - 1, b, b + 1]) {
        if (F[j] > v && F[j] > f[j]) { enqueue(i); break; }
      }
    }
  }
  // Propagate: a cell lowers any neighbour still standing above both it and that neighbour's own ground.
  while (count) {
    const i = q[head]; head = (head + 1) % q.length; count--;
    const v = F[i];
    const y = (i / w) | 0, x = i - y * w;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if ((!dx && !dy) || xx < 0 || xx >= w) continue;
        const j = yy * w + xx;
        if (F[j] > v && F[j] !== f[j]) {
          F[j] = v > f[j] ? v : f[j];
          enqueue(j);
        }
      }
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = F[i] + data[i];
  return out;
}
