import type { Candidate } from '../state/store';
import type { Find } from './types';

/** A candidate this close to a saved find is the same rise, at minimum. */
export const MATCH_MIN_M = 15;

const M_PER_DEG_LAT = 111_320;
const dist = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((a.lat - b.lat) * M_PER_DEG_LAT, (a.lng - b.lng) * M_PER_DEG_LAT * k);
};
const radius = (f: Find) => Math.max(MATCH_MIN_M, (f.diameter_m ?? 0) / 2);
const inside = (f: Find, [w, s, e, n]: [number, number, number, number]) => f.lng >= w && f.lng <= e && f.lat >= s && f.lat <= n;

/**
 * Pair scan candidates with saved finds, nearest pairs first; each find and each
 * candidate is used at most once. Finds inside the scanned window that no
 * candidate matched are "missing"; finds outside it are left alone.
 */
export function matchScan(cands: Candidate[], finds: Find[], window: [number, number, number, number]) {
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
  const seen = finds.filter((f) => used.has(f.id));
  const missing = finds.filter((f) => !used.has(f.id) && inside(f, window));
  return { matches, seen, missing };
}
