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
 * Fill no-data cells by repeatedly averaging known 8-neighbours, growing inward
 * from the edges of each hole. Returns a new grid.
 */
export function fillNoData(g: Grid): Grid {
  const { w, h } = g;
  const d = new Float32Array(g.data);
  let frontier: number[] = [];
  for (let i = 0; i < d.length; i++) if (Number.isNaN(d[i])) frontier.push(i);
  if (frontier.length === d.length) return withData(g, d.fill(0));
  while (frontier.length) {
    const next: number[] = [];
    const updates: [number, number][] = [];
    for (const i of frontier) {
      const r = (i / w) | 0, c = i - r * w;
      let s = 0, n = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= h || cc >= w) continue;
        const v = d[rr * w + cc];
        if (!Number.isNaN(v)) { s += v; n++; }
      }
      if (n) updates.push([i, s / n]); else next.push(i);
    }
    for (const [i, v] of updates) d[i] = v;
    if (next.length === frontier.length) break;
    frontier = next;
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
