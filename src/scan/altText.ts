import { RIDGE_ALT } from './ridges.js';

/** The line under a candidate that says what else it could be. A ridge has no look-alike line: it says what it is. */
export function altLine(alt: string): string {
  if (alt === 'Unknown') return 'No common look-alike found.';
  if (alt === RIDGE_ALT) return 'A long winding ridge: it could be an effigy mound, or a natural or modern ridge.';
  return `Could also be: ${alt}.`;
}

/** A candidate's title: every one is a possibility, and a ridge is not a mound. */
export const titleFor = (alt: string): string => (alt === RIDGE_ALT ? RIDGE_ALT : 'Possible mound');

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The size line under a candidate. A ridge has a length and a crest; a mound has a width and a rise. */
export const measureLine = (alt: string, sizeM: number, riseM: number): string =>
  alt === RIDGE_ALT ? `${fmt(sizeM)} m long · crest ${fmt(riseM)} m` : `${fmt(sizeM)} m across · rise ${fmt(riseM)} m`;
