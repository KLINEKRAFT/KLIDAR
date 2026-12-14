import type { Blob } from './blobs.js';
import type { Penalty, PenaltyKind } from './context.js';

export { domeMatch } from './template.js';
export { flowAccumulation, penalties } from './context.js';

/** Weights of the positive evidence; they sum to 1. */
export const W_PERSIST = 0.3;
export const W_MATCH = 0.3;
export const W_ROUND = 0.2;
export const W_HEIGHT = 0.2;
/** Added on top for a ditch all the way round, the borrow ditch many built mounds have. */
export const W_DITCH = 0.12;
/** A ditch counts when it is at least this deep and shows in at least this share of directions. */
export const DITCH_MIN_M = 0.15;
export const DITCH_MIN_RING = 0.75;
/** Depth at which the ditch counts in full. */
export const DITCH_FULL_M = 0.4;
/** The ditch only counts round a rise at least this round; a dip round a ragged shape is usually a pit edge. */
export const DITCH_MIN_ROUND = 0.4;

export const ALT: Record<PenaltyKind, string> = {
  drainage: 'Pond dam',
  'mima-field': 'Pimple mound field',
  'flat-pad': 'House or well pad',
  'linear-ridge': 'Terrace or berm',
  'tree-throw': 'Tree throw',
  'mapped-well': 'Oil or gas well pad',
  pond: 'Pond dam or spoil',
  roadside: 'Roadside fill or spoil',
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
  /** 0 to 1: how strongly a ditch all round shows. Absent on scans from before engine 0.7.0. */
  ditch?: number;
  penalties: { label: string; weight: number }[];
}

export function scoreBlob(b: Blob, persistence: number, match: number, pens: Penalty[]): { score: number; evidence: string[]; alt: string; components: ScoreComponents } {
  // A hollow deeper than the rise is tall is a rise standing in a pit or pond, not a mound with its ditch.
  const ringed = b.ditch >= DITCH_MIN_M && b.ditchRing >= DITCH_MIN_RING && b.ditch <= b.heightM && b.circularity >= DITCH_MIN_ROUND;
  const ditch = ringed ? Math.min(1, b.ditch / DITCH_FULL_M) : 0;
  const pos = W_PERSIST * Math.min(3, persistence) / 3 + W_MATCH * match + W_ROUND * b.circularity + W_HEIGHT * heightFit(b.heightM) + W_DITCH * ditch;
  const neg = pens.reduce((s, p) => s + p.weight, 0);
  const score = Math.round(Math.max(0, Math.min(100, 100 * (pos - neg))));
  const evidence = [
    `Rises ${b.heightM.toFixed(1)} m`,
    `${Math.round(b.diameterM)} m across`,
    `Seen at ${Math.min(3, persistence)} of 3 scales`,
    `Dome match ${Math.round(match * 100)}%`,
    `Roundness ${Math.round(b.circularity * 100)}%`,
  ];
  if (ringed) evidence.push(`Ring ditch all round, ${b.ditch.toFixed(1)} m`);
  else if (b.ditch > b.heightM && b.ditchRing >= DITCH_MIN_RING) evidence.push(`Sits in a hollow ${b.ditch.toFixed(1)} m deep`);
  else if (b.ditch > DITCH_MIN_M) evidence.push(`Dip beside it on some sides, ${b.ditch.toFixed(1)} m`);
  for (const p of pens) if (p.note) evidence.push(p.note);
  const top = [...pens].sort((a, c) => c.weight - a.weight)[0];
  const components: ScoreComponents = {
    persistence: Math.min(3, persistence) / 3,
    match,
    roundness: b.circularity,
    height: heightFit(b.heightM),
    ditch,
    penalties: pens.map((p) => ({ label: ALT[p.kind], weight: p.weight })),
  };
  return { score, evidence, alt: top ? ALT[top.kind] : 'Unknown', components };
}
