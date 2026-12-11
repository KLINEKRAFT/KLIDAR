import type { AppState, Candidate, Store } from '../state/store';
import { ENGINE_VERSION } from '../scan/pipeline';
import type { FindsService } from './service';
import { matchScan } from './match';
import { findNumber } from './types';

export async function refreshFinds(store: Store<AppState>, svc: FindsService): Promise<void> {
  if (!store.get().account) { store.set({ finds: [] }); return; }
  const r = await svc.list();
  if ('data' in r) store.set({ finds: r.data });
}

/**
 * After a scan: tag candidates that are saved finds, record a sighting for each,
 * and flag saved finds in the scanned window that the scan did not find again.
 */
export async function afterScan(store: Store<AppState>, svc: FindsService, cands: Candidate[], window: [number, number, number, number]): Promise<Candidate[]> {
  const s = store.get();
  if (!s.account || !s.finds.length) return cands;
  const { matches, seen, missing } = matchScan(cands, s.finds, window);
  const tagged = cands.map((c) => {
    const f = matches.get(c.id);
    return f ? { ...c, findId: f.id, findNumber: findNumber(f) } : c;
  });
  try {
    await svc.addSightings(tagged.filter((c) => c.findId).map((c) => ({ find_id: c.findId!, score: c.score, height_m: c.riseM, diameter_m: c.diameterM, engine_version: ENGINE_VERSION })));
    const now = new Date().toISOString();
    await Promise.all(seen.map((f) => svc.update(f.id, { last_seen: now })));
    await svc.markMissing(missing.map((f) => f.id), true);
    await svc.markMissing(seen.map((f) => f.id), false);
    await refreshFinds(store, svc);
  } catch {
    // Recording sightings is best effort; the scan result still shows.
  }
  return tagged;
}
