// The report's routes on the page server: the page in served mode, its data, each pick's detail and
// pictures on demand, and the POSTs that save a decision and build the showcase. Everything a pick needs
// from the lidar is read once and kept in the scan's folder under cache/<pick>/, and requests for the same
// pick at the same time share one read. Nothing here sends latitude or longitude except the coords route,
// which the page asks for only when Show coordinates is pressed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { readTileOverview, type Job, type JobCandidate, type JobManager } from '../jobs.js';
import { encodePng } from '../png.js';
import { composeOverview } from '../overview.js';
import { aerialUrlForArea, readCachedAerial } from '../aerial.js';
import type { DecisionStore } from '../decisions.js';
import type { PointPatch } from '../lidarPoints.js';
import { pickId } from '../pickId.js';
import { CSP, type PageRoute, type RouteCtx } from '../live/server.js';
import { POINTS_BUDGET_MS, SHEET_TIMEOUT_MS, orNull } from '../tools.js';
import { factsFor, summarise, REJECT_REASONS, type DecisionKind, type ReliefPatch, type ReportData } from './data.js';
import { reportPage } from './page.js';
import { aerialOf, panelPngs, pickAerialUrl, pickDetail, readPickLidar, PANEL_KEYS, type PanelKey } from './pick.js';
import { AERIAL_BUDGET_MS, SHOWCASE_EMPTY, writeShowcase, type ReportDeps } from './tools.js';

const ID = /^[a-z0-9][a-z0-9-]{0,119}$/;
const PICK = /^[0-9a-f]{12}$/;
const PANEL_FILE: Record<string, PanelKey> = { 'hillshade.png': 'hillshade', 'open.png': 'open', 'contours.png': 'contours' };

/** The most a decide request's body may hold. */
export const MAX_BODY = 4096;

const KINDS: readonly (DecisionKind | null)[] = ['keep', 'unsure', 'reject', null];

/**
 * A request's body, up to MAX_BODY bytes. 'too-large' as soon as more has arrived: the rest is not kept, and the
 * connection is closed once the answer is out. A length given up front that is already too large is refused unread.
 */
function readBody(req: IncomingMessage): Promise<string | 'too-large' | 'failed'> {
  return new Promise((resolve) => {
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) { resolve('too-large'); return; }
    const parts: Buffer[] = [];
    let size = 0, done = false;
    const finish = (v: string | 'too-large' | 'failed') => {
      if (done) return;
      done = true;
      req.off('data', data);
      req.off('end', end);
      resolve(v);
    };
    const data = (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) { req.pause(); finish('too-large'); return; }
      parts.push(chunk);
    };
    const end = () => finish(Buffer.concat(parts).toString('utf8'));
    req.on('data', data);
    req.on('end', end);
    req.once('error', () => finish('failed'));
  });
}

const PNG = { 'content-type': 'image/png' };
const JPEG = { 'content-type': 'image/jpeg' };
const HTML = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP };

/** What the cache keeps for a pick's lidar once it has been read. */
interface Meta { ringFrac: number }
interface Lidar { meta: Meta; relief?: ReliefPatch; pngs?: Record<PanelKey, Uint8Array> }

const readJson = <T>(file: string): T | null => {
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as T : null; } catch { return null; }
};
const readBytes = (file: string): Uint8Array | null => {
  try { return existsSync(file) ? new Uint8Array(readFileSync(file)) : null; } catch { return null; }
};
/** Best effort: what cannot be kept is still served this time. */
const keep = (dir: string, name: string, body: string | Uint8Array) => {
  try { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), body); } catch { /* served without keeping */ }
};

/** Width and height from a PNG's header. */
const pngSize = (png: Uint8Array): { w: number; h: number } => {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { w: v.getUint32(16), h: v.getUint32(20) };
};

/** How long a points or aerial request that came to nothing is remembered before it is tried again. */
export const RETRY_AFTER_MS = 5 * 60_000;

export function reportRoutes(d: { jobs: JobManager; decisions: DecisionStore; deps: ReportDeps; retryMs?: number; now?: () => number }): PageRoute {
  const { jobs, decisions, deps } = d;
  const retryMs = d.retryMs ?? RETRY_AFTER_MS;
  const now = d.now ?? Date.now;
  const lidarLimit = deps.sheetTimeoutMs ?? SHEET_TIMEOUT_MS;
  const aerial = aerialOf(deps);

  // Work in flight, by what it reads, so requests at the same time share it.
  const flying = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const had = flying.get(key);
    if (had) return had as Promise<T>;
    const p = work().finally(() => flying.delete(key));
    flying.set(key, p);
    return p;
  };

  const cacheDir = (job: Job, p: string) => join(jobs.folder(job.id), 'cache', p);

  /** The pick's panels and relief, from the cache or read once and kept; null when the lidar cannot be read. */
  const lidar = (job: Job, x: JobCandidate, p: string): Promise<Lidar | null> => {
    const dir = cacheDir(job, p);
    const meta = readJson<Meta>(join(dir, 'meta.json'));
    if (meta) {
      const relief = readJson<ReliefPatch>(join(dir, 'relief.json'));
      return Promise.resolve(relief ? { meta, relief } : { meta });
    }
    return once(`${job.id}/${p}/lidar`, async () => {
      const read = await readPickLidar(x, deps, lidarLimit);
      if (!read) return null;
      const pngs = panelPngs(read.panels.panels);
      for (const k of PANEL_KEYS) keep(dir, `${k}.png`, pngs[k]);
      if (read.relief) keep(dir, 'relief.json', JSON.stringify(read.relief));
      const m: Meta = { ringFrac: read.panels.win.ringFrac };
      // Last, so a half-written cache is never taken for a whole one.
      keep(dir, 'meta.json', JSON.stringify(m));
      return { meta: m, pngs, ...(read.relief ? { relief: read.relief } : {}) };
    });
  };

  // Points and aerial photos come from slower services. A request that came to nothing is remembered for a
  // while, so selecting the pick again does not wait again; the cache on disk holds what did arrive.
  const failedAt = new Map<string, number>();
  const failedRecently = (key: string) => {
    const t = failedAt.get(key);
    if (t === undefined) return false;
    if (now() - t < retryMs) return true;
    failedAt.delete(key);
    return false;
  };
  const slow = <T>(key: string, cached: () => T | null, work: () => Promise<T | null>): Promise<T | null> => {
    const kept = cached();
    if (kept) return Promise.resolve(kept);
    if (failedRecently(key)) return Promise.resolve(null);
    return once(key, async () => {
      const got = await work().catch(() => null);
      if (got) failedAt.delete(key);
      else failedAt.set(key, now());
      return got;
    });
  };
  /** What is there now without waiting: the value, 'pending' while it is being asked for, or null. */
  const peek = <T>(key: string, cached: () => T | null): { value: T } | 'pending' | null => {
    const kept = cached();
    if (kept) return { value: kept };
    return flying.has(key) ? 'pending' : null;
  };

  const pointsKey = (job: Job, p: string) => `${job.id}/${p}/points`;
  const keptPoints = (job: Job, p: string) => () => readJson<PointPatch>(join(cacheDir(job, p), 'points.json'));
  const points = (job: Job, x: JobCandidate, p: string): Promise<PointPatch | null> => {
    if (!deps.points) return Promise.resolve(null);
    return slow(pointsKey(job, p), keptPoints(job, p), async () => {
      const got = await orNull(deps.points!(x), deps.pointsBudgetMs ?? POINTS_BUDGET_MS);
      if (got) keep(cacheDir(job, p), 'points.json', JSON.stringify(got));
      return got;
    });
  };

  const photoKey = (job: Job, name: string) => `${job.id}/aerial/${name}`;
  const keptPhoto = (job: Job, name: string) => () => readCachedAerial(jobs.folder(job.id), name);
  /** An aerial photo kept as aerial/<name>.jpg, asked for once when it is not there yet. */
  const photo = (job: Job, name: string, url: string): Promise<Uint8Array | null> => {
    const folder = jobs.folder(job.id);
    return slow(photoKey(job, name), keptPhoto(job, name), async () => {
      let work: Promise<Uint8Array | null>;
      try { work = aerial(folder, name, url); } catch { return null; }
      const got = await orNull(work, deps.aerialBudgetMs ?? AERIAL_BUDGET_MS);
      if (got && !readCachedAerial(folder, name)) keep(join(folder, 'aerial'), `${name}.jpg`, got);
      return got;
    });
  };

  /** The clean overview (no rings or numbers), kept as cache/overview.png until the scan reads more tiles. */
  const overview = (job: Job, cands: JobCandidate[]): Uint8Array => {
    const folder = jobs.folder(job.id), dir = join(folder, 'cache');
    const stamp = `${job.state}|${job.done.length}|${job.failed.length}|${job.finished ?? ''}`;
    if (job.state !== 'running') {
      const key = readBytes(join(dir, 'overview.key'));
      const png = key && Buffer.from(key).toString('utf8') === stamp ? readBytes(join(dir, 'overview.png')) : null;
      if (png) return png;
    }
    const png = encodePng(composeOverview(job, cands, (i) => readTileOverview(folder, i), 30, false));
    if (job.state !== 'running') {
      keep(dir, 'overview.png', png);
      keep(dir, 'overview.key', stamp);
    }
    return png;
  };

  const handle = async (c: RouteCtx, job: Job, sub: string | undefined, p: string | undefined, file: string | undefined): Promise<void> => {
    const { res, send, json, token } = c;
    const q = `?t=${token}`;
    const at = (tail: string) => `/report/${job.id}${tail}${q}`;
    const notFound = () => send(res, 404, 'Not found');
    const cands = jobs.candidates(job.id);

    if (sub === undefined) return send(res, 200, reportPage({ mode: 'served', id: job.id, token, name: job.name }), HTML);

    if (sub === 'data') {
      const { w, h } = pngSize(overview(job, cands));
      const picks = summarise(job, cands, decisions.all(job.id));
      const data: ReportData = {
        kind: 'scan', id: job.id, facts: factsFor(job, cands), overview: at('/overview.png'), overviewAerial: at('/aerial.jpg'), aspect: h / w,
        picks, details: {}, reasons: REJECT_REASONS, coordinates: false, written: new Date().toISOString(),
        counts: decisions.counts(job.id, picks.map((x) => x.id)),
      };
      return json(res, 200, data);
    }
    if (sub === 'overview.png') return send(res, 200, overview(job, cands), PNG);
    if (sub === 'aerial.jpg') {
      const { w, h } = pngSize(overview(job, cands));
      const jpg = await photo(job, 'overview', aerialUrlForArea(job.area, w, h));
      return jpg ? send(res, 200, jpg, JPEG) : notFound();
    }
    if (sub === 'coords') {
      const all: Record<string, [number, number]> = {};
      for (const x of cands) all[pickId(job.id, x)] = [x.lat, x.lng];
      return json(res, 200, all);
    }

    // A pick.
    const x = cands.find((k) => pickId(job.id, k) === p);
    if (!x || !p) return notFound();
    if (file === undefined) {
      // Points and the photo are asked for alongside the lidar, but the answer waits only for the lidar:
      // whatever of them is in by then goes in, the rest is marked pending and keeps loading into the cache.
      void points(job, x, p);
      void photo(job, p, pickAerialUrl(x));
      const l = await lidar(job, x, p);
      const pts = deps.points ? peek(pointsKey(job, p), keptPoints(job, p)) : null;
      const jpg = l ? peek(photoKey(job, p), keptPhoto(job, p)) : null;
      const pending: ('points' | 'aerial')[] = [];
      if (pts === 'pending') pending.push('points');
      if (jpg === 'pending') pending.push('aerial');
      const base = `/pick/${p}/`;
      const note = decisions.all(job.id)[p]?.note;
      const detail = pickDetail(p, x, {
        ...(l ? { ringFrac: l.meta.ringFrac, panels: { hillshade: at(base + 'hillshade.png'), open: at(base + 'open.png'), contours: at(base + 'contours.png') } } : {}),
        ...(l?.relief ? { relief: l.relief } : {}),
        ...(jpg && jpg !== 'pending' ? { aerial: at(base + 'aerial.jpg') } : {}),
        ...(pts && pts !== 'pending' ? { points: pts.value } : {}),
        ...(note ? { note } : {}),
      });
      if (pending.length) detail.pending = pending;
      return json(res, 200, detail);
    }
    if (file === 'aerial.jpg') {
      const jpg = await photo(job, p, pickAerialUrl(x));
      return jpg ? send(res, 200, jpg, JPEG) : notFound();
    }
    const k = PANEL_FILE[file];
    const kept = readBytes(join(cacheDir(job, p), `${k}.png`));
    if (kept) return send(res, 200, kept, PNG);
    const l = await lidar(job, x, p);
    const png = l?.pngs?.[k] ?? readBytes(join(cacheDir(job, p), `${k}.png`));
    return png ? send(res, 200, png, PNG) : notFound();
  };

  /** POST /report/<id>/decide: saves or clears one pick's decision and answers with the fresh counts. Last write wins. */
  const decide = async (c: RouteCtx, job: Job): Promise<void> => {
    const { res, send, json } = c;
    const body = await readBody(c.req);
    if (body === 'too-large') {
      res.once('finish', () => c.req.destroy());
      return send(res, 413, 'Too large', { connection: 'close' });
    }
    if (body === 'failed') return send(res, 400, 'Bad request');
    let v: unknown;
    try { v = JSON.parse(body); } catch { return send(res, 400, 'Bad JSON'); }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return send(res, 400, 'Bad request');
    const o = v as Record<string, unknown>;
    if (typeof o.pick !== 'string' || !('decision' in o) || !KINDS.includes(o.decision as DecisionKind | null)) return send(res, 400, 'Bad request');
    if ((o.reason !== undefined && typeof o.reason !== 'string') || (o.note !== undefined && typeof o.note !== 'string')) return send(res, 400, 'Bad request');
    // A malformed id is treated as one that is not in this scan.
    if (!PICK.test(o.pick)) return send(res, 404, 'Not found');
    const live = jobs.candidates(job.id).map((x) => pickId(job.id, x));
    if (!live.includes(o.pick)) return send(res, 404, 'Not found');
    const decision = o.decision as DecisionKind | null;
    const r = decisions.set(job.id, o.pick, decision === null ? null : {
      decision, ...(o.reason !== undefined ? { reason: o.reason as string } : {}), ...(o.note !== undefined ? { note: o.note as string } : {}),
    });
    if ('error' in r) return json(res, 500, { error: r.error });
    return json(res, 200, { ok: true, counts: decisions.counts(job.id, live) });
  };

  /**
   * POST /report/<id>/showcase, with an empty body: writes showcase.html from the kept picks (the top five when
   * nothing is kept), coordinates left out, and opens it. Presses at the same time share one build.
   */
  const showcase = async (c: RouteCtx, job: Job): Promise<void> => {
    const { res, send, json } = c;
    const body = await readBody(c.req);
    if (body === 'too-large') {
      res.once('finish', () => c.req.destroy());
      return send(res, 413, 'Too large', { connection: 'close' });
    }
    if (body === 'failed' || body.trim() !== '') return send(res, 400, 'Bad request');
    const out = await once(`${job.id}/showcase`, () => writeShowcase(job, jobs.candidates(job.id), jobs.folder(job.id), deps, {
      decisions: decisions.all(job.id), rule: 'kept', coordinates: false,
    }));
    if ('error' in out) return json(res, 500, { error: 'The showcase could not be saved.' });
    if ('nothing' in out) return json(res, 409, { error: SHOWCASE_EMPTY });
    if (deps.open) { try { await deps.open(out.file); } catch { /* written all the same; it is in the scan's folder */ } }
    return json(res, 200, { ok: true, chapters: out.chapters, reviewed: out.reviewed });
  };

  return async (c) => {
    if (!c.path.startsWith('/report/')) return false;
    const parts = c.path.slice('/report/'.length).split('/');
    const [id, sub, p, file] = [parts[0], parts[1], parts[2], parts[3]];
    const shapeOk = ID.test(id) && (
      parts.length === 1
      || (parts.length === 2 && ['data', 'overview.png', 'aerial.jpg', 'coords', 'decide', 'showcase'].includes(sub))
      || (sub === 'pick' && PICK.test(p) && (parts.length === 3 || (parts.length === 4 && (file === 'aerial.jpg' || Object.hasOwn(PANEL_FILE, file)))))
    );
    if (!shapeOk) { c.send(c.res, 404, 'Not found'); return true; }
    const want = (sub === 'decide' || sub === 'showcase') && parts.length === 2 ? 'POST' : 'GET';
    if (c.method !== want) { c.send(c.res, 405, 'Method not allowed', { allow: want }); return true; }
    if (want === 'POST') {
      // Only the page's own POSTs: another site's page in the same browser has a different Origin, or none.
      if (!c.sameOrigin) { c.send(c.res, 403, 'Forbidden', { connection: 'close' }); return true; }
      const job = jobs.get(id);
      if (!job) { c.send(c.res, 404, 'Not found', { connection: 'close' }); return true; }
      if (sub === 'showcase') await showcase(c, job);
      else await decide(c, job);
      return true;
    }
    c.req.resume();
    const job = jobs.get(id);
    if (!job) { c.send(c.res, 404, 'Not found'); return true; }
    await handle(c, job, sub === 'pick' ? 'pick' : sub, sub === 'pick' ? p : undefined, sub === 'pick' ? file : undefined);
    return true;
  };
}
