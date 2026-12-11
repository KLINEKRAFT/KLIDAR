import { labelSets, rankAgreement, cutoffs, matchScore, rescanFinds, partMeans } from '../../src/scan/labels';
import type { Find } from '../../src/notebook/types';
import type { Candidate } from '../../src/state/store';

const find = (p: Partial<Find>): Find => ({
  id: 'f', seq: 1, lat: 36.1, lng: -95.9, outline: null, score: 50, height_m: 1, diameter_m: 20, evidence: null, alt: null,
  status: 'new', confidence: null, notes: null, first_seen: '2026-12-01', last_seen: '2026-12-01', last_scan_missing: false, ...p,
});
const cand = (lat: number, lng: number, score: number, extra: Partial<Candidate> = {}): Candidate => ({
  id: 'C', score, title: 'Possible mound', diameterM: 20, riseM: 1, alt: 'Unknown', lat, lng, outline: [], evidence: [], recorded: false, ...extra,
});

test('labelSets splits Promising from Ruled out and ignores the rest', () => {
  const s = labelSets([find({ id: 'a', status: 'promising' }), find({ id: 'b', status: 'ruled_out' }), find({ id: 'c', status: 'new' }), find({ id: 'd', status: 'unsure' })]);
  expect(s.promising.map(f => f.id)).toEqual(['a']);
  expect(s.ruledOut.map(f => f.id)).toEqual(['b']);
});

test('rankAgreement is how often a promising score beats a ruled-out one, ties count half', () => {
  expect(rankAgreement([80, 90], [10, 20])).toBe(1);
  expect(rankAgreement([10], [80])).toBe(0);
  expect(rankAgreement([50], [50])).toBe(0.5);
  expect(rankAgreement([60, 40], [50])).toBe(0.5);
  expect(rankAgreement([], [50])).toBeNull();
  expect(rankAgreement([50], [])).toBeNull();
});

test('cutoffs count what each score threshold keeps', () => {
  const rows = cutoffs([85, 72, 55, 30], [65, 45, 20], [50, 70]);
  expect(rows).toEqual([
    { min: 50, promising: 3, ruledOut: 1 },
    { min: 70, promising: 2, ruledOut: 0 },
  ]);
});

test('matchScore takes the nearest candidate within reach of the find, else null', () => {
  const f = find({ lat: 36.1, lng: -95.9, diameter_m: 20 });
  expect(matchScore(f, [cand(36.1001, -95.9, 70), cand(36.1, -95.9, 64)])?.score).toBe(64);
  expect(matchScore(f, [cand(36.11, -95.9, 90)])).toBeNull();
  // A large find reaches further than the 15 m floor.
  expect(matchScore(find({ diameter_m: 80 }), [cand(36.1003, -95.9, 55)])?.score).toBe(55);
});

test('rescanFinds scans a box around each labelled find and reports the new score', async () => {
  const finds = [
    find({ id: 'a', status: 'promising', lat: 36.1, lng: -95.9 }),
    find({ id: 'b', status: 'ruled_out', lat: 36.2, lng: -95.8 }),
    find({ id: 'c', status: 'new' }),
    find({ id: 'd', status: 'promising', lat: 36.3, lng: -95.7 }),
  ];
  const scan = vi.fn()
    .mockResolvedValueOnce([cand(36.1, -95.9, 77)])
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error('no-tiles'));
  const out = [];
  for await (const r of rescanFinds(finds, scan)) out.push(r);
  expect(scan).toHaveBeenCalledTimes(3);
  const [w, s, e, n] = scan.mock.calls[0][0].bounds;
  expect(w).toBeLessThan(-95.9); expect(e).toBeGreaterThan(-95.9); expect(s).toBeLessThan(36.1); expect(n).toBeGreaterThan(36.1);
  expect(out.map(r => [r.find.id, r.score, r.error ?? null])).toEqual([['a', 77, null], ['b', 0, null], ['d', null, 'no-tiles']]);
  expect(out[1].seen).toBe(false);
});

test('partMeans averages each score part and counts look-alike flags per label', () => {
  const comp = (persistence: number, flag?: string) => ({ persistence, match: 0.5, roundness: 0.5, height: 1, penalties: flag ? [{ label: flag, weight: 0.2 }] : [] });
  const m = partMeans([
    { components: comp(1) }, { components: comp(0.5, 'Pond dam') }, { components: undefined },
  ]);
  expect(m.n).toBe(2);
  expect(m.persistence).toBeCloseTo(0.75);
  expect(m.flags).toEqual({ 'Pond dam': 1 });
});
