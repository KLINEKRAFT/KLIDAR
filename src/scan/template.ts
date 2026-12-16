import type { Grid } from './grid.js';
import type { Blob } from './blobs.js';

/**
 * Template check (after Davis, Sanger and Lipo 2019): normalised
 * cross-correlation between the terrain around a rise and an ideal cosine dome
 * of the same size. 1 is a perfect dome; values at or below 0 are returned as 0.
 */
export function domeMatch(g: Grid, b: Blob): number {
  const R = Math.max(3, b.diameterM / 2 / g.cell);
  const half = Math.ceil(R * 1.4);
  const cx = (b.cx - g.x0) / g.cell - 0.5, cy = (g.y0 - b.cy) / g.cell - 0.5;
  const t: number[] = [], v: number[] = [], xs: number[] = [], ys: number[] = [];
  for (let y = Math.round(cy - half); y <= Math.round(cy + half); y++) {
    if (y < 0 || y >= g.h) continue;
    for (let x = Math.round(cx - half); x <= Math.round(cx + half); x++) {
      if (x < 0 || x >= g.w) continue;
      const d = Math.hypot(x - cx, y - cy) / R;
      t.push(d < 1 ? 0.5 * (1 + Math.cos(Math.PI * d)) : 0);
      v.push(g.data[y * g.w + x]); xs.push(x); ys.push(y);
    }
  }
  // Remove a planar trend so a slope does not dilute the match.
  detrend(t, v, xs, ys);
  return Math.max(0, ncc(t, v));
}

export function ncc(a: number[], b: number[]): number {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma, db = b[i] - mb;
    sab += da * db; saa += da * da; sbb += db * db;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}

/** Fit and subtract a plane from values whose template weight is zero (the surroundings). */
export function detrend(t: number[], v: number[], xs: number[], ys: number[]): void {
  // Least squares on the ring where the template is 0.
  let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  for (let i = 0; i < v.length; i++) {
    if (t[i] > 0) continue;
    const x = xs[i], y = ys[i], z = v[i];
    n++; sx += x; sy += y; sz += z; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z;
  }
  if (n < 10) return;
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], B = [sxz, syz, sz];
  const s = solve3(A, B);
  if (!s) return;
  for (let i = 0; i < v.length; i++) v[i] -= s[0] * xs[i] + s[1] * ys[i] + s[2];
}

function solve3(A: number[][], B: number[]): number[] | null {
  const m = A.map((r, i) => [...r, B[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 3; r++) if (r !== c) {
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

