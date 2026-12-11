import type { Candidate } from '../state/store';

export const DISMISSED_KEY = 'klidar.dismissed';
const MAX = 500;

export interface Dismissed { lat: number; lng: number; r: number }
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const local = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** Positions Colin dismissed; stays on this phone only. */
export function loadDismissed(s: Storage | null = local()): Dismissed[] {
  try {
    const v = JSON.parse(s?.getItem(DISMISSED_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((d) => typeof d?.lat === 'number' && typeof d?.lng === 'number' && typeof d?.r === 'number') : [];
  } catch { return []; }
}

export function dismiss(c: Pick<Candidate, 'lat' | 'lng' | 'diameterM'>, s: Storage | null = local()): void {
  const next = [...loadDismissed(s), { lat: c.lat, lng: c.lng, r: Math.max(10, Math.round(c.diameterM / 2)) }].slice(-MAX);
  try { s?.setItem(DISMISSED_KEY, JSON.stringify(next)); } catch { /* storage full or blocked: hide for this session only */ }
}

const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const k = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  return Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * k);
};

/** Drop candidates that sit on a dismissed position. */
export function filterDismissed(cands: Candidate[], list: Dismissed[] = loadDismissed()): Candidate[] {
  if (!list.length) return cands;
  return cands.filter((c) => !list.some((d) => metres(c, d) <= Math.max(d.r, 10)));
}
