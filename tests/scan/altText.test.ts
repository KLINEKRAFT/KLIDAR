import { altLine, titleFor } from '../../src/scan/altText';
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
  const sc = { x: 500000, y: 4000000, outline: [], score: 70, heightM: 0.5, diameterM: 300, evidence: [], alt: RIDGE_ALT, recorded: false };
  expect(toCandidates([sc], 15)[0].title).toBe(RIDGE_ALT);
});
