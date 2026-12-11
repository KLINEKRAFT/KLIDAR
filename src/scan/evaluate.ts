import type { Candidate } from '../state/store';
import type { KnownSite } from '../data/knownSites';
import { toKnownPoints } from '../data/knownSites';
import { toUtm, utmZone } from '../geo/utm';
import type { KnownPoint, ScanCandidate } from './pipeline';
import type { ScanView } from './client';

/** A candidate this close to a label always counts as catching it. */
export const CATCH_MIN_M = 15;
/** Side of the box scanned around each test site. */
export const TEST_BOX_M = 600;
/** Sites larger than the scan's 60 m target are only a check that relief is seen. */
export const RELIEF_CHECK_M = 60;

export function evaluate(labels: KnownPoint[], cands: Pick<ScanCandidate, 'x' | 'y'>[]): { caught: string[]; missed: string[]; falseHits: number } {
  const near = (l: KnownPoint, c: { x: number; y: number }) => Math.hypot(c.x - l.x, c.y - l.y) <= Math.max(l.radiusM, CATCH_MIN_M);
  const caught = labels.filter((l) => cands.some((c) => near(l, c))).map((l) => l.id);
  const missed = labels.filter((l) => !caught.includes(l.id)).map((l) => l.id);
  const falseHits = cands.filter((c) => !labels.some((l) => near(l, c))).length;
  return { caught, missed, falseHits };
}

/** The 600 m test box centred on a point. */
export function boxAround(p: { lat: number; lng: number }): ScanView['bounds'] {
  const dLat = TEST_BOX_M / 2 / 111000, dLng = dLat / Math.cos((p.lat * Math.PI) / 180);
  return [p.lng - dLng, p.lat - dLat, p.lng + dLng, p.lat + dLat];
}

export const testBounds = (s: KnownSite): ScanView['bounds'] => boxAround(s);

export type SiteStatus = 'caught' | 'missed' | 'relief-seen' | 'relief-missed' | 'error';
export interface SiteResult { site: KnownSite; status: SiteStatus; falseHits: number; error?: string }

export type TestScan = (view: ScanView) => Promise<Candidate[]>;

/** Scan a box around each test site in turn and report how the scan did. */
export async function* runTestSet(sites: KnownSite[], scan: TestScan): AsyncGenerator<SiteResult> {
  for (const site of sites.filter((s) => s.is_test)) {
    try {
      const cands = await scan({ bounds: testBounds(site) });
      const zone = utmZone(site.lng);
      const label = toKnownPoints([site], zone);
      const pts = cands.map((c) => { const [x, y] = toUtm(c.lng, c.lat, zone); return { x, y }; });
      const r = evaluate(label, pts);
      const hit = r.caught.length > 0;
      const big = (site.size_m ?? 0) > RELIEF_CHECK_M;
      yield { site, status: big ? (hit ? 'relief-seen' : 'relief-missed') : hit ? 'caught' : 'missed', falseHits: r.falseHits };
    } catch (e) {
      yield { site, status: 'error', falseHits: 0, error: (e as Error).message };
    }
  }
}
