import { RIDGE_ALT } from './ridges.js';

/** What kind of possibility a candidate is. Rows saved before kinds existed carry none: see kindOf. */
export type CandidateKind = 'mound' | 'platform' | 'large' | 'ridge' | 'ring' | 'group';

export const PLATFORM_TITLE = 'Possible platform mound';
export const RING_ALT = 'Possible ring or enclosure';
export const GROUP_ALT = 'Group of rises';

/** A candidate's kind: the stored one when set, otherwise read from its label (ridges, rings and groups carry their own). */
export function kindOf(c: { kind?: CandidateKind | null; alt?: string | null }): CandidateKind {
  if (c.kind) return c.kind;
  if (c.alt === RIDGE_ALT) return 'ridge';
  if (c.alt === RING_ALT) return 'ring';
  if (c.alt === GROUP_ALT) return 'group';
  return 'mound';
}
