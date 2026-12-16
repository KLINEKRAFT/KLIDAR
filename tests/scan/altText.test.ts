import { altLine, lookAlikeText, measureLine, titleFor } from '../../src/scan/altText';
import { GROUP_ALT, kindOf, RING_ALT } from '../../src/scan/kinds';
import { RIDGE_ALT } from '../../src/scan/ridges';
import { toCandidates } from '../../src/scan/candidates';

test('look-alike line reads as a look-alike, as nothing found, or as what a ridge is', () => {
  expect(altLine('Unknown')).toBe('No common look-alike found.');
  expect(altLine('Terrace or berm')).toBe('Could also be: Terrace or berm.');
  const ridge = altLine(RIDGE_ALT);
  expect(ridge).not.toMatch(/Could also be/);
  expect(ridge).toMatch(/natural or modern/);
});

test('a ridge candidate is titled for what it is, not as a mound', () => {
  expect(titleFor(RIDGE_ALT)).toBe(RIDGE_ALT);
  expect(titleFor('Unknown')).toBe('Possible mound');
  expect(titleFor('Pond dam')).toBe('Possible mound');
  const sc = { x: 500000, y: 4000000, outline: [], score: 70, heightM: 0.5, diameterM: 300, evidence: [], alt: RIDGE_ALT, recorded: false, kind: 'ridge' as const };
  expect(toCandidates([sc], 15)[0].title).toBe(RIDGE_ALT);
});

test('a ridge is measured by length and crest, a mound by width and rise', () => {
  expect(measureLine(RIDGE_ALT, 310, 0.5)).toBe('310 m long · crest 0.5 m');
  expect(measureLine('Unknown', 22, 1.4)).toBe('22 m across · rise 1.4 m');
  expect(measureLine('Pond dam', 22, 1)).toBe('22 m across · rise 1 m');
});

test('kindOf reads the kind, or falls back to the label', () => {
  expect(kindOf({ alt: RIDGE_ALT })).toBe('ridge');
  expect(kindOf({ alt: RING_ALT })).toBe('ring');
  expect(kindOf({ alt: GROUP_ALT })).toBe('group');
  expect(kindOf({ alt: 'Pond dam' })).toBe('mound');
  expect(kindOf({ kind: 'platform', alt: 'Unknown' })).toBe('platform');
  expect(kindOf({ kind: null, alt: null })).toBe('mound');
});

test('titles, size lines and look-alike text by kind', () => {
  expect(titleFor('House or well pad', 'platform')).toBe('Possible platform mound');
  expect(titleFor(RING_ALT)).toBe(RING_ALT);
  expect(titleFor(GROUP_ALT)).toBe(GROUP_ALT);
  expect(titleFor('Unknown', 'large')).toBe('Possible mound');
  expect(measureLine(RING_ALT, 76, 0.6)).toBe('76 m across · ditch 0.6 m');
  expect(measureLine(GROUP_ALT, 250, 3)).toBe('250 m across · tallest 3 m');
  expect(measureLine('Unknown', 49, 1.8, 'platform')).toBe('49 m across · rise 1.8 m');
  expect(altLine(RING_ALT)).not.toMatch(/Could also be/);
  expect(altLine(GROUP_ALT)).not.toMatch(/Could also be/);
  expect(lookAlikeText('Unknown')).toBe('');
  expect(lookAlikeText(RING_ALT)).toBe('');
  expect(lookAlikeText(RIDGE_ALT)).toBe('');
  expect(lookAlikeText('Pond dam')).toBe('Pond dam');
});
