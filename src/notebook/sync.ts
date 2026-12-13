import type { AppState, Candidate, Store } from '../state/store';
import { ENGINE_VERSION } from '../scan/pipeline';
import type { FindsService } from './service';
import { matchScan } from './match';
import { findNumber, type Find } from './types';
import type { UtmWindow } from '../elevation/window';

/** The last notebook seen, kept on this phone (never sent anywhere) so finds show without signal. */
export const FINDS_COPY_KEY = 'klidar.findsCopy';

const readCopy = (): Find[] => {
  try { const v = JSON.parse(localStorage.getItem(FINDS_COPY_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};

export async function refreshFinds(store: Store<AppState>, svc: FindsService): Promise<void> {
  if (!store.get().account) {
    try { localStorage.removeItem(FINDS_COPY_KEY); } catch { /* storage blocked */ }
    store.set({ finds: [] });
    return;
  }
  const r = await svc.list();
  if ('data' in r) {
    store.set({ finds: r.data });
    try { localStorage.setItem(FINDS_COPY_KEY, JSON.stringify(r.data)); } catch { /* full or blocked: the copy is a convenience */ }
  } else if (!store.get().finds.length) {
    const copy = readCopy();
    if (copy.length) store.set({ finds: copy });
  }
}

/**
 * After a scan: tag candidates that are saved finds, record a sighting for each,
 * and flag saved finds in the scanned window that the scan did not find again.
 * `show` picks the candidates to display (it drops dismissed ones); matching uses
 * the full list, so a dismissed candidate on a saved find still counts as seen.
 */
export async function afterScan(store: Store<AppState>, svc: FindsService, cands: Candidate[], window: UtmWindow, show: (c: Candidate[]) => Candidate[] = (c) => c): Promise<Candidate[]> {
  const s = store.get();
  if (!s.account || !s.finds.length) return show(cands);
  const { matches, seen, missing } = matchScan(cands, s.finds, window);
  const tagged = cands.map((c) => {
    const f = matches.get(c.id);
    return f ? { ...c, findId: f.id, findNumber: findNumber(f) } : c;
  });
  // Writes run in the background so a slow or unreachable server never holds
  // back the scan results; the first failure stops the rest.
  void (async () => {
    const ok = (r: { error: string } | { data: unknown }) => 'data' in r;
    if (!ok(await svc.addSightings(tagged.filter((c) => c.findId).map((c) => ({ find_id: c.findId!, score: c.score, height_m: c.riseM, diameter_m: c.diameterM, engine_version: ENGINE_VERSION }))))) return;
    const now = new Date().toISOString();
    if (!(await Promise.all(seen.map((f) => svc.update(f.id, { last_seen: now })))).every(ok)) return;
    if (!ok(await svc.markMissing(missing.map((f) => f.id), true))) return;
    if (!ok(await svc.markMissing(seen.map((f) => f.id), false))) return;
    await refreshFinds(store, svc);
  })().catch(() => {});
  return show(tagged);
}
