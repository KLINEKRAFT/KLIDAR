import type { Blob } from './blobs.js';
import { padShaped, PAD_UNSURE, type Penalty, type PenaltyKind } from './context.js';

export { domeMatch } from './template.js';
export { flowAccumulation, penalties } from './context.js';

/** Weights of the positive evidence; they sum to 1. */
export const W_PERSIST = 0.3;
export const W_MATCH = 0.3;
export const W_ROUND = 0.2;
export const W_HEIGHT = 0.2;
/**
 * A dip all the way round is noted but not scored. In engine 0.7.0 it added up to 12 points; on real
 * lidar the only rises it lifted were a knob in a borrow pit and a lump in pitted ground, and no known
 * mound gained from it. A dip counts as all round when it is at least this deep in this share of directions.
 */
export const DITCH_MIN_M = 0.15;
export const DITCH_MIN_RING = 0.75;
/** The ditch only counts round a rise at least this round; a dip round a ragged shape is usually a pit edge. */
export const DITCH_MIN_ROUND = 0.4;
/**
 * Points for a ring with no gap: dipping in all 8 directions, no deeper than the rise is tall, round a round
 * rise. Since engine 0.12.2 such a ring is scored again, with flag 'ring-hollow' and a warning in the evidence,
 * because cattle wear the same ring round a feeder or bale. A ring with any gap is still only noted.
 */
export const RING_POINTS = 6;

export const ALT: Record<PenaltyKind, string> = {
  drainage: 'Pond dam',
  'mima-field': 'Pimple mound field',
  'flat-pad': 'House or well pad',
  'linear-ridge': 'Terrace or berm',
  'tree-throw': 'Tree throw',
  'mapped-well': 'Oil or gas well pad',
  pond: 'Pond dam or spoil',
  roadside: 'Roadside fill or spoil',
  hollow: 'Rise in a pit or hollow',
  'rough-ground': 'Pitted or broken ground',
  'pond-near': 'Spoil near a pond',
  'pad-beside': 'Beside a pad',
  'mine-waste': 'Mine waste or tailings',
  'rough-surface': 'Bales, brush or rubble pile',
};

/**
 * Full marks from HEIGHT_FULL_M to HEIGHT_TOP_M, fading outside it. Until engine 0.9.1 full marks began at 0.5 m.
 * On the benchmark, background rises sit mostly at 0.4 to 0.7 m and labelled mounds at 0.8 m and up, so the
 * ramp now runs to 1 m: a 0.5 m rise loses 10 points and a 0.7 m rise 6. Until engine 0.11.0 full marks
 * stopped at 4 m and fell to none at 8 m, which marked down real mounds 4 to 8 m tall; they now run to 8 m
 * and fall to none at HEIGHT_ZERO_M. Large rises (scoreLarge) keep their own height rule.
 */
export const HEIGHT_FULL_M = 1;
export const HEIGHT_TOP_M = 8;
export const HEIGHT_ZERO_M = 12;
export const heightFit = (h: number) => (h < HEIGHT_FULL_M ? h / HEIGHT_FULL_M : h <= HEIGHT_TOP_M ? 1 : Math.max(0, 1 - (h - HEIGHT_TOP_M) / (HEIGHT_ZERO_M - HEIGHT_TOP_M)));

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
  /** 1 when a ring with no gap was scored (engine 0.7.0, and 0.12.2 on); absent when none was. */
  ditch?: number;
  /** Warnings that change how to read the score: 'ring-hollow', a ring that may be worn round a feeder. */
  flags?: string[];
  penalties: { label: string; weight: number }[];
  /** Set on large rises, which are scored on other parts; the four above are 0 there and must not be averaged or drawn. */
  large?: { steep: number; tall: number; compact: number; match: number; platform: number };
}

/** The size of a platform's level top, as an evidence line. */
export const flatTopLine = (b: Blob) => `Flat top about ${Math.round(b.topLengthM)} by ${Math.round(b.topWidthM)} m`;

/**
 * Score 0 to 100 for a small rise, with its evidence lines. With `sideSlope` given the rise is a
 * platform: `match` is its flat-top match, roundness reads its solidity, and the evidence words it as one.
 */
export function scoreBlob(b: Blob, persistence: number, match: number, pens: Penalty[], sideSlope?: number): { score: number; evidence: string[]; alt: string; components: ScoreComponents } {
  // A hollow deeper than the rise is tall is a rise standing in a pit or pond, not a mound with its ditch.
  const ringed = b.ditch >= DITCH_MIN_M && b.ditchRing >= DITCH_MIN_RING && b.ditch <= b.heightM && b.circularity >= DITCH_MIN_ROUND;
  const platform = sideSlope !== undefined;
  const roundness = platform ? b.solidity : b.circularity;
  const complete = ringed && b.ditchRing >= 1;
  const pos = W_PERSIST * Math.min(3, persistence) / 3 + W_MATCH * match + W_ROUND * roundness + W_HEIGHT * heightFit(b.heightM) + (complete ? RING_POINTS / 100 : 0);
  const neg = pens.reduce((s, p) => s + p.weight, 0);
  const score = Math.round(Math.max(0, Math.min(100, 100 * (pos - neg))));
  const evidence = [
    `Rises ${b.heightM.toFixed(1)} m`,
    `${Math.round(b.diameterM)} m across`,
    `Seen at ${Math.min(3, persistence)} of 3 scales`,
    ...(platform ? [
      `Flat-top match ${Math.round(match * 100)}%`,
      `Footprint ${Math.round(b.lengthM)} by ${Math.round(b.widthM)} m`,
      flatTopLine(b),
      `Sides ${Math.round(sideSlope * 100)}% slope, clear on ${b.clearSides} of 8 sides`,
    ] : [
      `Dome match ${Math.round(match * 100)}%`,
      `Roundness ${Math.round(b.circularity * 100)}%`,
    ]),
  ];
  if (complete) evidence.push(`Dip all the way round, ${b.ditch.toFixed(1)} m; cattle wear the same ring round a feeder or bale`);
  else if (ringed) evidence.push(`Dip all the way round, ${b.ditch.toFixed(1)} m (noted, not scored)`);
  else if (b.ditch > b.heightM && b.ditchRing >= DITCH_MIN_RING) evidence.push(`Sits in a hollow ${b.ditch.toFixed(1)} m deep`);
  else if (b.ditch > DITCH_MIN_M) evidence.push(`Dip beside it on some sides, ${b.ditch.toFixed(1)} m`);
  for (const p of pens) if (p.note) evidence.push(p.note);
  if (padShaped(b) && !pens.some((p) => p.kind === 'flat-pad')) evidence.push(PAD_UNSURE);
  const top = [...pens].sort((a, c) => c.weight - a.weight)[0];
  const components: ScoreComponents = {
    persistence: Math.min(3, persistence) / 3,
    match,
    roundness,
    height: heightFit(b.heightM),
    penalties: pens.map((p) => ({ label: ALT[p.kind], weight: p.weight })),
    ...(complete ? { ditch: 1, flags: ['ring-hollow'] } : {}),
  };
  return { score, evidence, alt: top ? ALT[top.kind] : 'Unknown', components };
}
