import { readFileSync } from 'node:fs';
import { layoutBoxes, type Box } from '../../src/ui/layout';

const css = readFileSync('src/styles/base.css', 'utf8');
const overlaps = (a: Box, b: Box) => a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;

// KL-015: every control shows keyboard focus, a pressed state and a disabled state.
test('controls have a visible keyboard focus ring that the chamfer cannot clip', () => {
  const rule = /:focus-visible \{([^}]*)\}/.exec(css);
  expect(rule).not.toBeNull();
  expect(rule![1]).toMatch(/outline:\s*2px solid/);
  // A negative offset keeps the ring inside the clip-path.
  expect(rule![1]).toMatch(/outline-offset:\s*-\d+px/);
  // On an accent fill the ring must not be the accent colour.
  expect(css).toMatch(/\.accent:focus-visible[^{]*\{[^}]*outline-color:\s*var\(--on-accent\)/);
  // The search box removes the input outline, so the box itself must show focus.
  expect(css).toMatch(/\.search:focus-within \{[^}]*--aug-border-bg:\s*var\(--accent\)/);
});

test('buttons show pressed and disabled states', () => {
  expect(css).toMatch(/button:active:not\(:disabled\) \{[^}]*opacity/);
  expect(css).toMatch(/button:disabled \{[^}]*opacity:\s*0\.4/);
});

// KL-016: markers keep their drawn size but take a 44 px tap.
test.each(['.reticle', '.site-mark', '.find-mark', '.pub-mark'])('%s has a 44 px tap area', (sel) => {
  const list = /\n([^\n{]*)::before \{([^}]*width:\s*44px;[^}]*height:\s*44px[^}]*)\}/.exec(css);
  expect(list).not.toBeNull();
  expect(list![1]).toContain(`${sel}::before`.replace('::before', ''));
});

// KL-017: a card must not grow past its slot because of a long one-line evidence string.
test('candidate cards cannot grow wider than their slot', () => {
  expect(/\n\.cand \{([^}]*)\}/.exec(css)![1]).toMatch(/min-width:\s*0/);
});

// KL-019: six rail buttons. On a short screen they sit in two columns.
test('the rail fits on a phone held sideways', () => {
  const b = layoutBoxes(844, 390, { safeTop: 0, safeBottom: 21, expanded: false });
  expect(b.rail.bottom).toBeLessThanOrEqual(390);
  expect(overlaps(b.rail, b.dock)).toBe(false);
  expect(overlaps(b.rail, b.scan)).toBe(false);
  expect(overlaps(b.rail, b.status)).toBe(false);
  expect(css).toMatch(/@media \(max-height: 700px\) \{[^@]*\.rail \{[^}]*grid-template-columns: repeat\(2/);
  expect(css).toMatch(/@media \(max-height: 480px\) \{[^@]*\.rail \{[^}]*grid-template-columns: repeat\(3/);
});

test('the rail clears the open candidate card on a small phone', () => {
  const b = layoutBoxes(375, 667, { safeTop: 20, safeBottom: 0, expanded: true });
  expect(overlaps(b.rail, b.dock)).toBe(false);
  expect(overlaps(b.rail, b.scan)).toBe(false);
  expect(overlaps(b.rail, b.status)).toBe(false);
  expect(overlaps(b.rail, b.coords)).toBe(false);
});

test('on a tall phone the rail is one column of six and clears the dock', () => {
  const b = layoutBoxes(390, 844, { safeTop: 47, safeBottom: 34, expanded: true });
  expect(b.rail.right - b.rail.left).toBe(44);
  expect(b.rail.bottom - b.rail.top).toBe(6 * 44 + 5 * 8);
  expect(overlaps(b.rail, b.dock)).toBe(false);
});

// KL-020: sheets stop growing with the window.
test('sheets are at most 520 px wide from tablet width up', () => {
  expect(css).toMatch(/@media \(min-width: 768px\) \{[^@]*\.sheet \{[^}]*calc\(50% - 260px\)/);
});
