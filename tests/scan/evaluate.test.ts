import { ENGINE_VERSION } from '../../src/scan/pipeline';
import { evaluate, runTestSet, testBounds, type SiteResult } from '../../src/scan/evaluate';
import { mountAccuracy } from '../../src/ui/accuracy';
import { createStore, initialState } from '../../src/state/store';
import type { SitesService } from '../../src/data/service';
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

const labelled = (id: string, status: 'promising' | 'ruled_out', score: number, lat = 36.1) => ({
  id, seq: Number(id.slice(1)), lat, lng: -95.9, outline: null, score, height_m: 1, diameter_m: 20, evidence: null, alt: null,
  status, confidence: null, notes: null, first_seen: '2026-12-01', last_seen: '2026-12-01', last_scan_missing: false,
});

test('the accuracy sheet compares saved scores of Promising and Ruled out finds', () => {
  const finds = [labelled('f1', 'promising', 82), labelled('f2', 'promising', 64), labelled('f3', 'ruled_out', 70), labelled('f4', 'ruled_out', 30)];
  const store = createStore({ ...initialState(), sheet: 'accuracy' as const, finds });
  const root = document.createElement('div');
  mountAccuracy(root, store, async () => []);
  const text = root.textContent!;
  expect(text).toContain('2 Promising · 2 Ruled out');
  expect(text).toMatch(/75% of pairs/);
  expect(text).toMatch(/your own calls, not confirmed sites/i);
  expect(root.querySelector('.acc-cutoffs')!.textContent).toMatch(/60\+.*2 of 2.*1 of 2/);
});

test('rescanning labelled finds shows current-engine scores and which parts differ', async () => {
  const finds = [labelled('f1', 'promising', 40), labelled('f2', 'ruled_out', 90, 36.2)];
  const store = createStore({ ...initialState(), sheet: 'accuracy' as const, finds });
  const root = document.createElement('div');
  const comp = (p: number, flag?: string) => ({ persistence: p, match: 0.5, roundness: 0.5, height: 1, penalties: flag ? [{ label: flag, weight: 0.2 }] : [] });
  const scan = vi.fn(async (v: { bounds: number[] }) => v.bounds[1] < 36.15
    ? [{ ...c(36.1, -95.9), score: 88, components: comp(1) }]
    : [{ ...c(36.2, -95.9), score: 20, components: comp(0.33, 'Pond dam') }]);
  mountAccuracy(root, store, scan);
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Rescan labelled finds')!.click();
  await vi.waitFor(() => expect(root.textContent).toMatch(new RegExp(`Engine ${ENGINE_VERSION.replace(/\./g, '\\.')}.*100% of pairs`)));
  const parts = root.querySelector('.acc-parts')!.textContent!;
  expect(parts).toMatch(/Scales seen.*100%.*33%/);
  expect(parts).toMatch(/Pond dam.*0 of 1.*1 of 1/);
});

test('with no labels and no test sites the sheet explains both', () => {
  const store = createStore({ ...initialState(), sheet: 'accuracy' as const });
  const root = document.createElement('div');
  mountAccuracy(root, store, async () => []);
  expect(root.textContent).toMatch(/Mark finds Promising or Ruled out/);
  expect(root.textContent).toContain('No test sites yet');
});

const HERE = { lat: 12.34567, lng: -98.76543 };
const cs = (lat: number, lng: number, score: number): Candidate => ({ ...c(lat, lng), score });

test('a site result carries the best score among candidates within its catch distance', async () => {
  const scan = async () => [cs(12.34567, -98.76543, 55), cs(12.34570, -98.76543, 80), cs(12.5, -98.76543, 95)];
  const out: SiteResult[] = [];
  for await (const r of runTestSet([site({ id: 'a', ...HERE })], scan)) out.push(r);
  expect(out[0].score).toBe(80);
});

test('a site result has no score when nothing is near it or the scan failed', async () => {
  const out: SiteResult[] = [];
  for await (const r of runTestSet([site({ id: 'a', ...HERE })], async () => [cs(12.5, -98.76543, 95)])) out.push(r);
  for await (const r of runTestSet([site({ id: 'b', ...HERE })], async () => { throw new Error('boom'); })) out.push(r);
  expect(out.map((r) => [r.status, r.score])).toEqual([['missed', null], ['error', null]]);
});

function fakeSvc(over: Partial<SitesService> = {}): SitesService {
  return {
    configured: true, session: vi.fn(async () => 'c@x'), signIn: vi.fn(), signOut: vi.fn(),
    list: vi.fn(async () => ({ data: [] })), add: vi.fn(), update: vi.fn(async () => ({ data: [] })), remove: vi.fn(),
    ...over,
  } as unknown as SitesService;
}
const runTest = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Run test')!.click();

test('after a run each scanned site gets its engine result saved, and the sites are reloaded once', async () => {
  const sites = [site({ id: 'hit', name: 'Hit', ...HERE }), site({ id: 'miss', name: 'Miss', lat: 12.4, lng: HERE.lng }), site({ id: 'bad', name: 'Bad', lat: 12.45, lng: HERE.lng })];
  const store = createStore({ ...initialState(), sheet: 'accuracy' as const, knownSites: sites });
  const root = document.createElement('div');
  const svc = fakeSvc();
  const scan = async (v: { bounds: number[] }) => {
    if (v.bounds[1] > 12.44) throw new Error('boom');
    return [cs(12.34567, -98.76543, 80)];
  };
  mountAccuracy(root, store, scan as never, svc);
  runTest(root);
  await vi.waitFor(() => expect(svc.list).toHaveBeenCalledTimes(1));
  expect(svc.update).toHaveBeenCalledTimes(2);
  expect(svc.update).toHaveBeenCalledWith('hit', { engine_score: 80, engine_version: ENGINE_VERSION });
  expect(svc.update).toHaveBeenCalledWith('miss', { engine_score: null, engine_version: ENGINE_VERSION });
});

test('a failed save of the engine result does not stop the run', async () => {
  const sites = [site({ id: 'a', name: 'Alpha', ...HERE }), site({ id: 'b', name: 'Bravo', lat: 12.4, lng: HERE.lng })];
  const store = createStore({ ...initialState(), sheet: 'accuracy' as const, knownSites: sites });
  const root = document.createElement('div');
  const svc = fakeSvc({ update: vi.fn(async () => ({ error: 'offline' })) });
  mountAccuracy(root, store, async () => [cs(12.34567, -98.76543, 80)], svc);
  runTest(root);
  await vi.waitFor(() => expect(root.textContent).toContain('Alpha'));
  await vi.waitFor(() => expect(root.textContent).toContain('Bravo'));
  expect(svc.update).toHaveBeenCalledTimes(2);
});
