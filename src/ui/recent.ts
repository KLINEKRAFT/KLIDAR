/** Recent search spots, kept on this phone only. */
export interface Recent { label: string; lat: number; lng: number }
export const RECENT_KEY = 'klidar.recent';
const MAX = 8;
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'> & Partial<Pick<globalThis.Storage, 'removeItem'>>;
const local = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

export function loadRecent(s: Storage | null = local()): Recent[] {
  try {
    const v = JSON.parse(s?.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((r) => typeof r?.label === 'string' && Number.isFinite(r?.lat) && Number.isFinite(r?.lng)) : [];
  } catch { return []; }
}

export function addRecent(r: Recent, s: Storage | null = local()): void {
  // About 50 m counts as the same spot.
  const same = (a: Recent) => Math.abs(a.lat - r.lat) < 0.0005 && Math.abs(a.lng - r.lng) < 0.0005;
  const next = [r, ...loadRecent(s).filter((a) => !same(a))].slice(0, MAX);
  try { s?.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* blocked: nothing kept */ }
}

/** Forget every recent search spot; used on sign-out and by Clear cache. */
export function forgetRecent(s: Storage | null = local()): void {
  try { s?.removeItem?.(RECENT_KEY); } catch { /* blocked: nothing was kept */ }
}
