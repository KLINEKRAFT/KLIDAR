// Hunt worker: claims queued hunt tiles, runs the shared scan on each and submits the results.
// Called two ways, both with a bearer token:
//  - by the signed-in phone (its Supabase access token): only that user's tiles, under their own RLS;
//  - by the daily Vercel Cron (CRON_SECRET): any queued tile, through the claim/submit functions,
//    which check HUNT_WORKER_SECRET. No Supabase secret or service-role key is used here.
// Nothing is cached and no location is logged.
import { createClient } from '@supabase/supabase-js';
import { scanTile, type TileResult } from '../src/hunt/scanTile.js';
import type { HuntTile } from '../src/hunt/tiles.js';
import { ENGINE_VERSION } from '../src/scan/pipeline.js';

export const config = { maxDuration: 300 };

export type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

export interface Env { url?: string; key?: string; cronSecret?: string; workerSecret?: string }
export interface Deps {
  /** An RPC caller acting as the given user token, or as the anon role without one. */
  client(token?: string): Rpc;
  scan(tile: Pick<HuntTile, 'bbox' | 'core'>, minScore: number): Promise<TileResult>;
  /** Tiles scanned side by side. */
  lanes?: number;
  now?: () => number;
}

interface Claimed { id: string; hunt_id: string; bbox: HuntTile['bbox']; core: HuntTile['core']; min_score: number }

/** No new tile starts after this long: the phone waits on the answer, the cron has up to 300 s. */
export const USER_BUDGET_MS = 25000;
export const CRON_BUDGET_MS = 200000;

const reply = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'cache-control': 'private, no-store', 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json' },
  });

const authFailed = (e: { message: string; code?: string }) => /^PGRST30/.test(e.code ?? '') || /jwt/i.test(e.message);

class RpcError extends Error { constructor(public status: number) { super('rpc'); } }

/** Compare two secrets without stopping at the first different character. */
function sameSecret(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return diff === 0;
}

export function makeHandler(env: Env, deps: Deps) {
  return async (req: Request): Promise<Response> => {
    const m = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '');
    if (!m) return reply(401, 'sign in');
    if (!env.url || !env.key) return reply(503, 'not configured');
    const cron = !!env.cronSecret && sameSecret(m[1], env.cronSecret);
    if (cron && !env.workerSecret) return reply(503, 'no worker secret');
    const rpc = deps.client(cron ? undefined : m[1]);
    const secret = cron ? { p_worker_secret: env.workerSecret } : {};
    const now = deps.now ?? Date.now;
    const start = now();
    const budget = cron ? CRON_BUDGET_MS : USER_BUDGET_MS;
    let scanned = 0, idle = false;

    const call = async (name: string, args: Record<string, unknown>, goneIsFine = false) => {
      const r = await rpc(name, { ...args, ...secret });
      // P0002: the tile no longer exists, because its hunt was deleted while it was being scanned.
      if (r.error && goneIsFine && r.error.code === 'P0002') return 'gone' as const;
      if (r.error) throw new RpcError(authFailed(r.error) ? 401 : 502);
      return r.data;
    };
    const lane = async () => {
      while (!idle && !stopped && now() - start < budget) {
        const got = (await call('hunt_claim', { p_limit: 1 })) as Claimed[] | null;
        const t = got?.[0];
        if (!t) { idle = true; return; }
        const out = await deps.scan({ bbox: t.bbox, core: t.core }, t.min_score);
        const sent = await call('hunt_submit', 'error' in out
          ? { p_tile: t.id, p_candidates: [], p_error: out.error, p_engine: ENGINE_VERSION }
          : { p_tile: t.id, p_candidates: out.candidates, p_error: null, p_engine: ENGINE_VERSION }, true);
        if (sent !== 'gone') scanned++;
      }
    };
    // Every lane runs to its end: a lane that fails stops new tiles, and a tile already
    // being scanned in another lane is still submitted before the answer goes out.
    let stopped = false;
    const ran = await Promise.allSettled(Array.from({ length: deps.lanes ?? 2 }, () => lane().catch((e: unknown) => { stopped = true; throw e; })));
    const failed = ran.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) {
      const e: unknown = failed.reason;
      if (e instanceof RpcError) return reply(e.status, e.status === 401 ? 'sign in' : 'database unavailable');
      return reply(500, 'worker failed');
    }
    return reply(200, { scanned, idle });
  };
}

const env: Env = {
  url: process.env.VITE_SUPABASE_URL,
  key: process.env.VITE_SUPABASE_ANON_KEY,
  cronSecret: process.env.CRON_SECRET,
  workerSecret: process.env.HUNT_WORKER_SECRET,
};

const handle = makeHandler(env, {
  client: (token) => {
    const sb = createClient(env.url!, env.key!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
    });
    return async (name, args) => {
      const r = await sb.rpc(name, args);
      return { data: r.data, error: r.error ? { message: r.error.message, code: r.error.code } : null };
    };
  },
  scan: (tile, minScore) => scanTile(tile, minScore),
});

// Vercel calls a default export that is a function as an old-style Node handler. The web form,
// which gets a real Request for every method, is a default export with a fetch method.
export default { fetch: (req: Request): Promise<Response> => handle(req) };
