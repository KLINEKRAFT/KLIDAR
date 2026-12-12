import type { Grid } from './grid';
import { localRelief } from './relief';
import { SUN_ALTITUDE } from './detail';

/** What a computed terrain view depends on. */
export interface ViewParams {
  view: 'hillshade' | 'relief' | 'slope' | 'sky' | 'open' | 'contours';
  reliefScale: 5 | 15 | 36;
  sunAzimuth: number;
  exaggeration: number;
}

/** Defaults the base map's multidirectional hillshade already matches. */
export const DEFAULT_SUN = 315;
export const DEFAULT_EXAGGERATION = 3;
/** Sky view search radius, metres, and the number of directions (8 to 16). */
export const SKY_RADIUS_M = 10;
export const SKY_DIRECTIONS = 8;
/** Openness search radius, metres: wide enough to take in a mound 20 to 30 m across. */
export const OPEN_RADIUS_M = 15;
export const OPEN_DIRECTIONS = 8;
/** Micro-contour spacing, metres; every fourth line falls on a whole metre. */
export const CONTOUR_INTERVAL_M = 0.25;

/** True when the view has to be computed from the 1 m window rather than read from the ImageServer. */
export function needsWindow(p: ViewParams): boolean {
  if (p.view === 'relief' || p.view === 'sky' || p.view === 'open' || p.view === 'contours') return true;
  if (p.view === 'hillshade') return p.sunAzimuth !== DEFAULT_SUN || p.exaggeration !== DEFAULT_EXAGGERATION;
  return false;
}

/** Cache key for a computed raster: only the parameters that change it. */
export function paramKey(p: ViewParams): string {
  if (p.view === 'hillshade') return `h:${p.sunAzimuth}:${p.exaggeration}`;
  if (p.view === 'relief') return `r:${p.reliefScale}:${p.exaggeration}`;
  if (p.view === 'sky') return 's';
  if (p.view === 'open') return `o:${p.exaggeration}`;
  if (p.view === 'contours') return `c:${p.sunAzimuth}:${p.exaggeration}`;
  return p.view;
}

/**
 * Sky-view factor (Zakšek, Oštir and Kokalj 2011): the share of the sky hemisphere
 * visible from each cell, from the highest horizon angle in each of 8 to 16 directions
 * within the radius. 1 on open ground, lower in pits, ditches and at the foot of rises.
 */
/** Cell offsets and distances along n evenly spaced directions out to the radius. */
function raysFor(n: number, steps: number, cell: number) {
  return Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n, ux = Math.cos(a), uy = Math.sin(a);
    const pts: { dx: number; dy: number; d: number }[] = [];
    for (let s = 1; s <= steps; s++) {
      const dx = Math.round(ux * s), dy = Math.round(uy * s);
      if (!pts.length || pts[pts.length - 1].dx !== dx || pts[pts.length - 1].dy !== dy) pts.push({ dx, dy, d: Math.hypot(dx, dy) * cell });
    }
    return pts;
  });
}

/**
 * Openness (Yokoyama, Shirasawa and Pike 2002), shown as half the difference of
 * positive and negative openness (Doneus 2013), in degrees. In each direction it
 * takes the steepest angle up and the steepest angle down within the radius. It is
 * 0 on flat ground and on an even slope, positive on top of a rise and negative in
 * a ditch or pit, and unlike a hillshade it does not depend on the sun direction.
 */
export function openness(g: Grid, radiusM = OPEN_RADIUS_M, directions = OPEN_DIRECTIONS): Float32Array {
  const n = Math.min(16, Math.max(8, Math.round(directions)));
  const rays = raysFor(n, Math.max(1, Math.round(radiusM / g.cell)), g.cell);
  const { w, h, data } = g;
  // Flat typed arrays for the inner loop: x and y offsets, index offset and 1 / distance.
  const len = rays.map((r) => r.length);
  const start = len.map((_, k) => len.slice(0, k).reduce((a, b) => a + b, 0));
  const total = len.reduce((a, b) => a + b, 0);
  const ox = new Int32Array(total), oy = new Int32Array(total), oi = new Int32Array(total), inv = new Float64Array(total);
  rays.forEach((r, k) => r.forEach((p, j) => { const q = start[k] + j; ox[q] = p.dx; oy[q] = p.dy; oi[q] = p.dy * w + p.dx; inv[q] = 1 / p.d; }));
  const reach = Math.max(...rays.map((r) => Math.max(...r.map((p) => Math.max(Math.abs(p.dx), Math.abs(p.dy))))));
  const toDeg = 180 / Math.PI;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, z0 = data[i];
    const inside = x >= reach && y >= reach && x < w - reach && y < h - reach;
    let sum = 0, used = 0;
    for (let k = 0; k < n; k++) {
      let hi = -Infinity, lo = Infinity;
      for (let q = start[k], end = q + len[k]; q < end; q++) {
        if (!inside) { const xx = x + ox[q], yy = y + oy[q]; if (xx < 0 || yy < 0 || xx >= w || yy >= h) break; }
        const t = (data[i + oi[q]] - z0) * inv[q];
        if (t > hi) hi = t;
        if (t < lo) lo = t;
      }
      if (hi === -Infinity) continue;
      // Steepest angle down minus steepest angle up.
      sum += -Math.atan(lo) - Math.atan(hi);
      used++;
    }
    out[i] = used ? (sum / used / 2) * toDeg : 0;
  }
  return out;
}

/** Box mean over (2r+1) square cells, edges clamped: takes the lidar speckle out before contouring. */
function smooth(g: Grid, r: number): Float32Array {
  const { w, h, data } = g;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += data[y * w + Math.min(w - 1, Math.max(0, x + k))];
    tmp[y * w + x] = s / (2 * r + 1);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
    out[y * w + x] = s / (2 * r + 1);
  }
  return out;
}

/**
 * Micro-contour lines at a close interval over a lightly smoothed surface: 1 where a
 * line crosses the cell, 2 where it is a whole-metre index line, else 0. A low mound
 * shows as a small closed ring of lines, even when plowing has flattened it.
 */
export function microContours(g: Grid, interval = CONTOUR_INTERVAL_M): Uint8Array {
  const { w, h } = g;
  // About 2 m of smoothing either side, whatever the cell size.
  const z = smooth(g, Math.max(1, Math.round(2 / g.cell)));
  const level = new Int32Array(w * h);
  for (let i = 0; i < z.length; i++) level[i] = Math.floor(z[i] / interval);
  const perMetre = Math.max(1, Math.round(1 / interval));
  const out = new Uint8Array(w * h);
  const mark = (i: number, a: number, b: number) => {
    // The line value crossed between two cells is the upper cell's floor; index if any crossed level is a whole metre.
    const top = Math.max(a, b), bottom = Math.min(a, b);
    let idx = false;
    for (let l = bottom + 1; l <= top; l++) if (l % perMetre === 0) { idx = true; break; }
    const v = idx ? 2 : 1;
    if (v > out[i]) out[i] = v;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, a = level[i];
    if (x < w - 1 && level[i + 1] !== a) mark(i, a, level[i + 1]);
    if (y < h - 1 && level[i + w] !== a) mark(i, a, level[i + w]);
  }
  return out;
}

export function skyView(g: Grid, radiusM = SKY_RADIUS_M, directions = SKY_DIRECTIONS): Float32Array {
  const n = Math.min(16, Math.max(8, Math.round(directions)));
  const { w, h, data } = g;
  const rays = raysFor(n, Math.max(1, Math.round(radiusM / g.cell)), g.cell);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const z0 = data[y * w + x];
    let sum = 0;
    for (const ray of rays) {
      let best = 0; // tan of the highest horizon; never below the horizontal
      for (const { dx, dy, d } of ray) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) break;
        const t = (data[yy * w + xx] - z0) / d;
        if (t > best) best = t;
      }
      sum += best / Math.sqrt(1 + best * best); // sin(atan(t))
    }
    out[y * w + x] = 1 - sum / n;
  }
  return out;
}

/** Grey hillshade of a whole grid, with the given sun and vertical exaggeration. */
export function hillshadeGrid(g: Grid, azimuth: number, exaggeration: number): Uint8ClampedArray {
  const { w, h, data } = g;
  const az = (azimuth * Math.PI) / 180, alt = (SUN_ALTITUDE * Math.PI) / 180;
  const lx = Math.sin(az) * Math.cos(alt), ly = Math.cos(az) * Math.cos(alt), lz = Math.sin(alt);
  const k = exaggeration / (2 * g.cell);
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const yn = y > 0 ? y - 1 : y, ys = y < h - 1 ? y + 1 : y;
    for (let x = 0; x < w; x++) {
      const xw = x > 0 ? x - 1 : x, xe = x < w - 1 ? x + 1 : x;
      const dzdx = (data[y * w + xe] - data[y * w + xw]) * k;
      const dzdy = (data[yn * w + x] - data[ys * w + x]) * k;
      out[y * w + x] = Math.round(255 * Math.max(0, (-dzdx * lx - dzdy * ly + lz) / Math.hypot(dzdx, dzdy, 1)));
    }
  }
  return out;
}

/** One computed terrain view as grey 0 to 255, one byte per cell. */
export function renderGray(g: Grid, p: ViewParams): Uint8ClampedArray {
  if (p.view === 'relief') {
    const r = localRelief(g, p.reliefScale);
    // Full white or black at about 1 m of relief at 3x, more contrast as exaggeration rises.
    const k = 127 * (p.exaggeration / DEFAULT_EXAGGERATION);
    const out = new Uint8ClampedArray(r.length);
    for (let i = 0; i < r.length; i++) out[i] = Math.round(128 + r[i] * k);
    return out;
  }
  if (p.view === 'sky') {
    const s = skyView(g);
    const out = new Uint8ClampedArray(s.length);
    // 0.8 and below read black, open ground white.
    for (let i = 0; i < s.length; i++) out[i] = Math.round(((s[i] - 0.8) / 0.2) * 255);
    return out;
  }
  if (p.view === 'open') {
    const o = openness(g);
    // Full white or black at about 4 degrees at 3x, more contrast as exaggeration rises.
    const k = (127 / 4) * (p.exaggeration / DEFAULT_EXAGGERATION);
    const out = new Uint8ClampedArray(o.length);
    for (let i = 0; i < o.length; i++) out[i] = Math.round(128 + o[i] * k);
    return out;
  }
  if (p.view === 'contours') {
    // Lines over a dimmed hillshade (20 to 120), so the rings stand out.
    const shade = hillshadeGrid(g, p.sunAzimuth, p.exaggeration);
    const c = microContours(g);
    const out = new Uint8ClampedArray(shade.length);
    for (let i = 0; i < shade.length; i++) out[i] = c[i] === 2 ? 255 : c[i] === 1 ? 205 : 20 + Math.round(shade[i] * (100 / 255));
    return out;
  }
  return hillshadeGrid(g, p.sunAzimuth, p.exaggeration);
}

/** Grey to RGBA for a canvas. */
export function toRgba(gray: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray.length * 4);
  for (let i = 0; i < gray.length; i++) { const v = gray[i]; out[i * 4] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255; }
  return out;
}
