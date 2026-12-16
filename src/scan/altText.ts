import { GROUP_ALT, kindOf, PLATFORM_TITLE, RING_ALT, type CandidateKind } from './kinds.js';
import { RIDGE_ALT } from './ridges.js';

/** The line under a candidate that says what else it could be. A ridge, ring or group has no look-alike line: it says what it is. */
export function altLine(alt: string, kind?: CandidateKind): string {
  const k = kindOf({ kind, alt });
  if (k === 'ridge') return 'A long winding ridge: it could be an effigy mound, or a natural or modern ridge.';
  if (k === 'ring') return 'A ring of ditch or bank: it could be an earthwork enclosure, or a natural or modern ring.';
  if (k === 'group') return 'Several rises of different sizes close together: it could be a mound group, or natural knolls.';
  if (alt === 'Unknown') return 'No common look-alike found.';
  return `Could also be: ${alt}.`;
}

/** A candidate's title: every one is a possibility, and a ridge, ring or group is not a mound. */
export function titleFor(alt: string, kind?: CandidateKind): string {
  switch (kindOf({ kind, alt })) {
    case 'platform': return PLATFORM_TITLE;
    case 'ridge': return RIDGE_ALT;
    case 'ring': return RING_ALT;
    case 'group': return GROUP_ALT;
    default: return 'Possible mound';
  }
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The size line under a candidate. A ridge has a length and a crest, a ring a ditch, a group its tallest rise; a mound has a width and a rise. */
export function measureLine(alt: string, sizeM: number, riseM: number, kind?: CandidateKind): string {
  switch (kindOf({ kind, alt })) {
    case 'ridge': return `${fmt(sizeM)} m long · crest ${fmt(riseM)} m`;
    case 'ring': return `${fmt(sizeM)} m across · ditch ${fmt(riseM)} m`;
    case 'group': return `${fmt(sizeM)} m across · tallest ${fmt(riseM)} m`;
    default: return `${fmt(sizeM)} m across · rise ${fmt(riseM)} m`;
  }
}

/** The look-alike as plain text, or '' when there is none or the label is the candidate's own name. */
export function lookAlikeText(alt: string, kind?: CandidateKind): string {
  if (alt === 'Unknown') return '';
  const k = kindOf({ kind, alt });
  return k === 'ridge' || k === 'ring' || k === 'group' ? '' : alt;
}
