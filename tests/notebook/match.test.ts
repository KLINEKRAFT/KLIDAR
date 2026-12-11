import { matchScan, MATCH_MIN_M } from '../../src/notebook/match';
import { toUtm, utmZone } from '../../src/geo/utm';
import type { UtmWindow } from '../../src/elevation/window';
import type { Find } from '../../src/notebook/types';
import type { Candidate } from '../../src/state/store';

const M_LAT = 111_320;
const lat0 = 35.31, lng0 = -94.57;
const mLng = M_LAT * Math.cos((lat0 * Math.PI) / 180);
const at = (dx: number, dy: number) => ({ lat: lat0 + dy / M_LAT, lng: lng0 + dx / mLng });
const find = (id: string, dx: number, dy: number, diameter = 20): Find => ({
  id, seq: 1, ...at(dx, dy), outline: null, score: 70, height_m: 1, diameter_m: diameter, evidence: null, alt: null,
  status: 'new', confidence: null, notes: null, first_seen: '', last_seen: '', last_scan_missing: false,
});
const cand = (id: string, dx: number, dy: number): Candidate => ({ id, score: 80, title: '', diameterM: 20, riseM: 1, alt: 'Unknown', ...at(dx, dy), outline: [], evidence: [], recorded: false });
const zone = utmZone(lng0);
const [cx, cy] = toUtm(lng0, lat0, zone);
const win: UtmWindow = { x0: Math.round(cx - 1000), y0: Math.round(cy + 1000), w: 2000, h: 2000, zone };

test('a candidate on a saved find matches it', () => {
  const r = matchScan([cand('C-01', 3, 2)], [find('f1', 0, 0)], win);
  expect(r.matches.get('C-01')?.id).toBe('f1');
  expect(r.seen.map((f) => f.id)).toEqual(['f1']);
  expect(r.missing).toEqual([]);
});

test('two candidates in one radius: the nearer one wins', () => {
  const r = matchScan([cand('C-01', 9, 0), cand('C-02', 2, 0)], [find('f1', 0, 0)], win);
  expect(r.matches.get('C-02')?.id).toBe('f1');
  expect(r.matches.has('C-01')).toBe(false);
});

test('a find outside the scanned window is neither seen nor missing', () => {
  const r = matchScan([], [find('far', 5000, 5000)], win);
  expect(r.seen).toEqual([]);
  expect(r.missing).toEqual([]);
});

test('a find inside the window with no candidate is missing', () => {
  const r = matchScan([cand('C-01', 400, 0)], [find('f1', 0, 0)], win);
  expect(r.missing.map((f) => f.id)).toEqual(['f1']);
});

test('the match radius is at least 15 m', () => {
  expect(MATCH_MIN_M).toBe(15);
  expect(matchScan([cand('C-01', 14, 0)], [find('f1', 0, 0, 10)], win).matches.size).toBe(1);
  expect(matchScan([cand('C-01', 20, 0)], [find('f1', 0, 0, 10)], win).matches.size).toBe(0);
  expect(matchScan([cand('C-01', 25, 0)], [find('f1', 0, 0, 60)], win).matches.size).toBe(1);
});

test('a find too close to the scan edge to come back as a candidate is not marked missing', () => {
  const r = matchScan([], [find('edge', 990, 0), find('deep', 500, 0)], win);
  expect(r.missing.map((f) => f.id)).toEqual(['deep']);
});

test('when the scan hit its candidate cap, finds scoring below the cut are not marked missing', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => ({ ...cand(`C-${i}`, -900 + i * 40, 800), score: 60 + i }));
  const low = { ...find('low', 0, -500), score: 55 };
  const high = { ...find('high', 0, -300), score: 95 };
  expect(matchScan(twenty, [low, high], win).missing.map((f) => f.id)).toEqual(['high']);
});
