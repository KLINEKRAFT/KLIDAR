import type { PointSet } from './types';

export type ColorMode = 'height' | 'class' | 'intensity';
export type ClassGroup = 'ground' | 'vegetation' | 'buildings' | 'water' | 'other' | 'noise';

/** Colours Colin can change; low and high are the ends of the height and intensity ramp. */
export interface Palette { low: string; high: string; ground: string; vegetation: string; buildings: string; water: string; other: string; noise: string }

export const DEFAULT_PALETTE: Palette = {
  low: '#1E4E79', high: '#F2C14E',
  ground: '#C9A27A', vegetation: '#5FA35A', buildings: '#D9E8FF', water: '#3A7BD5', other: '#8A94A3', noise: '#E05A4F',
};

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

/** Per-point RGB, 0 to 1, for the chosen mode. */
export function colorize(p: PointSet, mode: ColorMode, pal: Palette): Float32Array {
  const out = new Float32Array(p.n * 3);
  const lo = hexToRgb(pal.low), hi = hexToRgb(pal.high);
  const groups = Object.fromEntries(LAYER_ORDER.map(g => [g, hexToRgb(pal[g])])) as Record<ClassGroup, [number, number, number]>;
  const zr = p.zMax - p.zMin || 1, ir = p.iMax || 1;
  for (let i = 0; i < p.n; i++) {
    let r: number, g: number, b: number;
    if (mode === 'class') {
      [r, g, b] = groups[classGroup(p.cls[i])];
    } else {
      const t = Math.min(1, Math.max(0, mode === 'height' ? (p.z[i] - p.zMin) / zr : p.intensity[i] / ir));
      r = lo[0] + (hi[0] - lo[0]) * t; g = lo[1] + (hi[1] - lo[1]) * t; b = lo[2] + (hi[2] - lo[2]) * t;
    }
    out[i * 3] = r; out[i * 3 + 1] = g; out[i * 3 + 2] = b;
  }
  return out;
}
