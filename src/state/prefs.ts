/** Settings that live on this phone only. */
export type CoordFormat = 'dec' | 'dms' | 'utm';
export type Sensitivity = 'low' | 'normal' | 'high';
export interface Prefs { coordFormat: CoordFormat; sensitivity: Sensitivity; ack: boolean; aerialOpacity: number }

export const PREFS_KEY = 'klidar.prefs';
/** Scan sensitivity as the lowest score kept: fewer, normal or more candidates. */
export const SENSITIVITY: Record<Sensitivity, number> = { low: 45, normal: 30, high: 20 };

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const local = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const DEFAULTS: Prefs = { coordFormat: 'dec', sensitivity: 'normal', ack: false, aerialOpacity: 85 };

export function loadPrefs(s: Storage | null = local()): Prefs {
  try {
    const v = JSON.parse(s?.getItem(PREFS_KEY) ?? '{}') ?? {};
    return {
      coordFormat: ['dec', 'dms', 'utm'].includes(v.coordFormat) ? v.coordFormat : DEFAULTS.coordFormat,
      sensitivity: ['low', 'normal', 'high'].includes(v.sensitivity) ? v.sensitivity : DEFAULTS.sensitivity,
      ack: v.ack === true,
      aerialOpacity: Number.isInteger(v.aerialOpacity) && v.aerialOpacity >= 1 && v.aerialOpacity <= 100 ? v.aerialOpacity : DEFAULTS.aerialOpacity,
    };
  } catch { return { ...DEFAULTS }; }
}

export function savePrefs(p: Prefs, s: Storage | null = local()): void {
  try { s?.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* blocked or full: applies for this visit only */ }
}
