// The large pass: rises wider than the usual 8 to 60 m target. Big built mounds differ from the
// natural swells around them by being tall and steep-sided, so those two carry most of the score.
import type { Grid } from './grid.js';
import type { Blob } from './blobs.js';
import { padShaped, PAD_UNSURE, type Penalty, type PenaltyKind } from './context.js';
import { ALT } from './score.js';

/** Widest footprint (equivalent diameter) judged as a large rise. */
export const LARGE_MAX_DIAM_M = 200;
/** Lowest peak that counts; lower broad rises are ordinary ground. */
export const LARGE_MIN_RISE_M = 1.5;
/** Lowest average side slope (rise over run) that counts. Natural swells measured at Spiro ran 0.03 to 0.11. */
export const LARGE_MIN_SLOPE = 0.08;

export const W_STEEP = 0.4;
export const W_TALL = 0.3;
export const W_COMPACT = 0.15;
export const W_DOME = 0.15;

/** Average ground slope over a rise's sides: the cells between 20% and 80% of its peak. */
export function flankSlope(g: Grid, rise: Float32Array, b: Blob): number {
  const { w, h, data, cell } = g;
  let sum = 0, n = 0;
  for (const i of b.cells) {
    const r = rise[i] - b.baseM;
    if (r < 0.2 * b.heightM || r > 0.8 * b.heightM) continue;
    const y = (i / w) | 0, x = i - y * w;
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
    sum += Math.hypot(data[i + 1] - data[i - 1], data[i + w] - data[i - w]) / (2 * cell);
    n++;
  }
  return n ? sum / n : 0;
}

/** Shown where a look-alike would be: a large rise has no flag against it, but its size alone says nothing about who made it. */
export const LARGE_ALT = 'Large rise, natural or built';

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** In a large rise a nearby channel is as likely a borrow pit or drain as a dam, so it counts for less. */
const LARGE_WEIGHT: Partial<Record<PenaltyKind, number>> = { drainage: 0.2 };
/** Highest score a large rise can get. It passes far fewer checks than a small rise, so it never outranks a strong small one. */
export const LARGE_MAX_SCORE = 70;
/** Checks that only make sense for small rises. */
const SKIP: PenaltyKind[] = ['mima-field', 'tree-throw'];

/** Score 0 to 100 for a large rise, with its evidence lines. Never returns score parts: the small-rise bars do not apply. */
export function scoreLarge(b: Blob, slope: number, match: number, pens: Penalty[]): { score: number; evidence: string[]; alt: string } {
  const kept = pens.filter((p) => !SKIP.includes(p.kind)).map((p) => ({ ...p, weight: LARGE_WEIGHT[p.kind] ?? p.weight }));
  const steep = clamp((slope - LARGE_MIN_SLOPE) / 0.08);
  const tall = clamp((b.heightM - LARGE_MIN_RISE_M) / 2.5);
  const compact = clamp(1 - (b.elongation - 1) / 2);
  const pos = W_STEEP * steep + W_TALL * tall + W_COMPACT * compact + W_DOME * match;
  const neg = kept.reduce((s, p) => s + p.weight, 0);
  const evidence = [
    `Rises ${b.heightM.toFixed(1)} m`,
    `${Math.round(b.diameterM)} m across, larger than the usual 8 to 60 m target`,
    'Too large to judge by shape alone: a natural knoll and a large built mound look alike here',
    `Steep sides: ${Math.round(slope * 100)}% average slope`,
    `Dome match ${Math.round(match * 100)}%`,
  ];
  if (b.flatTop > 0.3) evidence.push('Flat top');
  for (const p of kept) if (p.note) evidence.push(p.note);
  if (padShaped(b) && !kept.some((p) => p.kind === 'flat-pad')) evidence.push(PAD_UNSURE);
  const top = [...kept].sort((a, c) => c.weight - a.weight)[0];
  const raw = Math.round(clamp(pos - neg) * 100);
  if (raw > LARGE_MAX_SCORE) evidence.push(`Score held at ${LARGE_MAX_SCORE}: large rises get fewer checks than small ones`);
  return { score: Math.min(raw, LARGE_MAX_SCORE), evidence, alt: top ? ALT[top.kind] : LARGE_ALT };
}
