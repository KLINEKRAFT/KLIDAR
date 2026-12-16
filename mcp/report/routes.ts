// The report's routes on the page server: the page in served mode, its data, each pick's detail and
// pictures on demand, and the POSTs that save a decision and build the showcase. Every route takes a scan id
// or a survey id. A survey's picks are found in the scan they belong to (jobOf), and their pictures and
// decisions are kept in that scan's folder, so a scan's own report and its survey's show the same. Everything a pick needs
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
import type { Survey, SurveyManager } from '../surveys.js';
import { POINTS_BUDGET_MS, SHEET_TIMEOUT_MS, orNull } from '../tools.js';
import { designate, factsFor, summarise, REJECT_REASONS, type DecisionCounts, type DecisionKind, type HeightPatch, type ReportData } from './data.js';
import { reportPage } from './page.js';
import { aerialOf, keepPoints, keptPoints as readKeptPoints, panelPngs, pickAerialUrl, pickDetail, readPickLidar, PANEL_KEYS, type PanelKey } from './pick.js';
import { composeSurveyMap, surveyFacts, surveySummaries } from './surveyData.js';
import { AERIAL_BUDGET_MS, SHOWCASE_EMPTY, SURVEY_SHOWCASE_EMPTY, klssOf, pngSize, writeShowcase, writeSurveyShowcase, type ReportDeps, type ShowcaseOutcome } from './tools.js';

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
interface Lidar { meta: Meta; surface?: HeightPatch; pngs?: Record<PanelKey, Uint8Array> }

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

/** How long a points or aerial request that came to nothing is remembered before it is tried again. */
export const RETRY_AFTER_MS = 5 * 60_000;

export function reportRoutes(d: { jobs: JobManager; surveys: SurveyManager; decisions: DecisionStore; deps: ReportDeps; retryMs?: number; now?: () => number }): PageRoute {
  const { jobs, surveys, decisions, deps } = d;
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

  /** The pick's panels and surface, from the cache or read once and kept; null when the lidar cannot be read. */
  const lidar = (job: Job, x: JobCandidate, p: string): Promise<Lidar | null> => {
    const dir = cacheDir(job, p);
    const meta = readJson<Meta>(join(dir, 'meta.json'));
    if (meta) {
      const surface = readJson<HeightPatch>(join(dir, 'surface.json'));
      if (surface || !deps.surface) return Promise.resolve(surface ? { meta, surface } : { meta });
      // Kept by a build from before the 3D surface: the panels are there, the surface is read once now.
      return once(`${job.id}/${p}/surface`, async () => {
        const got = await orNull(deps.surface!(x), lidarLimit);
        if (got) keep(dir, 'surface.json', JSON.stringify(got));
        return got ? { meta, surface: got } : { meta };
      });
    }
    return once(`${job.id}/${p}/lidar`, async () => {
      const read = await readPickLidar(x, deps, lidarLimit);
      if (!read) return null;
      const pngs = panelPngs(read.panels.panels);
      for (const k of PANEL_KEYS) keep(dir, `${k}.png`, pngs[k]);
      if (read.surface) keep(dir, 'surface.json', JSON.stringify(read.surface));
      const m: Meta = { ringFrac: read.panels.win.ringFrac };
      // Last, so a half-written cache is never taken for a whole one.
      keep(dir, 'meta.json', JSON.stringify(m));
      return { meta: m, pngs, ...(read.surface ? { surface: read.surface } : {}) };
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
  // The same kept file the saved report and the showcase read and write.
  const keptPoints = (job: Job, p: string) => () => readKeptPoints(jobs.folder(job.id), p);
  const points = (job: Job, x: JobCandidate, p: string): Promise<PointPatch | null> => {
    if (!deps.points) return Promise.resolve(null);
    return slow(pointsKey(job, p), keptPoints(job, p), async () => {
      // Kept when they arrive, even after this request stopped waiting, so the next ask has them.
      const work = deps.points!(x).then((got) => { if (got) keepPoints(jobs.folder(job.id), p, got); return got; });
      return orNull(work, deps.pointsBudgetMs ?? POINTS_BUDGET_MS);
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

  // A survey's map and its pick index change only when an area reads more tiles, so both are kept until then.
  const surveyStamp = (s: Survey) => s.areas.map((a) => {
    const j = a.jobId ? jobs.get(a.jobId) : undefined;
    return j ? `${j.id}:${j.state}:${j.done.length}:${j.failed.length}` : '-';
  }).join('|');
  const maps = new Map<string, { stamp: string; png: Uint8Array }>();
  /** The survey map, drawn once and kept in memory and as cache/overview.png in the survey's folder until more tiles are read. */
  const surveyMap = (s: Survey): Uint8Array => {
    const stamp = surveyStamp(s);
    const had = maps.get(s.id);
    if (had && had.stamp === stamp) return had.png;
    const dir = join(surveys.folder(s.id), 'cache');
    const key = readBytes(join(dir, 'overview.key'));
    let png = key && Buffer.from(key).toString('utf8') === stamp ? readBytes(join(dir, 'overview.png')) : null;
    if (!png) {
      png = encodePng(composeSurveyMap(s, jobs, surveys).image);
      keep(dir, 'overview.png', png);
      keep(dir, 'overview.key', stamp);
    }
    maps.set(s.id, { stamp, png });
    return png;
  };
  const indexes = new Map<string, { stamp: string; jobOf: Map<string, string> }>();
  /** Which scan each of the survey's picks belongs to, by pick id. */
  const jobOfSurvey = (s: Survey, fresh?: Map<string, string>): Map<string, string> => {
    const stamp = surveyStamp(s);
    const had = indexes.get(s.id);
    if (!fresh && had && had.stamp === stamp) return had.jobOf;
    const jobOf = fresh ?? surveySummaries(s, jobs, surveys, decisions).jobOf;
    indexes.set(s.id, { stamp, jobOf });
    return jobOf;
  };
  /** Decisions over every pick still in the survey, each counted in its own scan. */
  const surveyCounts = (s: Survey): DecisionCounts => {
    const byJob = new Map<string, string[]>();
    for (const [id, jobId] of jobOfSurvey(s)) {
      const l = byJob.get(jobId);
      if (l) l.push(id); else byJob.set(jobId, [id]);
    }
    const out: DecisionCounts = { reviewed: 0, keep: 0, unsure: 0, reject: 0 };
    for (const [jobId, ids] of byJob) {
      const c = decisions.counts(jobId, ids);
      out.reviewed += c.reviewed; out.keep += c.keep; out.unsure += c.unsure; out.reject += c.reject;
    }
    return out;
  };

  /** A survey's own routes: its page, data, map and coordinates. A pick's routes go to its scan (handle). */
  const handleSurvey = async (c: RouteCtx, s: Survey, sub: string | undefined): Promise<void> => {
    const { res, send, json, token } = c;
    const q = `?t=${token}`;
    if (sub === undefined) return send(res, 200, reportPage({ mode: 'served', id: s.id, token, name: s.name, kind: 'survey' }), HTML);
    if (sub === 'data') {
      const { w, h } = pngSize(surveyMap(s));
      const { picks, jobOf } = surveySummaries(s, jobs, surveys, decisions);
      jobOfSurvey(s, jobOf);
      const data: ReportData = {
        kind: 'survey', id: s.id, facts: surveyFacts(s, jobs, surveys, decisions), overview: `/report/${s.id}/overview.png${q}`, aspect: h / w,
        picks, details: {}, reasons: REJECT_REASONS, coordinates: false, written: new Date().toISOString(), counts: surveyCounts(s),
      };
      designate(data, klssOf(jobs, surveys), (id) => jobOf.get(id));
      return json(res, 200, data);
    }
    if (sub === 'overview.png') return send(res, 200, surveyMap(s), PNG);
    if (sub === 'coords') {
      const all: Record<string, [number, number]> = {};
      for (const x of surveys.candidates(s.id)) all[pickId(x.jobId, x)] = [x.lat, x.lng];
      return json(res, 200, all);
    }
    // No aerial photo of the survey map: the slider fades the selected pick's close-up only.
    return send(res, 404, 'Not found');
  };

  /** The scan a survey's pick belongs to, or undefined when the pick is not in the survey. */
  const scanOf = (s: Survey, p: string): Job | undefined => {
    const jobId = jobOfSurvey(s).get(p);
    return jobId ? jobs.get(jobId) : undefined;
  };

  /** self is the id in the page's own addresses: the scan's, or the survey's when the page is a survey's. */
  const handle = async (c: RouteCtx, job: Job, self: string, sub: string | undefined, p: string | undefined, file: string | undefined): Promise<void> => {
    const { res, send, json, token } = c;
    const q = `?t=${token}`;
    const at = (tail: string) => `/report/${self}${tail}${q}`;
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
      designate(data, klssOf(jobs, surveys));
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
        ...(l?.surface ? { surface: l.surface } : {}),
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

  /** A decide request's body, checked; null when it has already been answered with an error. */
  type Ask = { pick: string; decision: DecisionKind | null; reason?: string; note?: string };
  const readDecision = async (c: RouteCtx): Promise<Ask | null> => {
    const { res, send } = c;
    const body = await readBody(c.req);
    if (body === 'too-large') {
      res.once('finish', () => c.req.destroy());
      send(res, 413, 'Too large', { connection: 'close' });
      return null;
    }
    const bad = (code: number, t: string) => { send(res, code, t); return null; };
    if (body === 'failed') return bad(400, 'Bad request');
    let v: unknown;
    try { v = JSON.parse(body); } catch { return bad(400, 'Bad JSON'); }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return bad(400, 'Bad request');
    const o = v as Record<string, unknown>;
    if (typeof o.pick !== 'string' || !('decision' in o) || !KINDS.includes(o.decision as DecisionKind | null)) return bad(400, 'Bad request');
    if ((o.reason !== undefined && typeof o.reason !== 'string') || (o.note !== undefined && typeof o.note !== 'string')) return bad(400, 'Bad request');
    // A malformed id is treated as one that is not in this scan.
    if (!PICK.test(o.pick)) return bad(404, 'Not found');
    return {
      pick: o.pick, decision: o.decision as DecisionKind | null,
      ...(o.reason !== undefined ? { reason: o.reason as string } : {}), ...(o.note !== undefined ? { note: o.note as string } : {}),
    };
  };
  /** Saves the decision in the pick's own scan; false when the pick is not in it. */
  const save = (c: RouteCtx, job: Job, a: Ask): { ok: true } | { failed: true } | null => {
    const live = jobs.candidates(job.id).map((x) => pickId(job.id, x));
    if (!live.includes(a.pick)) return null;
    const r = decisions.set(job.id, a.pick, a.decision === null ? null : {
      decision: a.decision, ...(a.reason !== undefined ? { reason: a.reason } : {}), ...(a.note !== undefined ? { note: a.note } : {}),
    });
    if ('error' in r) { c.json(c.res, 500, { error: r.error }); return { failed: true }; }
    return { ok: true };
  };

  /** POST /report/<id>/decide: saves or clears one pick's decision and answers with the fresh counts. Last write wins. */
  const decide = async (c: RouteCtx, job: Job): Promise<void> => {
    const a = await readDecision(c);
    if (!a) return;
    const r = save(c, job, a);
    if (!r) return c.send(c.res, 404, 'Not found');
    if ('failed' in r) return;
    return c.json(c.res, 200, { ok: true, counts: decisions.counts(job.id, jobs.candidates(job.id).map((x) => pickId(job.id, x))) });
  };
  /** The same for a survey: the decision goes to the scan the pick belongs to; the counts are the survey's. */
  const decideSurvey = async (c: RouteCtx, s: Survey): Promise<void> => {
    const a = await readDecision(c);
    if (!a) return;
    const job = scanOf(s, a.pick);
    const r = job ? save(c, job, a) : null;
    if (!r) return c.send(c.res, 404, 'Not found');
    if ('failed' in r) return;
    return c.json(c.res, 200, { ok: true, counts: surveyCounts(s) });
  };

  /**
   * POST /report/<id>/showcase, with an empty body: writes showcase.html from the kept picks (the top five when
   * nothing is kept), coordinates left out, and opens it. Presses at the same time share one build, and the file is
   * opened once for it.
   */
  const showcase = async (c: RouteCtx, t: { job: Job } | { survey: Survey }): Promise<void> => {
    const { res, send, json } = c;
    const body = await readBody(c.req);
    if (body === 'too-large') {
      res.once('finish', () => c.req.destroy());
      return send(res, 413, 'Too large', { connection: 'close' });
    }
    if (body === 'failed' || body.trim() !== '') return send(res, 400, 'Bad request');
    // Build, then open, inside the shared work: a second press at the same time waits for both and opens nothing more.
    const thenOpen = async (build: Promise<ShowcaseOutcome>): Promise<ShowcaseOutcome> => {
      const r = await build;
      if (deps.open && 'file' in r) {
        try { await deps.open(r.file); } catch { /* written all the same; it is in the scan's or survey's folder */ }
      }
      return r;
    };
    const out = 'job' in t
      ? await once(`${t.job.id}/showcase`, () => thenOpen(writeShowcase(t.job, jobs.candidates(t.job.id), jobs.folder(t.job.id), deps, {
        decisions: decisions.all(t.job.id), rule: 'kept', coordinates: false, klss: klssOf(jobs, surveys),
      })))
      : await once(`${t.survey.id}/showcase`, () => thenOpen(writeSurveyShowcase(t.survey, jobs, surveys, decisions, deps, {
        rule: 'kept', coordinates: false, map: surveyMap(t.survey),
      })));
    if ('error' in out) return json(res, 500, { error: 'The showcase could not be saved.' });
    if ('nothing' in out) return json(res, 409, { error: 'job' in t ? SHOWCASE_EMPTY : SURVEY_SHOWCASE_EMPTY });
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
    // A survey id or a scan id. The managers never give a survey and a scan the same id (each checks the other's), so the order here does not matter.
    const survey = surveys.get(id);
    const job = survey ? undefined : jobs.get(id);
    if (want === 'POST') {
      // Only the page's own POSTs: another site's page in the same browser has a different Origin, or none.
      if (!c.sameOrigin) { c.send(c.res, 403, 'Forbidden', { connection: 'close' }); return true; }
      if (!survey && !job) { c.send(c.res, 404, 'Not found', { connection: 'close' }); return true; }
      if (sub === 'showcase') await showcase(c, survey ? { survey } : { job: job! });
      else if (survey) await decideSurvey(c, survey);
      else await decide(c, job!);
      return true;
    }
    c.req.resume();
    if (survey) {
      if (sub !== 'pick') { await handleSurvey(c, survey, sub); return true; }
      const scan = scanOf(survey, p);
      if (!scan) { c.send(c.res, 404, 'Not found'); return true; }
      await handle(c, scan, survey.id, 'pick', p, file);
      return true;
    }
    if (!job) { c.send(c.res, 404, 'Not found'); return true; }
    await handle(c, job, job.id, sub === 'pick' ? 'pick' : sub, sub === 'pick' ? p : undefined, sub === 'pick' ? file : undefined);
    return true;
  };
}
