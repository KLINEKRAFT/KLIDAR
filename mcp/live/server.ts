// The live survey page's server: this Mac only. It listens on 127.0.0.1, answers only requests
// that carry the token and name 127.0.0.1:<port> as their Host, and takes POSTs only from its own page.
// Nothing it sends holds latitude or longitude; the hub and snapshot have already projected them.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { JobManager } from '../jobs.js';
import type { SurveyManager } from '../surveys.js';
import type { LiveEvent, LiveHub } from './hub.js';
import { resolveTarget, type LiveTarget } from './snapshot.js';
import { tilePng } from './tileImage.js';

export interface LiveServer {
  port: number;
  token: string;
  /** The address the server is bound to: always 127.0.0.1. */
  address: string;
  url(t: LiveTarget): string;
  /** The served report page for a scan. */
  reportUrl(id: string): string;
  close(): Promise<void>;
}

/** What a page route is handed: the request after the Host and token checks have passed. */
export interface RouteCtx {
  path: string;
  method: string;
  params: URLSearchParams;
  req: IncomingMessage;
  res: ServerResponse;
  token: string;
  /** The request names this server as its Origin (what a POST from its own page carries). */
  sameOrigin: boolean;
  send: typeof send;
  json: typeof json;
}

/** Answers a request and returns true, or returns false to leave it to the next route. */
export type PageRoute = (c: RouteCtx) => boolean | Promise<boolean>;

export interface LiveServerDeps {
  jobs: JobManager;
  surveys: SurveyManager;
  hub: LiveHub;
  page: (o: { id: string; token: string; name: string }) => string;
  token?: string;
  /** The port to try first (the one the page last used). If it cannot be had, any free port and a fresh token. */
  port?: number;
  /** Extra routes, tried in order after the Host and token checks and before the live view's own. */
  routes?: PageRoute[];
}

const HOST = '127.0.0.1';
const PING_MS = 15_000;
export const CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'";
/** Ids are made of a time stamp and a slug: lower-case letters, digits and hyphens. Anything else is not an id. */
const ROUTE = /^\/live\/([a-z0-9][a-z0-9-]{0,119})(?:\/(events|pause|resume|tile\/(\d{1,4})\/(\d{1,6})\.png))?$/;

const BASE_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };

export function send(res: ServerResponse, status: number, body: string | Uint8Array, headers: Record<string, string> = {}): void {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...BASE_HEADERS, ...headers });
  res.end(body);
}

export const json = (res: ServerResponse, status: number, body: unknown) => send(res, status, JSON.stringify(body), { 'content-type': 'application/json; charset=utf-8' });

/** Same length first, since timingSafeEqual needs equal buffers; the length of the token is not secret. */
function tokenMatches(given: string | null, token: Buffer): boolean {
  if (given === null) return false;
  const g = Buffer.from(given, 'utf8');
  return g.length === token.length && timingSafeEqual(g, token);
}

export async function startLiveServer(deps: LiveServerDeps): Promise<LiveServer> {
  const { jobs, surveys, hub, page } = deps;
  const routes = deps.routes ?? [];
  // Replaced below if the port asked for cannot be had; nothing is served until listen() succeeds.
  let token = deps.token ?? randomBytes(32).toString('hex');
  let tokenBuf = Buffer.from(token, 'utf8');
  let port = 0;
  /** Open event streams, so close() can end them. */
  const streams = new Set<() => void>();

  const jobOf = (t: LiveTarget, area: number): string | undefined => {
    if (t.kind === 'job') return area === 0 ? t.id : undefined;
    return surveys.get(t.id)?.areas[area]?.jobId;
  };

  const nameOf = (t: LiveTarget): string => (t.kind === 'job' ? jobs.get(t.id)?.name : surveys.get(t.id)?.name) ?? '';

  const events = (res: ServerResponse, t: LiveTarget) => {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', ...BASE_HEADERS });
    res.flushHeaders();
    const write = (chunk: string) => { if (!res.destroyed && !res.writableEnded) res.write(chunk); };
    let unsubscribe = () => {};
    const ping = setInterval(() => write(': ping\n\n'), PING_MS);
    ping.unref();
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      clearInterval(ping);
      unsubscribe();
      streams.delete(end);
      if (!res.writableEnded) res.end();
    };
    streams.add(end);
    // The response closes when the tab goes away or the connection drops.
    res.on('close', end);
    unsubscribe = hub.subscribe(t, (e: LiveEvent) => write(`event: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`));
    if (ended) unsubscribe();
  };

  const control = (res: ServerResponse, t: LiveTarget, what: 'pause' | 'resume') => {
    let error: string | null = null;
    if (t.kind === 'survey') {
      const ok = what === 'pause' ? surveys.cancel(t.id) : surveys.resume(t.id);
      if (!ok) error = what === 'pause' ? 'That survey could not be paused.' : 'That survey could not be resumed.';
    } else {
      const r = what === 'pause' ? jobs.cancel(t.id) : jobs.resume(t.id);
      if ('error' in r) error = r.error;
    }
    if (error) json(res, 409, { error });
    else json(res, 200, { ok: true });
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // Host first: a page on another name that resolves here (DNS rebinding) learns nothing.
    if (req.headers.host !== `${HOST}:${port}`) return send(res, 403, 'Forbidden');
    const raw = req.url ?? '';
    const q = raw.indexOf('?');
    const path = q < 0 ? raw : raw.slice(0, q);
    const params = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1));
    if (!tokenMatches(params.get('t'), tokenBuf)) return send(res, 403, 'Forbidden');

    if (routes.length) {
      const method = req.method ?? 'GET';
      const ctx: RouteCtx = { path, method, params, req, res, token, sameOrigin: req.headers.origin === `http://${HOST}:${port}`, send, json };
      for (const r of routes) if (await r(ctx)) return;
    }

    const m = ROUTE.exec(path);
    if (!m) return send(res, 404, 'Not found');
    const [, id, sub, areaText, idxText] = m;
    const isPost = sub === 'pause' || sub === 'resume';
    if (req.method !== (isPost ? 'POST' : 'GET')) return send(res, 405, 'Method not allowed', { allow: isPost ? 'POST' : 'GET' });
    if (isPost) {
      if (req.headers.origin !== `http://${HOST}:${port}`) return send(res, 403, 'Forbidden');
      req.resume();
    }

    const t = resolveTarget(id, jobs, surveys);
    if (!t) return send(res, 404, 'Not found');

    if (!sub) {
      return send(res, 200, page({ id: t.id, token, name: nameOf(t) }), { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
    }
    if (sub === 'events') return events(res, t);
    if (isPost) return control(res, t, sub);

    const jobId = jobOf(t, Number(areaText));
    const idx = Number(idxText);
    if (!jobId || !jobs.hasOverview(jobId, idx)) return send(res, 404, 'Not found');
    const png = tilePng(jobs, jobId, idx);
    if (!png) return send(res, 404, 'Not found');
    send(res, 200, png, { 'content-type': 'image/png', 'cache-control': 'private, max-age=86400' });
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      // The message only; the URL holds the token and is never logged.
      console.error('live page request failed:', err instanceof Error ? err.message : 'unknown error');
      if (!res.headersSent) send(res, 500, 'Error');
      else res.end();
    });
  });
  server.on('clientError', (_err, socket) => { socket.destroy(); });

  const listen = (p: number) => new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(p, HOST, () => { server.off('error', reject); resolve(); });
  });
  const wanted = deps.port;
  if (wanted !== undefined && Number.isInteger(wanted) && wanted >= 1024 && wanted <= 65535) {
    try { await listen(wanted); }
    catch {
      // Whatever went wrong, a free port will do. Something else may hold that port now and may have seen
      // the token in an open page's retries, and the page cannot follow to a new port anyway: a new token too.
      token = randomBytes(32).toString('hex');
      tokenBuf = Buffer.from(token, 'utf8');
      await listen(0);
    }
  } else {
    await listen(0);
  }
  const addr = server.address() as AddressInfo;
  port = addr.port;
  server.on('error', (err) => console.error('live page server error:', err.message));

  return {
    port,
    token,
    address: addr.address,
    url: (t) => `http://${HOST}:${port}/live/${t.id}?t=${token}`,
    reportUrl: (id) => `http://${HOST}:${port}/report/${id}?t=${token}`,
    close: () => new Promise<void>((resolve) => {
      for (const end of [...streams]) end();
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}
