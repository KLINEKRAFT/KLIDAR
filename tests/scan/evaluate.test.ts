import { evaluate, runTestSet, testBounds, type SiteResult } from '../../src/scan/evaluate';
import { mountAccuracy } from '../../src/ui/accuracy';
import { createStore, initialState } from '../../src/state/store';
import type { KnownSite } from '../../src/data/knownSites';
import type { Candidate } from '../../src/state/store';

const pt = (id: string, x: number, y: number, radiusM = 10) => ({ id, x, y, radiusM });
const cand = (x: number, y: number) => ({ x, y, outline: [], score: 70, heightM: 1, diameterM: 20, evidence: [], alt: 'Unknown', recorded: false });

test('evaluate counts caught, missed and false hits', () => {
  const r = evaluate([pt('a', 0, 0), pt('b', 100, 0), pt('c', 500, 500, 40)], [cand(5, 5), cand(530, 500), cand(300, 300), cand(-200, 0)]);
  expect(r.caught).toEqual(['a', 'c']);
  expect(r.missed).toEqual(['b']);
  expect(r.falseHits).toBe(2);
});

test('a candidate within 15 m counts even for a tiny radius', () => {
  expect(evaluate([pt('a', 0, 0, 2)], [cand(12, 0)]).caught).toEqual(['a']);
});

const site = (p: Partial<KnownSite>): KnownSite => ({ id: 'x', name: 'X', kind: 'house', lat: 35.31402, lng: -94.5646, precision_m: 15, is_test: true, ...p });
const c = (lat: number, lng: number): Candidate => ({ id: 'C-01', score: 80, title: 'Possible mound', diameterM: 20, riseM: 1, alt: 'Unknown', lat, lng, outline: [], evidence: [], recorded: false });

test('testBounds is a 600 m box around the site', () => {
  const [w, s, e, n] = testBounds(site({}));
  expect((n - s) * 111000).toBeCloseTo(600, -1);
  expect(w).toBeLessThan(-94.5646);
  expect(e).toBeGreaterThan(-94.5646);
});

test('runTestSet scans only test sites and labels big ones as relief checks', async () => {
  const sites = [
    site({ id: 'a', name: 'Hit' }),
    site({ id: 'b', name: 'Not a test', is_test: false }),
    site({ id: 'c', name: 'Miss', lat: 35.4 }),
    site({ id: 'd', name: 'Big', size_m: 100, lat: 35.5 }),
  ];
  const scan = vi.fn(async () => [c(35.31402, -94.5646), c(35.3155, -94.5646)]);
  const out: SiteResult[] = [];
  for await (const r of runTestSet(sites, scan)) out.push(r);
  expect(out.map((r) => [r.site.name, r.status])).toEqual([['Hit', 'caught'], ['Miss', 'missed'], ['Big', 'relief-missed']]);
  expect(out[0].falseHits).toBe(1);
  expect(scan).toHaveBeenCalledTimes(3);
});

test('the accuracy sheet runs the test set and shows totals', async () => {
  const store = createStore({ ...initialState(), sheet: 'accuracy' as const, knownSites: [site({ id: 'a', name: 'Hit' }), site({ id: 'c', name: 'Miss', lat: 35.4 })] });
  const root = document.createElement('div');
  mountAccuracy(root, store, async () => [c(35.31402, -94.5646)]);
  expect(root.textContent).toContain('2 test sites');
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Run test')!.click();
  await vi.waitFor(() => expect(root.textContent).toContain('Caught 1 of 2'));
  expect(root.textContent).toContain('Hit');
  expect(root.textContent).toContain('Missed');
});

test('with no test sites the sheet explains how to add them', () => {
  const store = createStore({ ...initialState(), sheet: 'accuracy' as const });
  const root = document.createElement('div');
  mountAccuracy(root, store, async () => []);
  expect(root.textContent).toContain('No test sites yet');
});
