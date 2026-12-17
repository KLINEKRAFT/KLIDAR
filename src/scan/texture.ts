import type { Grid } from './grid.js';
import type { Blob } from './blobs.js';
import type { Penalty } from './context.js';

/**
 * Surface texture: how far the raw lidar on a rise departs from a smooth curved surface. A stack of round
 * bales, a brush pile, a rubble heap or a pile of fill reads lumpy at 1 m; an earthwork, however tall or
 * steep, has been worn smooth. Each cell is compared with the least-squares quadratic through its 5 x 5
 * window, so a dome's own curvature is not counted, and the texture is the median difference scaled to
 * match an RMS (times 1.4826), so a ditch edge or a cut crossing part of the rise does not count as lumps.
 *
 * On the benchmark (engine 0.12.3) every labelled mound under 40 m across read 2.2 cm or less. Of the
 * background possibilities scoring 75 or more, 22 of 50 read over 2.5 cm, and the round piles that led the
 * Illinois River scans (2026-12-16) read 4.2 to 7 cm.
 */
export const TEXTURE_FROM_M = 0.025;
export const TEXTURE_FULL_M = 0.05;
export const TEXTURE_WEIGHT = 0.35;
/**
 * Only the body of the rise is read: cells standing at least this share of its height above its foot. The
 * foot is where a rise meets field edges, ditches, cut banks and pads, whose sharp breaks are not lumps.
 */
export const TEXTURE_BODY_SHARE = 0.25;
/** A rise with fewer measurable cells than this is not judged (mostly no-data). */
const MIN_CELLS = 12;

/** Weights of the centre value of the quadratic (1, x, y, x2, xy, y2) fitted to a 5 x 5 window. */
export const QUAD_CENTRE: Float64Array = (() => {
  const rows: number[][] = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) rows.push([1, dx, dy, dx * dx, dx * dy, dy * dy]);
  const n = 6;
  // Normal matrix, then its inverse by Gauss-Jordan; the centre estimate is the constant term.
  const m = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)), ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    const d = m[c][c];
    for (let k = 0; k < 2 * n; k++) m[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c]; for (let k = 0; k < 2 * n; k++) m[r][k] -= f * m[c][k]; }
  }
  const inv0 = m[0].slice(n);
  return Float64Array.from(rows, (r) => r.reduce((s, v, j) => s + inv0[j] * v, 0));
})();

/**
 * Texture of a rise in metres, read from the raw grid (before filling and smoothing). Windows that touch
 * no-data or the grid edge are skipped, and so is the foot of the rise (TEXTURE_BODY_SHARE). Null when too few cells can be measured.
 */
export function surfaceTexture(raw: Grid, b: Pick<Blob, 'cells' | 'heightM' | 'baseM'>, rise: Float32Array): number | null {
  const { w, h, data } = raw;
  const floor = b.baseM + TEXTURE_BODY_SHARE * b.heightM;
  const diffs: number[] = [];
  for (const i of b.cells) {
    if (rise[i] < floor) continue;
    const y = (i / w) | 0, x = i - y * w;
    if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
    let est = 0, k = 0, bad = false;
    for (let dy = -2; dy <= 2 && !bad; dy++) for (let dx = -2; dx <= 2; dx++) {
      const v = data[i + dy * w + dx];
      if (Number.isNaN(v)) { bad = true; break; }
      est += QUAD_CENTRE[k++] * v;
    }
    if (bad) continue;
    diffs.push(Math.abs(data[i] - est));
  }
  if (diffs.length < MIN_CELLS) return null;
  diffs.sort((a, c) => a - c);
  return 1.4826 * diffs[diffs.length >> 1];
}

/** The lumpy-surface look-alike: none up to TEXTURE_FROM_M, rising to TEXTURE_WEIGHT at TEXTURE_FULL_M. */
export function texturePenalty(raw: Grid, b: Pick<Blob, 'cells' | 'heightM' | 'baseM'>, rise: Float32Array): Penalty | null {
  const t = surfaceTexture(raw, b, rise);
  if (t === null || t <= TEXTURE_FROM_M) return null;
  const share = Math.min(1, (t - TEXTURE_FROM_M) / (TEXTURE_FULL_M - TEXTURE_FROM_M));
  const weight = Math.round(TEXTURE_WEIGHT * share * 1000) / 1000;
  return { kind: 'rough-surface', weight, note: `Lumpy surface, ${(t * 100).toFixed(1)} cm off a smooth curve (earthworks read under 2.5 cm): likely bales, brush, rubble or fill` };
}
