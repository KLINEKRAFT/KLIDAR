// Scan accuracy against Colin's own labels: finds marked Promising or Ruled out.
// These are his calls, not confirmed sites; they only show how well the score ranks them.
import type { Find } from '../notebook/types';
import type { Candidate } from '../state/store';
import type { ScoreComponents } from './score';
import { boxAround, CATCH_MIN_M, type TestScan } from './evaluate';

export interface LabelSets { promising: Find[]; ruledOut: Find[] }

export function labelSets(finds: Find[]): LabelSets {
  return { promising: finds.filter(f => f.status === 'promising'), ruledOut: finds.filter(f => f.status === 'ruled_out') };
}

/** Share of (promising, ruled-out) pairs where the promising one scores higher; ties count half. Null without both. */
export function rankAgreement(pos: number[], neg: number[]): number | null {
  if (!pos.length || !neg.length) return null;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

export const CUTOFFS = [40, 50, 60, 70, 80];
export interface CutoffRow { min: number; promising: number; ruledOut: number }

/** How many of each label score at or above each threshold. */
export function cutoffs(pos: number[], neg: number[], mins: number[] = CUTOFFS): CutoffRow[] {
  return mins.map(min => ({ min, promising: pos.filter(s => s >= min).length, ruledOut: neg.filter(s => s >= min).length }));
}

const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const k = Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((b.lat - a.lat) * 111000, (b.lng - a.lng) * 111000 * k);
};

/** The candidate that is this find in a new scan: the nearest one within reach, or null. */
export function matchScore(f: Find, cands: Candidate[]): Candidate | null {
  const reach = Math.max((f.diameter_m ?? 0) / 2, CATCH_MIN_M);
  let best: Candidate | null = null, bestD = Infinity;
  for (const c of cands) {
    const d = metres(f, c);
    if (d <= reach && d < bestD) { best = c; bestD = d; }
  }
  return best;
}

export interface Rescan {
  find: Find;
  /** Current-engine score; 0 when the scan no longer flags it; null when it could not scan. */
  score: number | null;
  seen: boolean;
  components?: ScoreComponents;
  error?: string;
}

/** Scan a 600 m box around each labelled find in turn with the current engine. */
export async function* rescanFinds(finds: Find[], scan: TestScan): AsyncGenerator<Rescan> {
  for (const find of finds.filter(f => f.status === 'promising' || f.status === 'ruled_out')) {
    try {
      const hit = matchScore(find, await scan({ bounds: boxAround(find) }));
      yield { find, score: hit ? hit.score : 0, seen: !!hit, components: hit?.components };
    } catch (e) {
      yield { find, score: null, seen: false, error: (e as Error).message };
    }
  }
}

export interface PartMeans { n: number; persistence: number; match: number; roundness: number; height: number; flags: Record<string, number> }

/** Mean of each positive score part, and how many times each look-alike flag fired. */
export function partMeans(rows: { components?: ScoreComponents }[]): PartMeans {
  const cs = rows.map(r => r.components).filter((c): c is ScoreComponents => !!c && !c.large);
  const mean = (k: 'persistence' | 'match' | 'roundness' | 'height') => (cs.length ? cs.reduce((s, c) => s + c[k], 0) / cs.length : 0);
  const flags: Record<string, number> = {};
  for (const c of cs) for (const p of new Set(c.penalties.map(x => x.label))) flags[p] = (flags[p] ?? 0) + 1;
  return { n: cs.length, persistence: mean('persistence'), match: mean('match'), roundness: mean('roundness'), height: mean('height'), flags };
}
