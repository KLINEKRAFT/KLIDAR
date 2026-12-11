/** A small Cache Storage stand-in: named caches of url -> Response. */
export function fakeCaches() {
  const store = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name)!;
    return {
      put: async (req: RequestInfo, res: Response) => { m.set(typeof req === 'string' ? req : req.url, res); },
      match: async (req: RequestInfo) => m.get(typeof req === 'string' ? req : req.url),
      keys: async () => [...m.keys()].map((u) => new Request(u)),
      delete: async (req: RequestInfo) => m.delete(typeof req === 'string' ? req : req.url),
    };
  };
  return {
    store,
    api: {
      open,
      keys: async () => [...store.keys()],
      delete: async (n: string) => store.delete(n),
      has: async (n: string) => store.has(n),
      match: async (req: RequestInfo) => {
        const u = typeof req === 'string' ? req : req.url;
        for (const m of store.values()) if (m.has(u)) return m.get(u);
        return undefined;
      },
    } as unknown as CacheStorage,
  };
}

export function memStorage(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } } as Storage;
}
