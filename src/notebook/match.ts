import type { Candidate } from '../state/store';
import type { Find } from './types';
import type { UtmWindow } from '../elevation/window';
import { toUtm } from '../geo/utm';
import { EDGE_MARGIN, MAX_CANDIDATES } from '../scan/pipeline';

/** A candidate this close to a saved find is the same rise, at minimum. */
export const MATCH_MIN_M = 15;

const M_PER_DEG_LAT = 111_320;
const dist = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((a.lat - b.lat) * M_PER_DEG_LAT, (a.lng - b.lng) * M_PER_DEG_LAT * k);
};
const radius = (f: Find) => Math.max(MATCH_MIN_M, (f.diameter_m ?? 0) / 2);
/** Deep enough inside the scanned UTM window that the scan could have returned it. */
const judgeable = (f: Find, win: UtmWindow) => {
  const [x, y] = toUtm(f.lng, f.lat, win.zone);
  const m = radius(f) + EDGE_MARGIN;
  return x - win.x0 >= m && win.x0 + win.w - x >= m && win.y0 - y >= m && y - (win.y0 - win.h) >= m;
};

/**
 * Pair scan candidates with saved finds, nearest pairs first; each find and each
 * candidate is used at most once. Finds well inside the scanned window that no
 * candidate matched are "missing"; finds the scan could not have returned are left alone.
 */
export function matchScan(cands: Candidate[], finds: Find[], window: UtmWindow) {
  const { matches, used } = matchFinds(cands, finds);
  const seen = finds.filter((f) => used.has(f.id));
  // A full list may have been cut at MAX_CANDIDATES; a find scoring at or below
  // the lowest returned score could have been cut, so it is not judged.
  const cut = cands.length >= MAX_CANDIDATES ? Math.min(...cands.map((c) => c.score)) : -Infinity;
  const missing = finds.filter((f) => !used.has(f.id) && f.score > cut && judgeable(f, window));
  return { matches, seen, missing };
}

/** Which candidate is which saved find: nearest pairs first, each find and each candidate used at most once. */
export function matchFinds(cands: Candidate[], finds: Find[]): { matches: Map<string, Find>; used: Set<string> } {
  const pairs: { c: Candidate; f: Find; d: number }[] = [];
  for (const c of cands) for (const f of finds) {
    const d = dist(c, f);
    if (d <= radius(f)) pairs.push({ c, f, d });
  }
  pairs.sort((a, b) => a.d - b.d);
  const matches = new Map<string, Find>();
  const used = new Set<string>();
  for (const p of pairs) {
    if (matches.has(p.c.id) || used.has(p.f.id)) continue;
    matches.set(p.c.id, p.f);
    used.add(p.f.id);
  }
  return { matches, used };
}
