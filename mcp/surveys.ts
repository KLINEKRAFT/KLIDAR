// A bulk survey: many areas from one file, each scanned as an ordinary job, a few at a time.
// Everything is kept in the reports folder on this Mac, so a survey carries on after a restart.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Ring } from '../src/hunt/tiles.js';
import { ARCHIVE_DIR, AREAS_DIR, SURVEYS_DIR, DEFAULT_MIN_SCORE, type Area, type Job, type JobCandidate, type JobManager } from './jobs.js';
import type { ParsedSurvey } from './surveyFile.js';

/** Areas scanned at the same time; each one's tiles still share the scan workers. */
export const AREAS_AT_ONCE = 2;

export interface SurveyAreaState {
  name: string;
  ring: Ring;
  box: Area;
  tiles: number;
  jobId?: string;
  /** Why the area could not be started at all. */
  error?: string;
}

export interface Survey {
  id: string;
  name: string;
  created: string;
  finished?: string;
  minScore: number;
  state: 'running' | 'done' | 'cancelled';
  areas: SurveyAreaState[];
  /** Put out of sight in the Archive folder with its area scans; still readable, never resumed. */
  archived?: true;
}

type Outcome = { data: true } | { error: string };

export type AreaStatus = 'waiting' | 'running' | 'done' | 'failed' | 'no-lidar' | 'stopped';

export interface SurveyCounts {
  areas: number; done: number; running: number; waiting: number; failed: number; noLidar: number;
  /** Areas stopped part-way by cancel. */
  stopped: number;
  tiles: number; tilesRead: number; candidates: number;
  /** Look-alike checks that could not be reached, with the tiles scanned without each. */
  skipped: Record<string, number>;
}

export interface SurveyCandidate extends JobCandidate { area: string; jobId: string; overall: number }

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace(/[-:T]/g, (c) => (c === 'T' ? '-' : c === ':' ? '' : '-'));

export class SurveyManager {
  private surveys = new Map<string, Survey>();
  private waiters = new Map<string, (() => void)[]>();
  /** Jobs to run again on resume: stopped ones and ones with unread tiles. */
  private again = new Set<string>();
  private readonly areasAtOnce: number;
  private readonly root: string;
  private readonly archiveRoot: string;

  constructor(dir: string, private readonly jobs: JobManager, opts: { areasAtOnce?: number } = {}) {
    this.areasAtOnce = Math.max(1, opts.areasAtOnce ?? AREAS_AT_ONCE);
    this.root = join(dir, SURVEYS_DIR);
    this.archiveRoot = join(dir, ARCHIVE_DIR, SURVEYS_DIR);
    mkdirSync(this.root, { recursive: true });
    for (const [root, archived] of [[this.root, false], [this.archiveRoot, true]] as const) {
      if (!existsSync(root)) continue;
      for (const name of readdirSync(root)) {
        const f = join(root, name, 'survey.json');
        if (!existsSync(f)) continue;
        try {
          const s = JSON.parse(readFileSync(f, 'utf8')) as Survey;
          if (archived) s.archived = true; else delete s.archived;
          this.surveys.set(s.id, s);
        } catch { /* a damaged folder is skipped */ }
      }
    }
    jobs.onStop((jobId) => {
      for (const s of this.surveys.values()) if (s.areas.some((a) => a.jobId === jobId)) this.pump(s);
    });
  }

  /** When each running survey last started or resumed. Held in memory only: a pause, a finish or a restart begins the count again. */
  private readonly runStart = new Map<string, number>();

  /** Milliseconds a survey has been running since it last started or resumed, or null when it is not running. */
  runningFor(id: string): number | null {
    const at = this.runStart.get(id);
    return at === undefined ? null : Math.max(0, Date.now() - at);
  }

  folder(id: string): string { return join(this.surveys.get(id)?.archived ? this.archiveRoot : this.root, id); }

  /** The folder inside the survey's folder that holds its area scans. */
  areasDir(id: string): string { return join(this.folder(id), AREAS_DIR); }

  /** The survey an area scan belongs to, if any. */
  owner(jobId: string): Survey | undefined {
    for (const s of this.surveys.values()) if (s.areas.some((a) => a.jobId === jobId)) return s;
    return undefined;
  }

  private busy(id: string): string | null {
    const s = this.surveys.get(id);
    if (!s) return `No survey ${id}.`;
    if (s.state === 'running' || s.areas.some((a) => a.jobId && this.jobs.get(a.jobId)?.state === 'running')) return 'That survey is still running; stop it first.';
    return null;
  }

  /** Move the survey folder, area scans inside it, in one rename; then bring in any area scan still lying outside. */
  private move(s: Survey, to: boolean): Outcome {
    const from = this.folder(s.id);
    const oldAreas = this.areasDir(s.id);
    if (to) s.archived = true; else delete s.archived;
    try {
      mkdirSync(to ? this.archiveRoot : this.root, { recursive: true });
      renameSync(from, this.folder(s.id));
    } catch (e) {
      if (to) delete s.archived; else s.archived = true;
      return { error: `The survey folder could not be moved: ${e instanceof Error ? e.message : 'unknown error'}` };
    }
    this.save(s);
    const areas = this.areasDir(s.id);
    const known = s.areas.filter((a) => a.jobId && this.jobs.get(a.jobId)).map((a) => a.jobId!);
    // Every scan that moved with the folder is recorded first, so one that cannot be brought in leaves the rest right.
    const outside = known.filter((j) => {
      if (this.jobs.folder(j) !== join(oldAreas, j)) return true;
      this.jobs.relocated(j, areas, to);
      return false;
    });
    let first: string | undefined;
    for (const j of outside) {
      const r = this.jobs.rehome(j, areas, to);
      if ('error' in r) first ??= r.error;
    }
    return first ? { error: first } : { data: true };
  }

  /**
   * Bring every area scan that lies outside its survey's areas folder into it, by rename only.
   * Runs at every start, so scans an older build leaves outside later are brought in too. Where the
   * survey lies decides whether the scan is archived. A scan that cannot be moved keeps working from where it is.
   */
  migrate(): { moved: number; skipped: { job: string; reason: string }[] } {
    let moved = 0;
    const skipped: { job: string; reason: string }[] = [];
    for (const s of this.surveys.values()) {
      const areas = this.areasDir(s.id);
      for (const a of s.areas) {
        if (!a.jobId || !this.jobs.get(a.jobId)) continue;
        if (this.jobs.folder(a.jobId) === join(areas, a.jobId)) continue;
        if (this.jobs.active(a.jobId)) { skipped.push({ job: a.jobId, reason: 'still running' }); continue; }
        const r = this.jobs.rehome(a.jobId, areas, !!s.archived);
        if ('error' in r) skipped.push({ job: a.jobId, reason: r.error });
        else moved++;
      }
    }
    return { moved, skipped };
  }

  /** Move a stopped survey and its area scans into Archive. */
  archive(id: string): Outcome {
    const bad = this.busy(id);
    if (bad) return { error: bad };
    const s = this.surveys.get(id)!;
    return s.archived ? { data: true } : this.move(s, true);
  }

  /** Bring an archived survey and its area scans back. */
  unarchive(id: string): Outcome {
    const bad = this.busy(id);
    if (bad) return { error: bad };
    const s = this.surveys.get(id)!;
    return s.archived ? this.move(s, false) : { data: true };
  }

  /** Delete a stopped survey, its area scans and their folders for good. */
  remove(id: string): Outcome {
    const bad = this.busy(id);
    if (bad) return { error: bad };
    const s = this.surveys.get(id)!;
    for (const a of s.areas) {
      if (!a.jobId || !this.jobs.get(a.jobId)) continue;
      const r = this.jobs.remove(a.jobId);
      if ('error' in r) return r;
    }
    try { rmSync(this.folder(id), { recursive: true, force: true }); }
    catch (e) { return { error: `The survey folder could not be deleted: ${e instanceof Error ? e.message : 'unknown error'}` }; }
    this.surveys.delete(id);
    return { data: true };
  }

  start(p: ParsedSurvey, o: { name?: string; minScore?: number } = {}): Survey {
    const now = new Date();
    const name = o.name?.trim() || p.name || 'Survey';
    let id = `${stamp(now)}-${slug(name) || 'survey'}`;
    // A scan's id counts as taken too, so a survey never shares an id with a scan (the report routes look surveys up first).
    for (let k = 2; this.surveys.has(id) || this.jobs.get(id) || existsSync(join(this.root, id)) || existsSync(join(this.archiveRoot, id)); k++) id = `${stamp(now)}-${slug(name) || 'survey'}-${k}`;
    const s: Survey = {
      id, name, created: now.toISOString(), minScore: o.minScore ?? p.minScore ?? DEFAULT_MIN_SCORE, state: 'running',
      areas: p.areas.map((a) => ({ name: a.name, ring: a.ring, box: a.box, tiles: a.tiles })),
    };
    this.surveys.set(id, s);
    mkdirSync(this.folder(id), { recursive: true });
    this.pump(s);
    return s;
  }

  get(id: string): Survey | undefined { return this.surveys.get(id); }

  /** Surveys newest first; archived ones only when asked for. */
  list(includeArchived = false): Survey[] { return [...this.surveys.values()].filter((s) => includeArchived || !s.archived).sort((a, b) => b.created.localeCompare(a.created)); }

  status(a: SurveyAreaState): AreaStatus {
    if (a.error) return 'failed';
    const j = a.jobId ? this.jobs.get(a.jobId) : undefined;
    if (!j) return 'waiting';
    if (j.state === 'running') return 'running';
    if (j.state === 'cancelled') return 'stopped';
    if (j.failed.length) return 'failed';
    return (j.noLidar ?? 0) >= j.tiles ? 'no-lidar' : 'done';
  }

  counts(id: string): SurveyCounts {
    const s = this.surveys.get(id);
    const c: SurveyCounts = { areas: 0, done: 0, running: 0, waiting: 0, failed: 0, noLidar: 0, stopped: 0, tiles: 0, tilesRead: 0, candidates: 0, skipped: {} };
    if (!s) return c;
    for (const a of s.areas) {
      c.areas++;
      c.tiles += a.tiles;
      const st = this.status(a);
      if (st === 'done') c.done++;
      else if (st === 'running') c.running++;
      else if (st === 'failed') c.failed++;
      else if (st === 'no-lidar') c.noLidar++;
      else if (st === 'stopped') c.stopped++;
      else c.waiting++;
      const j = a.jobId ? this.jobs.get(a.jobId) : undefined;
      if (j) {
        c.tilesRead += j.done.length; c.candidates += this.jobs.candidates(j.id).length;
        for (const [k, n] of Object.entries(j.skipped ?? {})) c.skipped[k] = (c.skipped[k] ?? 0) + n;
      }
    }
    return c;
  }

  /** Every area's possibilities in one list, best first, numbered from 1. */
  candidates(id: string): SurveyCandidate[] {
    const s = this.surveys.get(id);
    if (!s) return [];
    const all: SurveyCandidate[] = [];
    for (const a of s.areas) if (a.jobId) for (const c of this.jobs.candidates(a.jobId)) all.push({ ...c, area: a.name, jobId: a.jobId, overall: 0 });
    all.sort((x, y) => y.score - x.score || x.area.localeCompare(y.area) || x.rank - y.rank);
    return all.map((c, i) => ({ ...c, overall: i + 1 }));
  }

  /** Stop the running areas and start no more. */
  cancel(id: string): boolean {
    const s = this.surveys.get(id);
    if (!s) return false;
    if (s.state === 'running') {
      s.state = 'cancelled';
      this.save(s);
      for (const a of s.areas) if (a.jobId && this.jobs.get(a.jobId)?.state === 'running') this.jobs.cancel(a.jobId);
      this.settle(s);
    }
    return true;
  }

  /** Carry on: stopped and failed areas are tried again, waiting areas start in turn. */
  resume(id: string): boolean {
    const s = this.surveys.get(id);
    if (!s || s.archived) return false;
    s.state = 'running';
    delete s.finished;
    for (const a of s.areas) {
      delete a.error;
      const st = this.status(a);
      // A job still winding down after a cancel reads as running here, so it is marked too.
      if (a.jobId && st !== 'done' && st !== 'no-lidar') this.again.add(a.jobId);
    }
    this.pump(s);
    return true;
  }

  /** Carry on with the surveys that were running when the app last quit. */
  resumeInterrupted(): string[] {
    const ids = this.list().filter((s) => s.state === 'running').map((s) => s.id);
    for (const id of ids) this.pump(this.surveys.get(id)!);
    return ids;
  }

  /** Resolves when the survey is no longer running (for tests and shutdown). */
  idle(id: string): Promise<void> {
    const s = this.surveys.get(id);
    if (!s || s.state !== 'running') return Promise.resolve();
    return new Promise((done) => { this.waiters.set(id, [...(this.waiters.get(id) ?? []), done]); });
  }

  /** Start waiting areas until the limit is reached; finish the survey when nothing is left. */
  private pump(s: Survey): void {
    if (s.state !== 'running') { this.settle(s); return; }
    if (!this.runStart.has(s.id)) this.runStart.set(s.id, Date.now());
    const job = (a: SurveyAreaState): Job | undefined => (a.jobId ? this.jobs.get(a.jobId) : undefined);
    // A job folder that has gone missing is scanned afresh.
    for (const a of s.areas) if (a.jobId && !job(a)) delete a.jobId;
    // A job marked running that nothing is working on (after a restart) is picked up again.
    for (const a of s.areas) if (job(a)?.state === 'running') this.jobs.resume(a.jobId!);
    let active = s.areas.filter((a) => job(a)?.state === 'running').length;
    let waiting = false;
    for (const a of s.areas) {
      if (a.error) continue;
      const j = job(a);
      if (j && !this.again.has(j.id)) continue;
      // Still running (or winding down after a cancel): looked at again when it stops.
      if (j && j.state === 'running') continue;
      if (j && j.state === 'done' && !j.failed.length) { this.again.delete(j.id); continue; }
      if (active >= this.areasAtOnce) { waiting = true; break; }
      if (j) {
        this.again.delete(j.id);
        if ('data' in this.jobs.resume(j.id)) active++;
        continue;
      }
      const r = this.jobs.start(a.box, { name: a.name, minScore: s.minScore, ring: a.ring, home: this.areasDir(s.id) });
      if ('error' in r) { a.error = r.error; continue; }
      a.jobId = r.data.id;
      active++;
    }
    if (!active && !waiting) { s.state = 'done'; s.finished = new Date().toISOString(); }
    this.save(s);
    this.settle(s);
  }

  private settle(s: Survey): void {
    if (s.state === 'running') return;
    this.runStart.delete(s.id);
    const w = this.waiters.get(s.id);
    this.waiters.delete(s.id);
    for (const done of w ?? []) done();
  }

  private save(s: Survey): void {
    mkdirSync(this.folder(s.id), { recursive: true });
    writeFileSync(join(this.folder(s.id), 'survey.json'), JSON.stringify(s));
  }
}
