import type { Blob } from './blobs.js';
import type { Penalty, PenaltyKind } from './context.js';

export { domeMatch } from './template.js';
export { flowAccumulation, penalties } from './context.js';

/** Weights of the positive evidence; they sum to 1. */
export const W_PERSIST = 0.3;
export const W_MATCH = 0.3;
export const W_ROUND = 0.2;
export const W_HEIGHT = 0.2;

export const ALT: Record<PenaltyKind, string> = {
  drainage: 'Pond dam',
  'mima-field': 'Pimple mound field',
  'flat-pad': 'House or well pad',
  'linear-ridge': 'Terrace or berm',
  'tree-throw': 'Tree throw',
  'mapped-well': 'Oil or gas well pad',
  pond: 'Pond dam or spoil',
};

/** 1 inside the 0.5 to 4 m target, fading outside it. */
const heightFit = (h: number) => (h < 0.5 ? h / 0.5 : h <= 4 ? 1 : Math.max(0, 1 - (h - 4) / 4));

/**
 * Score 0 to 100 from persistence (scales seen, 0 to 3), the dome match (0 to 1),
 * roundness and height, minus context penalties.
 */
/** The parts of a score, each 0 to 1, for the evidence bars on candidate detail. */
export interface ScoreComponents {
  persistence: number;
  match: number;
  roundness: number;
  height: number;
  penalties: { label: string; weight: number }[];
}

export function scoreBlob(b: Blob, persistence: number, match: number, pens: Penalty[]): { score: number; evidence: string[]; alt: string; components: ScoreComponents } {
  const pos = W_PERSIST * Math.min(3, persistence) / 3 + W_MATCH * match + W_ROUND * b.circularity + W_HEIGHT * heightFit(b.heightM);
  const neg = pens.reduce((s, p) => s + p.weight, 0);
  const score = Math.round(Math.max(0, Math.min(100, 100 * (pos - neg))));
  const evidence = [
    `Rises ${b.heightM.toFixed(1)} m`,
    `${Math.round(b.diameterM)} m across`,
    `Seen at ${Math.min(3, persistence)} of 3 scales`,
    `Dome match ${Math.round(match * 100)}%`,
    `Roundness ${Math.round(b.circularity * 100)}%`,
  ];
  if (b.ditch > 0.15) evidence.push(`Possible ring ditch ${b.ditch.toFixed(1)} m`);
  for (const p of pens) if (p.note) evidence.push(p.note);
  const top = [...pens].sort((a, c) => c.weight - a.weight)[0];
  const components: ScoreComponents = {
    persistence: Math.min(3, persistence) / 3,
    match,
    roundness: b.circularity,
    height: heightFit(b.heightM),
    penalties: pens.map((p) => ({ label: ALT[p.kind], weight: p.weight })),
  };
  return { score, evidence, alt: top ? ALT[top.kind] : 'Unknown', components };
}
