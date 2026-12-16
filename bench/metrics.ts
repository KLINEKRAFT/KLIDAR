// Scores an engine run against labelled areas. Pure functions, so they can be tested without lidar.

export interface Label { name: string; x: number; y: number; radiusM: number }
export interface LabelResult { name: string; caught: boolean; score: number; rank: number | null }
export interface AreaResult {
  id: string;
  /** sites: an area with labelled mounds. background: ground assumed to hold none, so every possibility there counts against the engine. */
  kind: 'sites' | 'background';
  km2: number;
  labels: LabelResult[];
  /** Scores of the possibilities that match no label. In a sites area these are unknowns, not errors. */
  unlabelled: number[];
}

/** A possibility this close to a label always counts as finding it, as in the app's accuracy check. */
export const CATCH_MIN_M = 15;

/** Match each label to its best-scoring possibility within reach. Rank is the position among every possibility in the area. */
export function matchLabels<C extends { x: number; y: number; score: number }>(labels: Label[], cands: C[]): { labels: LabelResult[]; unlabelled: C[] } {
  const sorted = [...cands].sort((a, b) => b.score - a.score);
  const near = (l: Label, c: C) => Math.hypot(c.x - l.x, c.y - l.y) <= Math.max(l.radiusM, CATCH_MIN_M);
  const out = labels.map((l) => {
    const i = sorted.findIndex((c) => near(l, c));
    return i < 0 ? { name: l.name, caught: false, score: 0, rank: null } : { name: l.name, caught: true, score: sorted[i].score, rank: i + 1 };
  });
  return { labels: out, unlabelled: sorted.filter((c) => !labels.some((l) => near(l, c))) };
}

export interface SummaryRow { score: number; kept: number; recall: number; backgroundPerKm2: number }
export interface Summary {
  labels: number;
  backgroundKm2: number;
  rows: SummaryRow[];
  /** Chance that a labelled mound outscores a background possibility (1 is perfect, 0.5 is no better than chance). Null without both. */
  separation: number | null;
}

export function summarize(areas: AreaResult[], scores: number[] = [50, 60, 70, 80, 90]): Summary {
  const labels = areas.flatMap((a) => a.labels);
  const bgAreas = areas.filter((a) => a.kind === 'background');
  const bg = bgAreas.flatMap((a) => a.unlabelled);
  const km2 = bgAreas.reduce((s, a) => s + a.km2, 0);
  const rows = scores.map((score) => {
    const kept = labels.filter((l) => l.caught && l.score >= score).length;
    return { score, kept, recall: labels.length ? kept / labels.length : 0, backgroundPerKm2: km2 ? bg.filter((s) => s >= score).length / km2 : 0 };
  });
  let wins = 0;
  for (const l of labels) for (const s of bg) wins += l.score > s ? 1 : l.score === s ? 0.5 : 0;
  return { labels: labels.length, backgroundKm2: km2, rows, separation: labels.length && bg.length ? wins / (labels.length * bg.length) : null };
}

/** Possibilities per km2 at minScore or more on background ground, by kind ('mound' for a saved candidate with none). */
export function backgroundByKind(areas: { kind: string; km2: number; candidates: { score: number; kind?: string }[] }[], minScore = 50): Record<string, number> {
  const bg = areas.filter((a) => a.kind === 'background');
  const km2 = bg.reduce((s, a) => s + a.km2, 0);
  const out: Record<string, number> = {};
  if (!km2) return out;
  for (const a of bg) for (const c of a.candidates) if (c.score >= minScore) out[c.kind ?? 'mound'] = (out[c.kind ?? 'mound'] ?? 0) + 1;
  for (const k of Object.keys(out)) out[k] = Math.round((out[k] / km2) * 100) / 100;
  return out;
}
