import { titleFor } from '../scan/altText.js';
import type { Candidate } from '../state/store';
import type { KnownLatLng } from '../scan/client';
import type { HuntCandidate } from './service';

const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot((b.lat - a.lat) * 111000, (b.lng - a.lng) * 111000 * Math.cos((a.lat * Math.PI) / 180));

/**
 * A hunt's review queue as the map's candidates (H-01, H-02... best first), so the usual
 * card, dock, Save and Dismiss work on them. Known sites are matched here, on the phone,
 * the same way the scan matches them: within the site's radius plus half the rise.
 */
export function toQueueCandidates(rows: HuntCandidate[], known: KnownLatLng[]): Candidate[] {
  return rows.map((r, i) => {
    const d = r.diameter_m ?? 0;
    return {
      id: `H-${String(i + 1).padStart(2, '0')}`,
      score: r.score,
      title: titleFor(r.alt ?? 'Unknown'),
      diameterM: Math.round(d),
      riseM: Math.round((r.height_m ?? 0) * 10) / 10,
      alt: r.alt ?? 'Unknown',
      lat: r.lat,
      lng: r.lng,
      outline: r.outline ?? [],
      evidence: r.evidence ?? [],
      recorded: known.some((k) => metres(k, r) <= k.radiusM + d / 2),
      components: r.components ?? undefined,
    };
  });
}
