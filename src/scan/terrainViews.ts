import type { Grid } from './grid';
import { localRelief } from './relief';
import { SUN_ALTITUDE } from './detail';

/** What a computed terrain view depends on. */
export interface ViewParams {
  view: 'hillshade' | 'relief' | 'slope' | 'sky';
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

/** True when the view has to be computed from the 1 m window rather than read from the ImageServer. */
export function needsWindow(p: ViewParams): boolean {
  if (p.view === 'relief' || p.view === 'sky') return true;
  if (p.view === 'hillshade') return p.sunAzimuth !== DEFAULT_SUN || p.exaggeration !== DEFAULT_EXAGGERATION;
  return false;
}

/** Cache key for a computed raster: only the parameters that change it. */
export function paramKey(p: ViewParams): string {
  if (p.view === 'hillshade') return `h:${p.sunAzimuth}:${p.exaggeration}`;
  if (p.view === 'relief') return `r:${p.reliefScale}:${p.exaggeration}`;
  if (p.view === 'sky') return 's';
  return p.view;
}

/**
 * Sky-view factor (Zakšek, Oštir and Kokalj 2011): the share of the sky hemisphere
 * visible from each cell, from the highest horizon angle in each of 8 to 16 directions
 * within the radius. 1 on open ground, lower in pits, ditches and at the foot of rises.
 */
export function skyView(g: Grid, radiusM = SKY_RADIUS_M, directions = SKY_DIRECTIONS): Float32Array {
  const n = Math.min(16, Math.max(8, Math.round(directions)));
  const steps = Math.max(1, Math.round(radiusM / g.cell));
  const { w, h, data } = g;
  // Offsets and distances along each direction, precomputed.
  const rays = Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n, ux = Math.cos(a), uy = Math.sin(a);
    const pts: { dx: number; dy: number; d: number }[] = [];
    for (let s = 1; s <= steps; s++) {
      const dx = Math.round(ux * s), dy = Math.round(uy * s);
      if (!pts.length || pts[pts.length - 1].dx !== dx || pts[pts.length - 1].dy !== dy) pts.push({ dx, dy, d: Math.hypot(dx, dy) * g.cell });
    }
    return pts;
  });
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
  return hillshadeGrid(g, p.sunAzimuth, p.exaggeration);
}

/** Grey to RGBA for a canvas. */
export function toRgba(gray: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(gray.length * 4);
  for (let i = 0; i < gray.length; i++) { const v = gray[i]; out[i * 4] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255; }
  return out;
}
