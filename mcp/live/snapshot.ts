// What the live survey page is shown: a scan or survey as tiles and candidates in page units.
// Latitude and longitude stop here. Every position leaves this module projected into 0..1 across,
// so the page, the feed and anything between hold no coordinates.
import type { CandidateKind } from '../../src/scan/kinds.js';
import { tilesOf, type Area, type Job, type JobManager } from '../jobs.js';
import type { HuntTile } from '../../src/hunt/tiles.js';
import type { SurveyManager } from '../surveys.js';

export type LiveTarget = { kind: 'survey' | 'job'; id: string };
export type TileState = 'waiting' | 'scanning' | 'done' | 'no-lidar' | 'unread';

export interface LiveTile { area: number; idx: number; x: number; y: number; w: number; h: number; state: TileState }
export interface LiveCandidate { area: number; tile: number; x: number; y: number; score: number; diameter_m: number; height_m: number; alt: string; kind?: CandidateKind }
export interface LiveArea { name: string; tiles: number; read: number; state: 'waiting' | 'running' | 'done' | 'stopped' | 'failed' | 'no-lidar' }
export interface LiveProgress {
  state: 'running' | 'done' | 'cancelled';
  done: number;
  total: number;
  perMin: number | null;
  minLeft: number | null;
  /** Milliseconds since this scan or survey last started or resumed; null when it is not running. A length of time, never a clock time. */
  runMs: number | null;
  candidates: number;
  strong: number;
  areas: LiveArea[];
}
export interface LiveSnapshot { id: string; name: string; aspect: number; tiles: LiveTile[]; candidates: LiveCandidate[]; progress: LiveProgress }

/** x runs 0..1 west to east; y runs 0..aspect north to south. */
export interface Projection { aspect: number; at(lng: number, lat: number): { x: number; y: number } }

/** A score at or above this is a strong candidate. */
export const STRONG_SCORE = 60;
/** Empty space kept round the fitted boxes, as a fraction of each side, on both sides. */
const MARGIN = 0.02;

const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** The survey or lone job to show. Archived ones are never chosen, by id or otherwise. */
export function resolveTarget(id: string | undefined, jobs: JobManager, surveys: SurveyManager): LiveTarget | null {
  if (id) {
    const s = surveys.get(id);
    if (s) return s.archived ? null : { kind: 'survey', id };
    const j = jobs.get(id);
    return j && !j.archived ? { kind: 'job', id } : null;
  }
  const running = surveys.list().find((s) => s.state === 'running');
  if (running) return { kind: 'survey', id: running.id };
  // A survey's own area scans are shown through the survey, so only lone jobs count here.
  const lone = jobs.list().filter((j) => !surveys.owner(j.id));
  const loneRunning = lone.find((j) => j.state === 'running');
  if (loneRunning) return { kind: 'job', id: loneRunning.id };
  const s = surveys.list()[0], j = lone[0];
  if (s && (!j || s.created >= j.created)) return { kind: 'survey', id: s.id };
  return j ? { kind: 'job', id: j.id } : null;
}

/** Fit the area boxes and every tile core into 0..1 across. Tiles start at an area's west and south edge and overhang it east and north, so the boxes alone would clip them. Longitude is scaled by cos(mid latitude) so a degree runs the same distance both ways. */
function fit(boxes: Area[], tiles: HuntTile[][]): Projection {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const b of boxes) {
    west = Math.min(west, b.west); east = Math.max(east, b.east);
    south = Math.min(south, b.south); north = Math.max(north, b.north);
  }
  for (const list of tiles) for (const { core } of list) {
    west = Math.min(west, core[0]); east = Math.max(east, core[2]);
    south = Math.min(south, core[1]); north = Math.max(north, core[3]);
  }
  if (!Number.isFinite(west + east + south + north)) { west = -1; east = 1; south = -1; north = 1; }
  const k = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const width = Math.max((east - west) * k, 1e-9), height = Math.max(north - south, 1e-9);
  const span = width * (1 + 2 * MARGIN);
  return {
    aspect: height / width,
    at: (lng, lat) => ({ x: (lng - west) * k / span + MARGIN / (1 + 2 * MARGIN), y: (north + MARGIN * height - lat) / span }),
  };
}

/** The projection for a target: its area boxes and all of its tile cores, with a small margin. */
export function projectionFor(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): Projection {
  const parts = partsOf(t, jobs, surveys);
  return fit(parts.map((p) => p.area), parts.map((p) => tilesOf({ area: p.area, ring: p.ring })));
}

/** One candidate as the page gets it: projected, with no latitude or longitude. */
export function liveCandidate(area: number, c: { tile: number; lng: number; lat: number; score: number; diameter_m: number; height_m: number; alt: string; kind?: CandidateKind }, proj: Projection): LiveCandidate {
  const at = proj.at(c.lng, c.lat);
  return { area, tile: c.tile, x: round(at.x), y: round(at.y), score: c.score, diameter_m: c.diameter_m, height_m: c.height_m, alt: c.alt, ...(c.kind ? { kind: c.kind } : {}) };
}

/** The index of the survey area a job belongs to: 0 for a lone job, -1 when the job is not part of the survey. */
export function areaOf(t: LiveTarget, jobId: string, surveys: SurveyManager): number {
  if (t.kind === 'job') return 0;
  return (surveys.get(t.id)?.areas ?? []).findIndex((a) => a.jobId === jobId);
}

const jobAreaState = (j: Job): LiveArea['state'] => {
  if (j.state === 'running') return 'running';
  if (j.state === 'cancelled') return 'stopped';
  if (j.failed.length) return 'failed';
  return (j.noLidar ?? 0) >= j.tiles ? 'no-lidar' : 'done';
};

/** One piece of a target: a survey area (which may not have started) or a lone job. */
interface Part { name: string; tiles: number; job?: Job; state: LiveArea['state']; area: Area; ring?: Job['ring'] }

function partsOf(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): Part[] {
  if (t.kind === 'job') {
    const j = jobs.get(t.id);
    return j ? [{ name: j.name, tiles: j.tiles, job: j, state: jobAreaState(j), area: j.area, ring: j.ring }] : [];
  }
  return (surveys.get(t.id)?.areas ?? []).map((a) => ({
    name: a.name, tiles: a.tiles, job: a.jobId ? jobs.get(a.jobId) : undefined, state: surveys.status(a), area: a.box, ring: a.ring,
  }));
}

function candidatesOf(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): { jobId: string; area: number; tile: number; lng: number; lat: number; score: number; diameter_m: number; height_m: number; alt: string; kind?: CandidateKind }[] {
  if (t.kind === 'job') return jobs.candidates(t.id).map((c) => ({ ...c, jobId: t.id, area: 0 }));
  const s = surveys.get(t.id);
  if (!s) return [];
  const index = new Map(s.areas.flatMap((a, i) => (a.jobId ? [[a.jobId, i] as const] : [])));
  return surveys.candidates(t.id).map((c) => ({ ...c, area: index.get(c.jobId) ?? -1 }));
}

function paceOf(t: LiveTarget, jobs: JobManager, parts: Part[], left: number): Pick<LiveProgress, 'perMin' | 'minLeft'> {
  if (t.kind === 'job') {
    const p = jobs.pace(t.id);
    return p ? { perMin: p.perMin, minLeft: p.minLeft } : { perMin: null, minLeft: null };
  }
  let perMin = 0;
  for (const p of parts) if (p.job) perMin += jobs.pace(p.job.id)?.perMin ?? 0;
  return perMin > 0 ? { perMin, minLeft: Math.ceil(left / perMin) } : { perMin: null, minLeft: null };
}

function runningFor(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): number | null {
  const ms = t.kind === 'job' ? jobs.runningFor(t.id) : surveys.runningFor(t.id);
  return ms === null ? null : Math.round(ms);
}

function progressOf(t: LiveTarget, jobs: JobManager, surveys: SurveyManager, parts: Part[], count: { candidates: number; strong: number }): LiveProgress {
  const total = parts.reduce((n, p) => n + p.tiles, 0);
  const done = parts.reduce((n, p) => n + (p.job?.done.length ?? 0), 0);
  const state = t.kind === 'job' ? jobs.get(t.id)?.state ?? 'done' : surveys.get(t.id)?.state ?? 'done';
  return {
    state, done, total,
    ...paceOf(t, jobs, parts, total - done),
    runMs: state === 'running' ? runningFor(t, jobs, surveys) : null,
    candidates: count.candidates,
    strong: count.strong,
    areas: parts.map((p) => ({ name: p.name, tiles: p.tiles, read: p.job?.done.length ?? 0, state: p.state })),
  };
}

const countScores = (scores: number[]) => ({ candidates: scores.length, strong: scores.filter((s) => s >= STRONG_SCORE).length });

/** Totals, pace and the area list, without the tiles. For the small updates sent after every finished tile, so the
 * candidates are only counted, never copied or ranked: a big survey holds tens of thousands. */
export function buildProgress(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): LiveProgress {
  const parts = partsOf(t, jobs, surveys);
  const count = { candidates: 0, strong: 0 };
  for (const p of parts) if (p.job) {
    count.candidates += jobs.countCandidates(p.job.id);
    count.strong += jobs.countCandidates(p.job.id, STRONG_SCORE);
  }
  return progressOf(t, jobs, surveys, parts, count);
}

/** Everything the page draws, or null when the survey or scan is gone. */
export function buildSnapshot(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): LiveSnapshot | null {
  const name = t.kind === 'job' ? jobs.get(t.id)?.name : surveys.get(t.id)?.name;
  if (name === undefined) return null;
  const parts = partsOf(t, jobs, surveys);
  // Each area's tiles are worked out once and used for both the fit and the tile list.
  const grids = parts.map((p) => tilesOf({ area: p.area, ring: p.ring }));
  const proj = fit(parts.map((p) => p.area), grids);

  const tiles: LiveTile[] = [];
  parts.forEach((p, area) => {
    const job = p.job;
    const flying = new Set(job ? jobs.inFlight(job.id) : []);
    const failed = new Set(job?.failed.map((f) => f.idx));
    const done = new Set(job?.done);
    // The overview image is what makes a finished tile "done"; without it the tile had no lidar.
    const saved = (idx: number) => !!job && jobs.hasOverview(job.id, idx);
    for (const tile of grids[area]) {
      const nw = proj.at(tile.core[0], tile.core[3]), se = proj.at(tile.core[2], tile.core[1]);
      const state: TileState = flying.has(tile.idx) ? 'scanning'
        : failed.has(tile.idx) ? 'unread'
        : done.has(tile.idx) ? (saved(tile.idx) ? 'done' : 'no-lidar')
        // An area whose scan could not start has no job and never will: its tiles were not read.
        : !job && p.state === 'failed' ? 'unread'
        : 'waiting';
      tiles.push({ area, idx: tile.idx, x: round(nw.x), y: round(nw.y), w: round(se.x - nw.x), h: round(se.y - nw.y), state });
    }
  });

  const found = candidatesOf(t, jobs, surveys);
  const candidates = found.map((c) => liveCandidate(c.area, c, proj));
  return { id: t.id, name, aspect: round(proj.aspect), tiles, candidates, progress: progressOf(t, jobs, surveys, parts, countScores(found.map((c) => c.score))) };
}
