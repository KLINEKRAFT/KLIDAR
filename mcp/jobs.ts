// Long scans as background jobs, saved to a folder on the Mac so they survive a restart.
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { huntTiles, areaKm2, inPolygon, MAX_AREA_KM2, TILE_CORE_M, type HuntTile, type Ring } from '../src/hunt/tiles.js';
import type { HuntCandidateRow } from '../src/hunt/scanTile.js';
import type { UtmWindow } from '../src/elevation/window.js';
import { ENGINE_VERSION } from '../src/scan/pipeline.js';

export type Result<T> = { data: T } | { error: string };

export interface Area { west: number; south: number; east: number; north: number }

/** A small hillshade of a tile's window, for the overview map. */
export interface TileOverview { gray: Uint8Array; w: number; h: number; factor: number; win: UtmWindow }

export type TileOutcome = { candidates: HuntCandidateRow[]; sources: string[]; skipped?: string[]; overview?: TileOverview } | { error: string };
export type TileRunner = (tile: HuntTile, opts: { minScore: number; overviewFactor: number }) => Promise<TileOutcome>;

export type JobState = 'running' | 'done' | 'cancelled';

export interface Job {
  id: string;
  name: string;
  created: string;
  finished?: string;
  area: Area;
  /** An outline inside the box: only tiles touching it are scanned and only possibilities inside it are kept. */
  ring?: Ring;
  /** Tiles with no 1 m lidar at all. */
  noLidar?: number;
  /** Look-alike checks (roads, wells, ponds, streams) whose service could not be reached, with the number of tiles scanned without each. */
  skipped?: Record<string, number>;
  minScore: number;
  engine: string;
  state: JobState;
  tiles: number;
  done: number[];
  failed: { idx: number; error: string }[];
  sources: string[];
  overviewFactor: number;
  /** Put out of sight in the Archive folder; still readable, never resumed. */
  archived?: true;
}

/** Folder inside the reports folder that holds archived scans and surveys. */
export const ARCHIVE_DIR = 'Archive';
/** Folder inside the reports folder (and inside Archive) that holds the surveys. */
export const SURVEYS_DIR = 'surveys';
/** Folder inside a survey's folder that holds its area scans. */
export const AREAS_DIR = 'areas';

const isDir = (p: string): boolean => { try { return statSync(p).isDirectory(); } catch { return false; } };
/** The folders directly inside root, or none when it cannot be read. */
const subdirs = (root: string): string[] => { try { return readdirSync(root).filter((n) => isDir(join(root, n))); } catch { return []; } };

export interface JobCandidate extends HuntCandidateRow { tile: number; rank: number }

/** A tile started or finished scanning. Finish carries only the candidates kept inside the area. */
export type TileEvent =
  | { kind: 'start'; job: string; idx: number }
  | { kind: 'finish'; job: string; idx: number; result: 'done' | 'no-lidar' | 'unread'; candidates: JobCandidate[] };

/** One tile's saved overview from a job folder, or null when it has none. */
export function readTileOverview(folder: string, idx: number): TileOverview | null {
  const meta = join(folder, 'tiles', `${idx}.json`);
  if (!existsSync(meta)) return null;
  const m = JSON.parse(readFileSync(meta, 'utf8')) as Omit<TileOverview, 'gray'>;
  return { ...m, gray: new Uint8Array(readFileSync(join(folder, 'tiles', `${idx}.bin`))) };
}

export interface JobOptions {
  concurrency?: number; retries?: number; retryDelayMs?: number;
  /** Passes over the tiles still unread once the rest are done (1, or 0 when retries is 0), and the wait before each. */
  lateRetries?: number; lateRetryDelayMs?: number;
  /** Where progress lines go: the connector's log (stderr) unless a test catches them. */
  log?: (line: string) => void;
  /** How long a running scan may finish no tile before the log says so. */
  stallMs?: number;
}

/**
 * The quick retries of a tile span seconds; the lidar index and file host have gone down for minutes at a
 * time. So once every other tile is done, tiles still unread get one more pass after this wait.
 */
export const LATE_RETRY_MS = 60_000;

/** A scan that finishes no tile for this long gets a line in the log naming the tiles still out. */
export const STALL_MS = 10 * 60_000;

/** Measured on a 324-tile, 1,000 km2 scan on the Mac (2026-12-14): 78 minutes with four workers, 58 s a tile each. */
export const SECONDS_PER_TILE = 58;
export const DEFAULT_MIN_SCORE = 50;
/** Widest overview image, in pixels. */
export const OVERVIEW_MAX_PX = 1800;

const ringOf = (a: Area): Ring => [[a.west, a.south], [a.east, a.south], [a.east, a.north], [a.west, a.north]];
export const tilesFor = (a: Area): HuntTile[] => huntTiles(ringOf(a));
/** The tiles a job scans: those touching its outline when it has one, else the whole box. */
export const tilesOf = (j: Pick<Job, 'area' | 'ring'>): HuntTile[] => huntTiles(j.ring ?? ringOf(j.area));

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace(/[-:T]/g, (c) => (c === 'T' ? '-' : c === ':' ? '' : '-'));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function checkArea(a: Area): string | null {
  const nums = [a.west, a.south, a.east, a.north];
  if (nums.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return 'The area needs west, south, east and north in degrees.';
  if (a.west >= a.east) return 'west must be less than east.';
  if (a.south >= a.north) return 'south must be less than north.';
  if (a.south < -90 || a.north > 90 || a.west < -180 || a.east > 180) return 'The area is outside the world.';
  const km2 = areaKm2(ringOf(a));
  if (km2 > MAX_AREA_KM2) return `The area is ${Math.round(km2)} km2; the most one scan covers is ${MAX_AREA_KM2} km2.`;
  return null;
}

export class JobManager {
  private jobs = new Map<string, Job>();
  /** The folder each job's own folder lies in. Held in memory only, from where it was loaded or made. */
  private homes = new Map<string, string>();
  private cands = new Map<string, JobCandidate[]>();
  private running = new Map<string, { stop: boolean; done: Promise<void>; started: number; doneAtStart: number }>();
  private stopped: ((id: string) => void)[] = [];
  private tileListeners: ((e: TileEvent) => void)[] = [];
  private flying = new Map<string, Set<number>>();
  private readonly concurrency: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly lateRetries: number;
  private readonly lateRetryDelayMs: number;
  private readonly log: (line: string) => void;
  private readonly stallMs: number;

  constructor(readonly dir: string, private readonly runner: TileRunner, opts: JobOptions = {}) {
    this.concurrency = Math.max(1, opts.concurrency ?? 3);
    this.retries = opts.retries ?? 2;
    this.log = opts.log ?? ((l) => console.error(l));
    this.stallMs = opts.stallMs ?? STALL_MS;
    this.retryDelayMs = opts.retryDelayMs ?? 5000;
    // A manager told not to retry (retries: 0) does not retry late either, unless asked to.
    this.lateRetries = Math.max(0, opts.lateRetries ?? (this.retries > 0 ? 1 : 0));
    this.lateRetryDelayMs = opts.lateRetryDelayMs ?? LATE_RETRY_MS;
    mkdirSync(dir, { recursive: true });
    // Area scans inside their surveys come first, so a stray copy left at the top level does not win.
    const archive = join(dir, ARCHIVE_DIR);
    for (const s of subdirs(join(dir, SURVEYS_DIR))) this.load(join(dir, SURVEYS_DIR, s, AREAS_DIR), false);
    for (const s of subdirs(join(archive, SURVEYS_DIR))) this.load(join(archive, SURVEYS_DIR, s, AREAS_DIR), true);
    this.load(dir, false);
    this.load(archive, true);
  }

  private load(root: string, archived: boolean): void {
    for (const name of subdirs(root)) {
      const f = join(root, name, 'job.json');
      if (!existsSync(f)) continue;
      try {
        const job = JSON.parse(readFileSync(f, 'utf8')) as Job;
        if (this.jobs.has(job.id)) {
          console.error(`klidar: scan ${job.id} is also in ${join(root, name)}; using ${this.folder(job.id)} and leaving that copy as it is`);
          continue;
        }
        const cf = join(root, name, 'candidates.json');
        const cands = existsSync(cf) ? JSON.parse(readFileSync(cf, 'utf8')) : [];
        // Where the folder lies decides, so a folder moved by hand is still read correctly.
        if (archived) job.archived = true; else delete job.archived;
        this.jobs.set(job.id, job);
        this.homes.set(job.id, root);
        this.cands.set(job.id, cands);
      } catch { /* a damaged folder is skipped */ }
    }
  }

  folder(id: string): string { return join(this.homes.get(id) ?? this.dir, id); }

  /** True while the scan is being worked on. */
  active(id: string): boolean { return this.running.has(id); }

  /** A lone scan lives at the top of the reports folder or of Archive; anything else is an area of a survey. */
  private lone(id: string): boolean {
    const h = this.homes.get(id) ?? this.dir;
    return h === this.dir || h === join(this.dir, ARCHIVE_DIR);
  }

  /** Move a stopped job's folder into home, then record where it lies and whether it is archived. */
  rehome(id: string, home: string, archived: boolean): Result<true> {
    const job = this.jobs.get(id);
    if (!job) return { error: `No job ${id}.` };
    if (this.active(id)) return { error: 'That scan is still running; stop it first.' };
    const from = this.folder(id), dest = join(home, id);
    if (from !== dest) {
      if (existsSync(dest)) return { error: `A folder is already there: ${dest}` };
      try {
        mkdirSync(home, { recursive: true });
        renameSync(from, dest);
      } catch (e) { return { error: `The folder could not be moved: ${e instanceof Error ? e.message : 'unknown error'}` }; }
    }
    this.relocated(id, home, archived);
    return { data: true };
  }

  /** Record that a job's folder now lies in home because the folder holding it was moved. Moves nothing. */
  relocated(id: string, home: string, archived: boolean): void {
    const job = this.jobs.get(id);
    if (!job) return;
    this.homes.set(id, home);
    if (archived) {
      job.archived = true;
      // A scan stopped part-way stays stopped while archived.
      if (job.state === 'running') job.state = 'cancelled';
    } else delete job.archived;
    this.save(job);
  }

  private busy(id: string): string | null {
    const job = this.jobs.get(id);
    if (!job) return `No job ${id}.`;
    if (this.running.has(id)) return 'That scan is still running; stop it first.';
    return null;
  }

  /** Move a stopped job's folder into Archive. */
  archive(id: string): Result<true> {
    const bad = this.busy(id);
    if (bad) return { error: bad };
    const job = this.jobs.get(id)!;
    if (!this.lone(id)) return { error: 'That scan is one area of a survey; archive the survey instead.' };
    if (job.archived) return { data: true };
    try {
      mkdirSync(join(this.dir, ARCHIVE_DIR), { recursive: true });
      renameSync(join(this.dir, id), join(this.dir, ARCHIVE_DIR, id));
    } catch (e) { return { error: `The folder could not be moved: ${e instanceof Error ? e.message : 'unknown error'}` }; }
    this.homes.set(id, join(this.dir, ARCHIVE_DIR));
    job.archived = true;
    // A scan stopped part-way stays stopped while archived.
    if (job.state === 'running') job.state = 'cancelled';
    this.save(job);
    return { data: true };
  }

  /** Bring an archived job back beside the others. */
  unarchive(id: string): Result<true> {
    const bad = this.busy(id);
    if (bad) return { error: bad };
    const job = this.jobs.get(id)!;
    if (!this.lone(id)) return { error: 'That scan is one area of a survey; bring the survey back instead.' };
    if (!job.archived) return { data: true };
    try { renameSync(join(this.dir, ARCHIVE_DIR, id), join(this.dir, id)); }
    catch (e) { return { error: `The folder could not be moved: ${e instanceof Error ? e.message : 'unknown error'}` }; }
    this.homes.set(id, this.dir);
    delete job.archived;
    this.save(job);
    return { data: true };
  }

  /** Delete a stopped job and its folder for good. */
  remove(id: string): Result<true> {
    const bad = this.busy(id);
    if (bad) return { error: bad };
    try { rmSync(this.folder(id), { recursive: true, force: true }); }
    catch (e) { return { error: `The folder could not be deleted: ${e instanceof Error ? e.message : 'unknown error'}` }; }
    this.jobs.delete(id);
    this.homes.delete(id);
    this.cands.delete(id);
    return { data: true };
  }

  /** Call fn each time a job stops running, finished or cancelled. */
  onStop(fn: (id: string) => void): void { this.stopped.push(fn); }

  /** Call fn when a tile starts and when it finishes. A listener that throws is logged and skipped. */
  onTile(fn: (e: TileEvent) => void): void { this.tileListeners.push(fn); }

  /** The tile indexes being scanned now, ascending. */
  inFlight(id: string): number[] { return [...(this.flying.get(id) ?? [])].sort((a, b) => a - b); }

  private emitTile(e: TileEvent): void {
    for (const fn of this.tileListeners) {
      try { fn(e); } catch (err) { console.error('tile listener failed:', err instanceof Error ? err.message : err); }
    }
  }

  start(area: Area, opts: { name?: string; minScore?: number; ring?: Ring; home?: string } = {}): Result<Job & { estimateMin: number }> {
    const bad = checkArea(area);
    if (bad) return { error: bad };
    const tiles = tilesOf({ area, ring: opts.ring });
    if (!tiles.length) return { error: 'The area is too small to scan.' };
    const now = new Date();
    const name = opts.name?.trim() || 'Area scan';
    const home = opts.home ?? this.dir;
    // A survey folder counts as taken too, so a scan never shares an id with a survey (the report routes look surveys up first).
    const taken = (id: string) => this.jobs.has(id) || existsSync(join(this.dir, id)) || existsSync(join(this.dir, ARCHIVE_DIR, id)) || existsSync(join(home, id))
      || existsSync(join(this.dir, SURVEYS_DIR, id)) || existsSync(join(this.dir, ARCHIVE_DIR, SURVEYS_DIR, id));
    let id = `${stamp(now)}-${slug(name) || 'area'}`;
    for (let k = 2; taken(id); k++) id = `${stamp(now)}-${slug(name) || 'area'}-${k}`;
    const cols = Math.ceil(((area.east - area.west) * 111000 * Math.cos(((area.south + area.north) / 2) * Math.PI / 180)) / TILE_CORE_M);
    const job: Job = {
      id, name, created: now.toISOString(), area, ...(opts.ring ? { ring: opts.ring } : {}), minScore: opts.minScore ?? DEFAULT_MIN_SCORE, engine: ENGINE_VERSION,
      state: 'running', tiles: tiles.length, done: [], failed: [], sources: [], skipped: {},
      overviewFactor: Math.max(2, Math.ceil((cols * TILE_CORE_M) / OVERVIEW_MAX_PX)),
    };
    this.jobs.set(id, job);
    this.homes.set(id, home);
    this.cands.set(id, []);
    mkdirSync(this.folder(id), { recursive: true });
    this.save(job);
    this.run(job);
    return { data: { ...job, estimateMin: this.estimateMin(tiles.length) } };
  }

  estimateMin(tiles: number): number {
    return Math.max(1, Math.ceil((tiles * SECONDS_PER_TILE) / this.concurrency / 60));
  }

  /** Measured speed of a running scan since it last started, and the time left at that speed. Null when it is not running or no tile has finished yet. */
  pace(id: string): { perMin: number; minLeft: number } | null {
    const job = this.jobs.get(id), ctl = this.running.get(id);
    if (!job || !ctl) return null;
    const finished = job.done.length + job.failed.length;
    const made = finished - ctl.doneAtStart, ms = Date.now() - ctl.started;
    if (made < 1 || ms <= 0) return null;
    const perMin = made / (ms / 60000);
    return { perMin, minLeft: Math.max(1, Math.ceil((job.tiles - finished) / perMin)) };
  }

  /** Milliseconds a scan has been running since it last started or resumed. Null when it is not running, so a pause or a restart begins again from zero. */
  runningFor(id: string): number | null {
    const ctl = this.running.get(id);
    return ctl ? Math.max(0, Date.now() - ctl.started) : null;
  }

  get(id: string): Job | undefined { return this.jobs.get(id); }

  /** Jobs newest first; archived ones only when asked for. */
  list(includeArchived = false): Job[] { return [...this.jobs.values()].filter((j) => includeArchived || !j.archived).sort((a, b) => b.created.localeCompare(a.created)); }

  /** Candidates best first, numbered from 1. */
  candidates(id: string): JobCandidate[] {
    const list = [...(this.cands.get(id) ?? [])];
    list.sort((a, b) => b.score - a.score || b.lat - a.lat || a.lng - b.lng);
    return list.map((c, i) => ({ ...c, rank: i + 1 }));
  }

  /** How many candidates a job has, at or above minScore when given; nothing is copied or sorted. */
  countCandidates(id: string, minScore = -Infinity): number {
    let n = 0;
    for (const c of this.cands.get(id) ?? []) if (c.score >= minScore) n++;
    return n;
  }

  cancel(id: string): Result<true> {
    const job = this.jobs.get(id);
    if (!job) return { error: `No job ${id}.` };
    const r = this.running.get(id);
    if (r) r.stop = true;
    else if (job.state === 'running') { job.state = 'cancelled'; this.save(job); }
    return { data: true };
  }

  /** Carry on with the tiles not yet scanned. */
  resume(id: string): Result<true> {
    const job = this.jobs.get(id);
    if (!job) return { error: `No job ${id}.` };
    if (job.archived) return { error: 'That scan is archived; bring it back with unarchive_scans first.' };
    if (this.running.has(id)) return { data: true };
    if (job.state === 'done' && !job.failed.length) return { error: 'That scan is already finished, with every tile read.' };
    job.state = 'running';
    job.failed = [];
    delete job.finished;
    this.save(job);
    this.run(job);
    return { data: true };
  }

  /** Restart the jobs that were running when the app last quit. */
  resumeInterrupted(): string[] {
    const ids = this.list().filter((j) => j.state === 'running' && !this.running.has(j.id)).map((j) => j.id);
    for (const id of ids) this.resume(id);
    return ids;
  }

  /** Resolves when the job stops running (for tests and shutdown). */
  async idle(id: string): Promise<void> { await this.running.get(id)?.done; }

  /** Whether the runner saved an overview for this tile; cheap, since nothing is read. */
  hasOverview(id: string, idx: number): boolean {
    return this.jobs.has(id) && existsSync(join(this.folder(id), 'tiles', `${idx}.json`));
  }

  /** Tile overview saved by the runner, if any. */
  overview(id: string, idx: number): TileOverview | null {
    return readTileOverview(this.folder(id), idx);
  }

  private run(job: Job): void {
    const tiles = tilesOf(job);
    const seen = new Set([...job.done, ...job.failed.map((f) => f.idx)]);
    const queue = tiles.filter((t) => !seen.has(t.idx));
    const ctl = { stop: false, done: Promise.resolve(), started: Date.now(), doneAtStart: seen.size, progress: Date.now(), warned: 0 };
    this.log(`klidar: scan ${job.id} started, ${queue.length} of ${tiles.length} tiles to read`);
    // Watchdog: a scan that finishes no tile for stallMs says so, naming the tiles out, and again every
    // stallMs while it stays quiet, so a stall can be found in the connector's log.
    const watch = setInterval(() => {
      if (ctl.stop) { clearInterval(watch); return; }
      const quiet = Date.now() - ctl.progress;
      if (quiet < this.stallMs || Date.now() - ctl.warned < this.stallMs) return;
      const out = [...(this.flying.get(job.id) ?? [])].sort((a, b) => a - b);
      this.log(`klidar: scan ${job.id} has finished no tile for ${Math.round(quiet / 60_000)} min; tiles out: ${out.join(', ') || 'none'}`);
      ctl.warned = Date.now();
    }, Math.max(1000, Math.min(60_000, this.stallMs / 2)));
    (watch as { unref?: () => void }).unref?.();
    const pass = (list: HuntTile[]) => {
      const worker = async () => {
        for (let t = list.shift(); t && !ctl.stop; t = list.shift()) {
          // A tile tried again leaves the unread list only as it is picked up, so a stop part way keeps the rest listed.
          job.failed = job.failed.filter((f) => f.idx !== t.idx);
          await this.scanOne(job, t, ctl);
          ctl.progress = Date.now();
        }
      };
      return Promise.all(Array.from({ length: Math.min(this.concurrency, list.length || 1) }, worker));
    };
    const thisRun = new Set(queue.map((t) => t.idx));
    const late = async () => {
      for (let n = 0; n < this.lateRetries && !ctl.stop; n++) {
        const again = tiles.filter((t) => thisRun.has(t.idx) && job.failed.some((f) => f.idx === t.idx));
        if (!again.length) return;
        this.log(`klidar: scan ${job.id} trying ${again.length} unread tile${again.length === 1 ? '' : 's'} again`);
        // Waited in short steps, so stopping the scan or quitting the connector does not hang on it.
        for (const end = Date.now() + this.lateRetryDelayMs; Date.now() < end && !ctl.stop;) await sleep(Math.min(500, end - Date.now()));
        if (ctl.stop) return;
        ctl.progress = Date.now();
        await pass(again);
      }
    };
    ctl.done = pass(queue).then(late).then(() => {
      clearInterval(watch);
      job.state = ctl.stop ? 'cancelled' : 'done';
      if (job.state === 'done') job.finished = new Date().toISOString();
      const read = job.done.length, total = tiles.length;
      this.log(job.state === 'done'
        ? `klidar: scan ${job.id} finished: ${read} of ${total} tiles read, ${job.failed.length} unread, in ${Math.round((Date.now() - ctl.started) / 1000)} s`
        : `klidar: scan ${job.id} stopped: ${read} of ${total} tiles read`);
      this.save(job);
      this.running.delete(job.id);
      for (const fn of this.stopped) fn(job.id);
    });
    this.running.set(job.id, ctl);
  }

  private async scanOne(job: Job, tile: HuntTile, ctl: { stop: boolean }): Promise<void> {
    let fly = this.flying.get(job.id);
    if (!fly) this.flying.set(job.id, (fly = new Set()));
    fly.add(tile.idx);
    this.emitTile({ kind: 'start', job: job.id, idx: tile.idx });
    try {
      let out: TileOutcome = { error: 'not-run' };
      for (let attempt = 0; attempt <= this.retries && !ctl.stop; attempt++) {
        if (attempt) await sleep(this.retryDelayMs * attempt);
        try { out = await this.runner(tile, { minScore: job.minScore, overviewFactor: job.overviewFactor }); }
        catch (e) { out = { error: e instanceof Error ? e.message : 'failed' }; }
        // No lidar here is an answer, not a fault: do not ask again.
        if (!('error' in out) || out.error === 'no-tiles') break;
      }
      if (ctl.stop && 'error' in out && out.error === 'not-run') return;
      let result: 'done' | 'no-lidar' | 'unread' = 'done';
      let kept: JobCandidate[] = [];
      if ('error' in out) {
        if (out.error === 'no-tiles') { job.done.push(tile.idx); job.noLidar = (job.noLidar ?? 0) + 1; result = 'no-lidar'; }
        else { job.failed.push({ idx: tile.idx, error: out.error }); result = 'unread'; this.log(`klidar: scan ${job.id} tile ${tile.idx} unread: ${out.error}`); }
      } else {
        const list = this.cands.get(job.id)!;
        const a = job.area;
        // Edge tiles reach past the box; keep only what lies inside the area asked for.
        const inside = out.candidates.filter((c) => c.lng >= a.west && c.lng <= a.east && c.lat >= a.south && c.lat <= a.north && (!job.ring || inPolygon(c.lng, c.lat, job.ring)));
        kept = inside.map((c) => ({ ...c, tile: tile.idx, rank: 0 }));
        list.push(...kept);
        for (const s of out.sources) if (!job.sources.includes(s)) job.sources.push(s);
        for (const k of out.skipped ?? []) job.skipped = { ...job.skipped, [k]: (job.skipped?.[k] ?? 0) + 1 };
        if (out.overview) this.saveOverview(job.id, tile.idx, out.overview);
        job.done.push(tile.idx);
        // Saved best first and numbered, as candidates() gives them, so a rank read from the file names the same pick.
        writeFileSync(join(this.folder(job.id), 'candidates.json'), JSON.stringify(this.candidates(job.id)));
      }
      this.save(job);
      fly.delete(tile.idx);
      this.emitTile({ kind: 'finish', job: job.id, idx: tile.idx, result, candidates: kept });
    } finally {
      fly.delete(tile.idx);
    }
  }

  private saveOverview(id: string, idx: number, o: TileOverview): void {
    const d = join(this.folder(id), 'tiles');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, `${idx}.bin`), o.gray);
    const { gray: _g, ...meta } = o;
    writeFileSync(join(d, `${idx}.json`), JSON.stringify(meta));
  }

  private save(job: Job): void {
    writeFileSync(join(this.folder(job.id), 'job.json'), JSON.stringify(job, null, 2));
  }
}
