import { titleFor } from './altText.js';
import type { Candidate } from '../state/store.js';
import { fromUtm } from '../geo/utm.js';
import type { ScanCandidate } from './pipeline.js';

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Number scan results C-01, C-02... and convert UTM to lng/lat. */
export function toCandidates(sc: ScanCandidate[], zone: number): Candidate[] {
  return sc.map((c, i) => {
    const [lng, lat] = fromUtm(c.x, c.y, zone);
    return {
      id: `C-${String(i + 1).padStart(2, '0')}`,
      score: c.score,
      title: titleFor(c.alt, c.kind),
      diameterM: Math.round(c.diameterM),
      riseM: r1(c.heightM),
      alt: c.alt,
      lng,
      lat,
      outline: c.outline.map(([x, y]) => fromUtm(x, y, zone)),
      evidence: c.evidence,
      recorded: c.recorded,
      components: c.components,
      kind: c.kind,
      ...(c.setting ? { setting: c.setting } : {}),
    };
  });
}
