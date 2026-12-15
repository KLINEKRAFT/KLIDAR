import type { Grid } from './grid.js';
import { toUtm } from '../geo/utm.js';

/**
 * Ponds, as look-alikes: a pond dam or the spoil from digging a pond is a rise
 * right at the water's edge. Two independent sources:
 *  - the lidar itself: a farm pond's water reads as a very smooth, level surface
 *    sunk below the ground around it (about 2 to 4 mm of roughness against 6 to
 *    10 mm on a ploughed field, measured on 1 m 3DEP near Spiro);
 *  - USGS NHD lake, pond and reservoir outlines, which are often 5 to 15 m off
 *    and sometimes out of date, so they are only checked within a margin.
 */

/** NHD large-scale waterbodies (USGS National Map). */
export const NHD_WATERBODY_URL = 'https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/12';
/** NHD feature types kept: 390 lake or pond, 436 reservoir. Swamps and estuaries are not ponds. */
const POND_FTYPES = new Set([390, 436]);

export interface WaterOptions {
  /** Roughness, metres RMS about a 5 m mean, below which a cell may be water. */
  roughM?: number;
  /** Smallest and largest pond surface, m2: below is a puddle or a smooth patch, above is a river or lake. */
  minM2?: number;
  maxM2?: number;
  /** Most the surface may vary in height, metres (5th to 95th percentile). */
  levelRangeM?: number;
  /** Steepest tilt of the surface's best-fit plane, metres per metre: water lies level. */
  maxTilt?: number;
  /** Share of the ground 3 to 8 m out that must stand at least 15 cm above the surface. */
  ringAbove?: number;
}

const DEFAULTS: Required<WaterOptions> = { roughM: 0.004, minM2: 100, maxM2: 50000, levelRangeM: 0.3, maxTilt: 0.0035, ringAbove: 0.2 };
/** Box half-width, cells, for the roughness (a 5 x 5 mean, twice). */
const BOX = 2;

/**
 * Separable box mean over (2r+1) square cells, edges clamped, written back over `a`.
 * `tmp` is scratch of the same size. Working in place keeps a 2048 x 2048 scan to three
 * full-size arrays here instead of eight (KL-010).
 */
function boxMeanInPlace(a: Float64Array, tmp: Float64Array, w: number, h: number, r: number): void {
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += a[y * w + Math.min(w - 1, Math.max(0, x + k))];
    tmp[y * w + x] = s / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
    a[y * w + x] = s / n;
  }
}

/** Square dilation of a 0/1 mask by r cells. */
function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r) && !v; k++) v = m[y * w + k];
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r) && !v; k++) v = tmp[k * w + x];
    out[y * w + x] = v;
  }
  return out;
}

/** Slope, per cell, of the least-squares plane through the cells' heights. */
function tilt(cells: number[], data: Float32Array, w: number): number {
  let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  const z0 = data[cells[0]];
  for (const i of cells) {
    const y = (i / w) | 0, x = i - y * w, z = data[i] - z0;
    n++; sx += x; sy += y; sz += z; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z;
  }
  // Centre the sums, then solve the 2 x 2 normal equations for the x and y gradients.
  const cxx = sxx - (sx * sx) / n, cyy = syy - (sy * sy) / n, cxy = sxy - (sx * sy) / n;
  const cxz = sxz - (sx * sz) / n, cyz = syz - (sy * sz) / n;
  const det = cxx * cyy - cxy * cxy;
  if (Math.abs(det) < 1e-9) return 0;
  return Math.hypot((cxz * cyy - cyz * cxy) / det, (cyz * cxx - cxz * cxy) / det);
}

/** The mask with every hole filled: cells not reachable from the box edge through non-mask cells. */
function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(w * h), stack = new Int32Array(w * h);
  let top = 0;
  const seed = (i: number) => { if (!m[i] && !outside[i]) { outside[i] = 1; stack[top++] = i; } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (top) {
    const i = stack[--top], y = (i / w) | 0, x = i - y * w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y < h - 1) seed(i + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

const pct = (sorted: Float32Array, p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

/**
 * 1 where the lidar shows a pond-like water surface: a smooth, level patch of
 * pond size with the ground around it standing higher. Reads the raw grid, so
 * no-data (NaN) is never taken for water.
 */
export function waterMask(g: Grid, opts: WaterOptions = {}): Uint8Array {
  const o = { ...DEFAULTS, ...opts };
  const { w, h, data } = g;
  const n = w * h, a = g.cell * g.cell;
  // Three full-size work arrays, reused in turn. The arithmetic and its order are unchanged.
  const tmp = new Float64Array(n), z = new Float64Array(n), work = new Float64Array(n);
  const smooth = new Uint8Array(n);
  // 1. Cells with no-data within two box widths cannot be judged: mark them in `smooth` for now.
  for (let i = 0; i < n; i++) work[i] = Number.isNaN(data[i]) ? 1 : 0;
  boxMeanInPlace(work, tmp, w, h, BOX);
  boxMeanInPlace(work, tmp, w, h, BOX);
  for (let i = 0; i < n; i++) smooth[i] = work[i] ? 0 : 1;
  // 2. Roughness: the mean squared difference from the local mean.
  for (let i = 0; i < n; i++) { const v = data[i]; z[i] = Number.isNaN(v) ? 0 : v; work[i] = z[i]; }
  boxMeanInPlace(work, tmp, w, h, BOX);
  for (let i = 0; i < n; i++) work[i] = (z[i] - work[i]) ** 2;
  boxMeanInPlace(work, tmp, w, h, BOX);
  const lim = o.roughM * o.roughM;
  for (let i = 0; i < n; i++) if (smooth[i] && !(work[i] < lim)) smooth[i] = 0;

  const out = new Uint8Array(n);
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  let next = 0;
  // The smooth core loses about 2 * BOX cells at the shore; grow it back over cells at the water level.
  const grow = 2 * BOX + 1;
  const ringIn = Math.max(1, Math.round(3 / g.cell)) + grow, ringOut = Math.max(2, Math.round(8 / g.cell)) + grow;
  for (let s = 0; s < n; s++) {
    if (!smooth[s] || label[s]) continue;
    // Flood one 4-connected smooth patch.
    const id = ++next;
    let top = 0, len = 0;
    const cells: number[] = [];
    label[s] = id; stack[top++] = s;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (top) {
      const i = stack[--top];
      cells.push(i); len++;
      const y = (i / w) | 0, x = i - y * w;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && smooth[i - 1] && !label[i - 1]) { label[i - 1] = id; stack[top++] = i - 1; }
      if (x < w - 1 && smooth[i + 1] && !label[i + 1]) { label[i + 1] = id; stack[top++] = i + 1; }
      if (y > 0 && smooth[i - w] && !label[i - w]) { label[i - w] = id; stack[top++] = i - w; }
      if (y < h - 1 && smooth[i + w] && !label[i + w]) { label[i + w] = id; stack[top++] = i + w; }
    }
    // The core is the surface less its shore, so it may be well under the pond size.
    if (len * a < o.minM2 / 4 || len * a > o.maxM2) continue;
    const zs = new Float32Array(len);
    for (let k = 0; k < len; k++) zs[k] = data[cells[k]];
    zs.sort();
    if (pct(zs, 0.95) - pct(zs, 0.05) >= o.levelRangeM) continue;
    const level = pct(zs, 0.5);
    if (tilt(cells, data, w) * (1 / g.cell) > o.maxTilt) continue;

    // Work in the patch's box, padded for the ring.
    const bx0 = Math.max(0, x0 - ringOut), by0 = Math.max(0, y0 - ringOut);
    const bx1 = Math.min(w - 1, x1 + ringOut), by1 = Math.min(h - 1, y1 + ringOut);
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
    const core = new Uint8Array(bw * bh);
    for (const i of cells) { const y = (i / w) | 0, x = i - y * w; core[(y - by0) * bw + (x - bx0)] = 1; }
    const grown = dilate(core, bw, bh, grow);
    const water = new Uint8Array(bw * bh);
    let area = 0;
    for (let k = 0; k < bw * bh; k++) {
      if (!grown[k]) continue;
      const v = data[(by0 + ((k / bw) | 0)) * w + bx0 + (k % bw)];
      if (Math.abs(v - level) <= 0.1) { water[k] = 1; area++; }
    }
    if (area * a < o.minM2 || area * a > o.maxM2) continue;
    // Fill holes first, so a rise standing in the water (an island) is not read as the bank around it.
    const solid = fillHoles(water, bw, bh);
    const inner = dilate(solid, bw, bh, ringIn - grow), outer = dilate(solid, bw, bh, ringOut - grow);
    let ring = 0, above = 0;
    for (let k = 0; k < bw * bh; k++) {
      if (!outer[k] || inner[k]) continue;
      const v = data[(by0 + ((k / bw) | 0)) * w + bx0 + (k % bw)];
      if (Number.isNaN(v)) continue;
      ring++;
      if (v > level + 0.15) above++;
    }
    if (!ring || above / ring < o.ringAbove) continue;
    for (let k = 0; k < bw * bh; k++) if (water[k]) out[(by0 + ((k / bw) | 0)) * w + bx0 + (k % bw)] = 1;
  }
  return out;
}

type LngLat = [number, number];
type Geom = { type: 'Polygon'; coordinates: LngLat[][] } | { type: 'MultiPolygon'; coordinates: LngLat[][][] };

/**
 * NHD lake, pond and reservoir outlines (outer rings, lng/lat) inside a bbox.
 * Never throws: a slow or failed lookup gives none, calls onMiss, and the lidar check still runs.
 */
export async function fetchWaterbodies(bounds: [number, number, number, number], fetcher: typeof fetch = fetch, onMiss: () => void = () => {}): Promise<LngLat[][]> {
  const q = new URLSearchParams({
    geometry: bounds.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects', outFields: 'ftype', returnGeometry: 'true', f: 'geojson',
  });
  try {
    const res = await fetcher(`${NHD_WATERBODY_URL}/query?${q}`);
    if (!res.ok) { onMiss(); return []; }
    const fc = (await res.json()) as { features?: { properties?: Record<string, unknown>; geometry?: Geom }[]; error?: unknown };
    if (fc.error) { onMiss(); return []; }
    const out: LngLat[][] = [];
    for (const f of fc.features ?? []) {
      const t = Number(f.properties?.FTYPE ?? f.properties?.ftype);
      if (!POND_FTYPES.has(t)) continue;
      const geo = f.geometry;
      if (geo?.type === 'Polygon' && geo.coordinates[0]) out.push(geo.coordinates[0]);
      else if (geo?.type === 'MultiPolygon') for (const p of geo.coordinates) if (p[0]) out.push(p[0]);
    }
    return out;
  } catch {
    onMiss();
    return [];
  }
}

/** Lng/lat rings to UTM in the grid's zone. */
export const pondsToUtm = (rings: LngLat[][], zone: number): [number, number][][] =>
  rings.map((r) => r.map(([lng, lat]) => toUtm(lng, lat, zone) as [number, number]));

/** Distance, metres, from a point to a ring's area: 0 inside. */
export function distanceToRing(x: number, y: number, ring: [number, number][]): number {
  let inside = false, best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    const dx = xj - xi, dy = yj - yi, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(x - (xi + t * dx), y - (yi + t * dy)));
  }
  return inside ? 0 : best;
}
