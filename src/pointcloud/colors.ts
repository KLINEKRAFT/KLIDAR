import type { PointSet } from './types';

/**
 * Height: ground heights from low to high (trees saturate). Relief: ground above or below the ground around it.
 * Above: ground in the ground colour, everything else green by its height above the ground. Class: the LAS class.
 */
export type ColorMode = 'height' | 'relief' | 'above' | 'class' | 'intensity';
export type ClassGroup = 'ground' | 'vegetation' | 'buildings' | 'water' | 'other' | 'noise';

/** Colours Colin can change; low and high are the ends of the height and intensity ramp. */
export interface Palette { low: string; high: string; ground: string; vegetation: string; buildings: string; water: string; other: string; noise: string }

export const DEFAULT_PALETTE: Palette = {
  low: '#1E4E79', high: '#F2C14E',
  ground: '#C9A27A', vegetation: '#5FA35A', buildings: '#D9E8FF', water: '#3A7BD5', other: '#8A94A3', noise: '#E05A4F',
};

/** Raised and lowered ground in the Relief colours, as in the report views; data colours, never UI accents. */
export const RISE_HEX = '#FF8C3C';
export const SINK_HEX = '#4A90D9';
/** Level ground in Relief: light enough to read on the dark background. */
export const LEVEL_HEX = '#8C99A8';
/** The rise or dip that takes full colour in Relief, metres. */
export const RELIEF_FULL_M = 0.5;
/** Height above ground at which Above reaches its darkest green, metres. */
const CANOPY_M = 20;

/** Exploded view stacks these from the bottom up. */
export const LAYER_ORDER: ClassGroup[] = ['ground', 'water', 'vegetation', 'buildings', 'other', 'noise'];

export const GROUP_LABEL: Record<ClassGroup, string> = {
  ground: 'Ground', vegetation: 'Vegetation', buildings: 'Buildings', water: 'Water', other: 'Unclassified', noise: 'Noise',
};

/** ASPRS LAS classes grouped for colouring and the exploded view. */
export function classGroup(c: number): ClassGroup {
  if (c === 2) return 'ground';
  if (c >= 3 && c <= 5) return 'vegetation';
  if (c === 6) return 'buildings';
  if (c === 9) return 'water';
  if (c === 7 || c === 18) return 'noise';
  return 'other';
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Per-point RGB, 0 to 1, for the chosen mode. Relief and Above need the terrain; without it they fall back to Height and Class. */
export function colorize(p: PointSet, mode: ColorMode, pal: Palette): Float32Array {
  const t = p.terrain;
  if (!t || t.hag.length !== p.n) {
    if (mode === 'relief') mode = 'height';
    if (mode === 'above') mode = 'class';
  }
  const out = new Float32Array(p.n * 3);
  const lo = hexToRgb(pal.low), hi = hexToRgb(pal.high);
  const groups = Object.fromEntries(LAYER_ORDER.map(g => [g, hexToRgb(pal[g])])) as Record<ClassGroup, [number, number, number]>;
  const rise = hexToRgb(RISE_HEX), sink = hexToRgb(SINK_HEX), level = hexToRgb(LEVEL_HEX);
  const veg = groups.vegetation, vegLight = mix(veg, [1, 1, 1], 0.45), vegDark = mix(veg, [0, 0, 0], 0.55), ground = groups.ground;
  // With terrain the height ramp runs over the ground only, so the canopy does not squash the ground into one colour.
  const zLo = t && mode === 'height' ? t.gMin : p.zMin, zHi = t && mode === 'height' ? t.gMax : p.zMax;
  const zr = zHi - zLo || 1, ir = p.iMax || 1;
  for (let i = 0; i < p.n; i++) {
    let c: [number, number, number];
    if (mode === 'class') c = groups[classGroup(p.cls[i])];
    else if (mode === 'relief') {
      if (!t!.ground[i]) c = classGroup(p.cls[i]) === 'noise' ? groups.noise : veg;
      else { const v = Math.max(-1, Math.min(1, t!.relief[i] / RELIEF_FULL_M)); c = mix(level, v >= 0 ? rise : sink, Math.abs(v)); }
    } else if (mode === 'above') {
      if (t!.ground[i]) c = ground;
      else if (classGroup(p.cls[i]) === 'noise') c = groups.noise;
      else { const h = t!.hag[i]; c = h < 2 ? mix(vegLight, veg, Math.max(0, h) / 2) : mix(veg, vegDark, Math.min(1, (h - 2) / (CANOPY_M - 2))); }
    } else {
      const f = Math.min(1, Math.max(0, mode === 'height' ? (p.z[i] - zLo) / zr : p.intensity[i] / ir));
      c = mix(lo, hi, f);
    }
    out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2];
  }
  return out;
}

function mix(a: readonly number[], b: readonly number[], f: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
