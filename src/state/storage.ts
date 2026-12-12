/** A Storage that keeps its values only in memory, for when the browser refuses the real one. */
function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
}

let fallback: Storage | null = null;

/**
 * localStorage that never throws. Reading `localStorage` itself can throw (storage
 * blocked) and a write can throw (quota); either way callers get a store that works
 * for this visit instead of an exception that stops the app from starting.
 */
export function safeLocal(): Storage {
  let real: Storage | null = null;
  try { real = globalThis.localStorage ?? null; } catch { real = null; }
  if (!real) return (fallback ??= memory());
  const r = real;
  return {
    getItem: (k) => { try { return r.getItem(k); } catch { return null; } },
    setItem: (k, v) => { try { r.setItem(k, v); } catch { /* full or refused: keep going without it */ } },
    removeItem: (k) => { try { r.removeItem(k); } catch { /* nothing to remove */ } },
    clear: () => { try { r.clear(); } catch { /* nothing to clear */ } },
    key: (i) => { try { return r.key(i); } catch { return null; } },
    get length() { try { return r.length; } catch { return 0; } },
  };
}
