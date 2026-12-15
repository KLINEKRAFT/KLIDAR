import { readFileSync } from 'node:fs';
import { legalRules } from '../../src/ui/legal';
const lawCards = () => legalRules();

const css = readFileSync('src/styles/base.css', 'utf8');
const rule = (sel: string): string => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const all = [...css.matchAll(new RegExp(`(?:^|\\n|, )${esc}(?:, [^{]*)? \\{([^}]*)\\}`, 'g'))].map((m) => m[1]);
  if (!all.length) throw new Error(`no rule for ${sel}`);
  return all.join(' ');
};

// KL-036: icon and label sit on one line with a gap.
test.each(['.scan-btn', '.cand-act'])('%s lines its icon up with its label', (sel) => {
  expect(rule(sel)).toMatch(/display:\s*inline-flex/);
  expect(rule(sel)).toMatch(/align-items:\s*center/);
  expect(rule(sel)).toMatch(/gap:\s*8px/);
});

// KL-037: the map credit is a square chip in the app's own type.
test('the map credit has no rounded corners and uses the mono face', () => {
  const r = rule('.maplibregl-map .maplibregl-ctrl.maplibregl-ctrl-attrib.maplibregl-compact');
  expect(r).toMatch(/border-radius:\s*0/);
  expect(r).toMatch(/var\(--mono\)/);
});

// KL-038: nothing behind a sheet shows through it.
test('sheets are opaque in every colour scheme', () => {
  expect(rule('.sheet')).toMatch(/background:\s*linear-gradient\(var\(--panel\), var\(--panel\)\), var\(--bg\)/);
});

// KL-042
test('the search clear button uses the theme colour, not the browser blue', () => {
  expect(css).toMatch(/input\[type='search'\]::-webkit-search-cancel-button \{[^}]*appearance:\s*none[^}]*background:\s*var\(--dim\)/);
});
test('site filters stack on a phone', () => {
  expect(rule('.filters')).toMatch(/minmax\(200px, 1fr\)/);
});
test('a long toast wraps inside the screen', () => {
  const r = rule('.toast');
  expect(r).toMatch(/max-width:\s*calc\(100vw - 32px\)/);
  expect(r).not.toMatch(/white-space:\s*nowrap/);
});
test('the two rows of terrain views share one line between them', () => {
  expect(css).toMatch(/\.view-seg \+ \.view-seg \{[^}]*margin-top:\s*-1px/);
});
test('a hint before law cards has a gap', () => {
  expect(css).toMatch(/\.sheet \.hint \+ \.laws \{[^}]*margin-top/);
});
test('law cards use the same drawn frame as panels, so the cut corners have a border', () => {
  const laws = lawCards();
  laws.querySelectorAll('.law').forEach((n) => expect(n.getAttribute('data-augmented-ui')).toBe('tl-clip br-clip border'));
  expect(laws.querySelectorAll('.law').length).toBe(3);
  expect(rule('.law')).toMatch(/--aug-border-bg:\s*var\(--line\)/);
  expect(rule('.law')).not.toMatch(/clip-path/);
});

// KL-051: the map status line sits below the map credit, which starts at the same height and is 34 px tall with its margin.
test('the map status line starts below the map credit', () => {
  const px = (r: string) => Number(/top:\s*calc\(var\(--safe-top\) \+ (\d+)px\)/.exec(r)?.[1]);
  const credit = px(rule('.maplibregl-map .maplibregl-ctrl-top-left'));
  const status = px(rule('.status-root'));
  expect(status).toBeGreaterThanOrEqual(credit + 40);
});

// KL-069: small secondary controls get a 44 px tap area without growing on screen.
test('the phone link and the 3D colour pickers have a 44 px tap area', () => {
  expect(rule(".rule a[href^='tel:']")).toMatch(/padding:\s*13px/);
  expect(rule('.pc-pick')).toMatch(/min-height:\s*44px/);
});

test('the zoom buttons are hidden by default and shown on a wide screen with a mouse', () => {
  expect(rule('.zoom-ctl')).toMatch(/display:\s*none/);
  expect(css).toMatch(/@media \(min-width: 768px\) and \(pointer: fine\) \{[^@]*\.zoom-ctl(?:, [^{]*)? \{[^}]*display:\s*flex/);
});

test('the scale bar is hidden by default, shown on a wide screen with a mouse, in the app type', () => {
  expect(rule('.maplibregl-ctrl-scale')).toMatch(/display:\s*none/);
  expect(css).toMatch(/@media \(min-width: 768px\) and \(pointer: fine\) \{[^@]*\.maplibregl-ctrl-scale \{[^}]*display:\s*block/);
  expect(rule('.maplibregl-ctrl-scale')).toMatch(/var\(--mono\)/);
  expect(rule('.maplibregl-ctrl-scale')).toMatch(/border-radius:\s*0/);
});

test('on a wide screen with a mouse the sheet docks to the right and the backdrop goes away', () => {
  const m = /@media \(min-width: 1100px\) and \(pointer: fine\) \{([^@]*)\}\s*(?:\/\*|\n\.|\n@|$)/.exec(css);
  expect(m, 'wide media block').not.toBeNull();
  const block = m![1];
  expect(block).toMatch(/\.sheet(?:, [^{]*)? \{[^}]*right:\s*0[^}]*width:\s*420px/);
  expect(block).toMatch(/\.sheet(?:, [^{]*)? \{[^}]*left:\s*auto/);
  expect(block).toMatch(/\.backdrop \{[^}]*display:\s*none/);
  // The controls move out from under the panel while it is open.
  for (const c of ['.menu-btn', '.rail', '.zoom-ctl', '.search', '.dock', '.maplibregl-map .maplibregl-ctrl-bottom-right']) expect(block, c).toContain(`body:has(.sheet) ${c}`);
});

test('the docked-panel block comes after the later candidate sheet rule so the panel is full height', () => {
  expect(css.lastIndexOf('@media (min-width: 1100px) and (pointer: fine)')).toBeGreaterThan(css.indexOf(".sheet[data-sheet='candidate'] {"));
});

test('the zoom group sits beside the top of the rail, clear of the dock, and follows the docked panel', () => {
  expect(rule('.zoom-ctl')).toMatch(/right:\s*calc\(var\(--safe-right\) \+ var\(--zoom-off\)\)/);
  expect(rule('.zoom-ctl')).toMatch(/--zoom-off:\s*64px/);
  expect(css).toMatch(/@media \(max-height: 700px\) \{[^@]*\.zoom-ctl(?:, [^{]*)? \{[^}]*--zoom-off:\s*120px/);
  expect(css).toMatch(/body:has\(\.sheet\) \.zoom-ctl(?:, [^{]*)? \{[^}]*432px \+ var\(--zoom-off\)/);
});

test('the scale bar and credit stay low on a phone and rise above the expanded dock on desktop', () => {
  const base = /bottom:\s*calc\(var\(--safe-bottom\) \+ (\d+)px\)/.exec(rule('.maplibregl-map .maplibregl-ctrl-bottom-right'));
  expect(Number(base![1])).toBeLessThanOrEqual(100);
  const m = /@media \(min-width: 768px\) and \(pointer: fine\) \{[^@]*\.maplibregl-map \.maplibregl-ctrl-bottom-right \{[^}]*bottom:\s*calc\(var\(--safe-bottom\) \+ (\d+)px\)/.exec(css);
  expect(m, 'desktop rule').not.toBeNull();
  expect(Number(m![1])).toBeGreaterThanOrEqual(262);
});

test('the panels along the map edge also move out from under the docked panel', () => {
  const m = /@media \(min-width: 1100px\) and \(pointer: fine\) \{([^@]*)\}\s*$/.exec(css);
  expect(m, 'wide media block at the end').not.toBeNull();
  const block = m![1];
  for (const c of ['.recent', '.search-hint', '.status-root']) expect(block, c).toMatch(new RegExp(`body:has\\(\\.sheet\\) ${c.replace('.', '\\.')}[^{]*\\{[^}]*right:\\s*calc\\(var\\(--safe-right\\) \\+ 496px\\)`));
  for (const c of ['.scan-panel', '.no-cov', '.draw-panel']) expect(block, c).toMatch(new RegExp(`body:has\\(\\.sheet\\) ${c.replace('.', '\\.')}[^{]*\\{[^}]*right:\\s*calc\\(var\\(--safe-right\\) \\+ 444px\\)`));
});

test('the aerial slider group is desktop only, hides on full-screen pages and follows the docked panel', () => {
  expect(rule('.aerial-ctl')).toMatch(/display:\s*none/);
  expect(rule('.aerial-ctl')).toMatch(/right:\s*calc\(var\(--safe-right\) \+ var\(--zoom-off\)\)/);
  expect(css).toMatch(/@media \(min-width: 768px\) and \(pointer: fine\) \{[^@]*\.aerial-ctl \{[^}]*display:\s*flex/);
  expect(css).toMatch(/\.page-open [^{]*\.aerial-ctl[^{]*\{[^}]*visibility:\s*hidden/);
  expect(css).toMatch(/body:has\(\.sheet\) \.aerial-ctl[^{]*\{[^}]*432px \+ var\(--zoom-off\)/);
});
