// Relays one tile of the USGS 2025 lidar project (OK_ArkansasCacheLCimarron_D25) to the signed-in phone.
// USGS sends no CORS headers, so the browser cannot fetch a tile itself. This is not a general proxy: it
// takes a block and tile corner, only for tiles in the committed coverage table, from the one USGS path
// shape, with no redirects followed. The caller must hold a valid Supabase sign-in (the production address
// is open, and a 24 MB relay should not be free to everyone). Nothing is cached, logged or kept except
// the fact that a token was valid a few minutes ago.
import { hasTile, tileUrl, type D25Tile } from '../src/pointcloud/d25Index.js';

// Long enough for a 24 MB tile on a slow phone connection; kept at or above the phone's own wait (D25_TIMEOUT_MS).
export const config = { maxDuration: 300 };

const VERIFIED_FOR_MS = 5 * 60_000;
const MAX_REMEMBERED = 200;

const reply = (body: string, status: number) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain', 'cache-control': 'private, no-store' } });

/** The tile named in the query, or null unless block, x and y are each given once as plain digits and the tile is published. */
function parseTile(params: URLSearchParams): D25Tile | null {
  const one = (k: string) => {
    const all = params.getAll(k);
    return all.length === 1 && /^\d{1,9}$/.test(all[0]) ? Number(all[0]) : null;
  };
  const block = one('block'), x = one('x'), y = one('y');
  if (block === null || x === null || y === null) return null;
  const t = { block, x, y };
  return hasTile(t) ? t : null;
}

/** Whether Supabase accepts this access token. A good answer is remembered for five minutes. */
export function makeVerify(env: { url?: string; key?: string }, fetcher: typeof fetch = fetch, now: () => number = Date.now) {
  const good = new Map<string, number>();
  return async (token: string): Promise<boolean> => {
    if (!env.url || !env.key) return false;
    const until = good.get(token);
    if (until !== undefined && until > now()) return true;
    try {
      const res = await fetcher(`${env.url}/auth/v1/user`, { headers: { apikey: env.key, authorization: `Bearer ${token}` } });
      if (!res.ok) return false;
    } catch {
      return false;
    }
    if (good.size >= MAX_REMEMBERED) good.clear();
    good.set(token, now() + VERIFIED_FOR_MS);
    return true;
  };
}

export function makeHandler(deps: { fetcher?: typeof fetch; verify?: (token: string) => Promise<boolean> } = {}) {
  const fetcher = deps.fetcher ?? fetch;
  const verify = deps.verify ?? makeVerify({ url: process.env.VITE_SUPABASE_URL, key: process.env.VITE_SUPABASE_ANON_KEY });
  return async (req: Request): Promise<Response> => {
    const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
    if (!token || !(await verify(token))) return reply('sign in', 401);
    const tile = parseTile(new URL(req.url).searchParams);
    if (!tile) return reply('bad tile', 400);
    let upstream: Response;
    try {
      upstream = await fetcher(tileUrl(tile), { redirect: 'error' });
    } catch {
      return reply('unavailable', 502);
    }
    if (upstream.status === 404) return reply('no tile', 404);
    if (!upstream.ok || !upstream.body) return reply('unavailable', 502);
    const headers: Record<string, string> = { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store' };
    // A compressed upstream body is decoded here, so its length would be wrong for what is sent on.
    const length = upstream.headers.get('content-length');
    if (length && !upstream.headers.get('content-encoding')) headers['content-length'] = length;
    return new Response(upstream.body, { status: 200, headers });
  };
}

const handle = makeHandler();
// Vercel calls a default export that is a function as an old-style Node handler. The web form,
// which gets a real Request for every method, is a default export with a fetch method.
export default { fetch: (req: Request): Promise<Response> => handle(req) };
