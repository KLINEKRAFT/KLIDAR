/** A small stand-in for the Supabase client: records calls, returns canned data. */
export function fakeClient(opts: { signedIn?: boolean; rows?: Record<string, unknown[]>; seq?: number; failInsert?: string; files?: string[]; failRemove?: boolean } = {}) {
  const calls: { op: string; table?: string; args?: unknown }[] = [];
  const rows = opts.rows ?? {};
  const q = (table: string) => {
    let op = 'select', payload: unknown;
    const filters: unknown[] = [];
    const api: Record<string, unknown> = {
      select: () => { if (op === 'select') op = 'select'; return api; },
      insert: (p: unknown) => { op = 'insert'; payload = p; return api; },
      update: (p: unknown) => { op = 'update'; payload = p; return api; },
      delete: () => { op = 'delete'; return api; },
      eq: (k: string, v: unknown) => { filters.push([k, v]); return api; },
      in: (k: string, v: unknown) => { filters.push([k, v]); return api; },
      order: () => api,
      single: () => api,
      then: (res: (v: unknown) => unknown) => {
        calls.push({ op, table, args: { payload, filters } });
        const data = op === 'insert' ? (Array.isArray(payload) ? payload : [payload]).map((p, i) => ({ id: `${table}-${i + 1}`, ...(p as object) }))
          : op === 'select' ? rows[table] ?? [] : null;
        if (op === 'insert' && table === opts.failInsert) return Promise.resolve({ data: null, error: { message: 'insert failed' } }).then(res);
        return Promise.resolve({ data: op === 'insert' && !Array.isArray(payload) ? (data as unknown[])[0] : data, error: null }).then(res);
      },
    };
    return api;
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: opts.signedIn === false ? null : { user: { id: 'uid-1' } } } }) },
    from: (t: string) => q(t),
    rpc: async (name: string) => { calls.push({ op: 'rpc', args: name }); return { data: opts.seq ?? 1, error: null }; },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: unknown, o: unknown) => { calls.push({ op: 'upload', table: bucket, args: { path, o } }); return { data: { path }, error: null }; },
        list: async (folder: string) => { calls.push({ op: 'list', table: bucket, args: folder }); return { data: (opts.files ?? []).map((name) => ({ name })), error: null }; },
        remove: async (paths: string[]) => { calls.push({ op: 'remove', table: bucket, args: paths }); return opts.failRemove ? { data: null, error: { message: 'remove failed' } } : { data: [], error: null }; },
        createSignedUrls: async (paths: string[], ttl: number) => { calls.push({ op: 'sign', table: bucket, args: { paths, ttl } }); return { data: paths.map((p) => ({ path: p, signedUrl: `https://signed/${p}` })), error: null }; },
      }),
    },
  };
  return { client: client as never, calls };
}
