import type { Grid } from './grid';
import { sample, type Section } from './detail';

/** Longest line the profile tool samples, in metres. */
export const MAX_PROFILE_M = 500;
/** Smallest bump or dip worth naming, in metres. */
const MIN_RELIEF_M = 0.3;

export type ProfileKind = 'rise' | 'platform' | 'dip' | 'slope' | 'flat' | 'short';
export interface ProfileReading { kind: ProfileKind; text: string; heightM: number; widthM: number; lengthM: number }

/** True when a UTM point is inside the grid. */
export const covers = (g: Grid, x: number, y: number) => x >= g.x0 && x <= g.x0 + g.w * g.cell && y <= g.y0 && y >= g.y0 - g.h * g.cell;

/** Elevation every metre along a straight UTM line from a towards b, capped at MAX_PROFILE_M. */
export function lineSection(g: Grid, a: [number, number], b: [number, number]): Section {
  const len = Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), MAX_PROFILE_M);
  const n = Math.round(len);
  const ux = n ? (b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]) : 0, uy = n ? (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
  const d: number[] = [], z: number[] = [];
  for (let s = 0; s <= n; s++) { d.push(s); z.push(sample(g, a[0] + ux * s, a[1] + uy * s)); }
  return { d, z };
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const f1 = (n: number) => n.toFixed(1);

/**
 * A plain reading of a profile's shape. The baseline runs between the two ends,
 * so a bump on a hillside is measured from the hill. Every reading is a possibility.
 */
export function readProfile(s: Section): ProfileReading {
  const n = s.z.length;
  const lengthM = n ? s.d[n - 1] - s.d[0] : 0;
  if (n < 10) return { kind: 'short', text: 'Draw a longer line (at least 10 m) to read its shape.', heightM: 0, widthM: 0, lengthM };
  const k = Math.max(3, Math.round(n * 0.15));
  const dA = mean(s.d.slice(0, k)), zA = mean(s.z.slice(0, k));
  const dB = mean(s.d.slice(n - k)), zB = mean(s.z.slice(n - k));
  const base = (d: number) => zA + ((zB - zA) * (d - dA)) / (dB - dA || 1);
  const r = s.z.map((z, i) => z - base(s.d[i]));
  let iMax = 0, iMin = 0;
  r.forEach((v, i) => { if (v > r[iMax]) iMax = i; if (v < r[iMin]) iMin = i; });
  const peak = r[iMax], trough = -r[iMin];

  /** The run around i where |r| stays above half the extreme. */
  const run = (i: number, sign: 1 | -1) => {
    const half = (sign * r[i]) / 2;
    let lo = i, hi = i;
    while (lo > 0 && sign * r[lo - 1] >= half) lo--;
    while (hi < n - 1 && sign * r[hi + 1] >= half) hi++;
    return { lo, hi, width: s.d[hi] - s.d[lo] };
  };

  if (peak >= MIN_RELIEF_M && peak >= trough) {
    const { lo, hi, width } = run(iMax, 1);
    let top = 0;
    for (let i = lo; i <= hi; i++) if (r[i] >= peak * 0.85) top++;
    const flatTop = top / (hi - lo + 1) >= 0.6 && width >= 15;
    const w = Math.round(width);
    return flatTop
      ? { kind: 'platform', heightM: peak, widthM: width, lengthM, text: `Flat-topped rise ${f1(peak)} m high and ${w} m across: a possible platform mound, or a pad or fill.` }
      : { kind: 'rise', heightM: peak, widthM: width, lengthM, text: `Rounded rise ${f1(peak)} m high and ${w} m across: a possible mound, or a natural knoll or spoil.` };
  }
  if (trough >= MIN_RELIEF_M) {
    const { width } = run(iMin, -1);
    return { kind: 'dip', heightM: trough, widthM: width, lengthM, text: `Dip ${f1(trough)} m deep and ${Math.round(width)} m across: a possible ditch or borrow pit, or a channel or road cut.` };
  }
  const drop = Math.abs(s.z[n - 1] - s.z[0]);
  if (drop >= MIN_RELIEF_M) return { kind: 'slope', heightM: drop, widthM: 0, lengthM, text: `Steady slope, ${f1(drop)} m over ${Math.round(lengthM)} m, with no bump or dip over ${MIN_RELIEF_M} m.` };
  return { kind: 'flat', heightM: 0, widthM: 0, lengthM, text: `Flat: no bump or dip over ${MIN_RELIEF_M} m along this line.` };
}
