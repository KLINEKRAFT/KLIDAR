/** Elevation grid in UTM metres. Row 0 is north; NaN marks no data. */
export interface Grid {
  w: number;
  h: number;
  /** Cell size in metres. */
  cell: number;
  /** UTM easting of the upper-left cell corner. */
  x0: number;
  /** UTM northing of the upper-left cell corner. */
  y0: number;
  zone: number;
  data: Float32Array;
}

export const at = (g: Grid, col: number, row: number): number => g.data[row * g.w + col];

export const withData = (g: Grid, data: Float32Array): Grid => ({ ...g, data });

/** UTM centre of a cell. */
export const cellCenter = (g: Grid, col: number, row: number): [number, number] => [
  g.x0 + (col + 0.5) * g.cell,
  g.y0 - (row + 0.5) * g.cell,
];

/**
 * Fill no-data cells by growing inward from the edges of each hole: each ring
 * takes the mean of its already-known 8-neighbours. Only the cells next to the
 * last ring are visited, so the cost stays linear. Returns a new grid.
 */
export function fillNoData(g: Grid): Grid {
  const { w, h } = g;
  const d = new Float32Array(g.data);
  const queued = new Uint8Array(d.length);
  let ring: number[] = [];
  let missing = 0;
  for (let i = 0; i < d.length; i++) if (Number.isNaN(d[i])) missing++;
  if (!missing) return withData(g, d);
  if (missing === d.length) return withData(g, d.fill(0));
  const neighbours = (i: number, f: (j: number) => void) => {
    const r = (i / w) | 0, c = i - r * w;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && cc >= 0 && rr < h && cc < w) f(rr * w + cc);
    }
  };
  // First ring: no-data cells touching real data.
  for (let i = 0; i < d.length; i++) {
    if (!Number.isNaN(d[i])) continue;
    let touches = false;
    neighbours(i, (j) => { if (!Number.isNaN(d[j])) touches = true; });
    if (touches) { ring.push(i); queued[i] = 1; }
  }
  while (ring.length) {
    const vals = ring.map((i) => {
      let s = 0, n = 0;
      neighbours(i, (j) => { const v = d[j]; if (!Number.isNaN(v)) { s += v; n++; } });
      return s / n;
    });
    ring.forEach((i, k) => { d[i] = vals[k]; });
    const next: number[] = [];
    for (const i of ring) neighbours(i, (j) => { if (!queued[j] && Number.isNaN(d[j])) { queued[j] = 1; next.push(j); } });
    ring = next;
  }
  return withData(g, d);
}

/** 3 x 3 mean smoothing; edges use the cells that exist. Returns a new grid. */
export function smooth3(g: Grid): Grid {
  const { w, h, data } = g;
  const out = new Float32Array(data.length);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let s = 0, n = 0;
    for (let dr = -1; dr <= 1; dr++) {
      const rr = r + dr;
      if (rr < 0 || rr >= h) continue;
      for (let dc = -1; dc <= 1; dc++) {
        const cc = c + dc;
        if (cc < 0 || cc >= w) continue;
        s += data[rr * w + cc]; n++;
      }
    }
    out[r * w + c] = s / n;
  }
  return withData(g, out);
}
