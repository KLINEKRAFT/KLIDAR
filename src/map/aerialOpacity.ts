import { loadPrefs, savePrefs } from '../state/prefs';
import type { AppState, Store } from '../state/store';

const MIN_REMEMBERED = 10;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/**
 * The aerial slider. 0 turns the layer off and keeps the remembered value; 1 to 100 sets the
 * opacity, turns the layer on and remembers it for the next visit. Anything that is not a number is ignored.
 */
export function setAerialOpacity(store: Store<AppState>, pct: number, storage?: Storage | null): void {
  if (!Number.isFinite(pct)) return;
  const s = store.get();
  if (pct <= 0) {
    // Dragging down to 0 passes through 3, 2, 1: keep a value the A key can bring back and still be seen.
    const keep = Math.max(MIN_REMEMBERED, s.aerialOpacity);
    store.set({ aerialOpacity: keep, context: { ...s.context, aerial: false } });
    savePrefs({ ...loadPrefs(storage), aerialOpacity: keep }, storage);
    return;
  }
  const v = Math.min(100, Math.max(1, Math.round(pct)));
  store.set({ aerialOpacity: v, context: { ...s.context, aerial: true } });
  savePrefs({ ...loadPrefs(storage), aerialOpacity: v }, storage);
}

/** The A key: aerial off becomes on at the remembered opacity, on becomes off. */
export function toggleAerial(store: Store<AppState>, storage?: Storage | null): void {
  const s = store.get();
  setAerialOpacity(store, s.context.aerial ? 0 : s.aerialOpacity, storage);
}
