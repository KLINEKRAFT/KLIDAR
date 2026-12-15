// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, tilesOf, type TileRunner, type TileOutcome } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey, MAX_SURVEY_TILES, MAX_AREAS } from '../../mcp/surveyFile';
import { buildProgress, buildSnapshot, projectionFor, resolveTarget, areaOf, type LiveTarget } from '../../mcp/live/snapshot';
import type { HuntTile } from '../../src/hunt/tiles';

const AREA = { west: -95, south: 35, east: -94, north: 35.5 };
const SMALL = { west: -94.61, south: 35.3, east: -94.6, north: 35.31 };
const centre = (t: HuntTile): [number, number] => [(t.core[0] + t.core[2]) / 2, (t.core[1] + t.core[3]) / 2];
const overview = { gray: new Uint8Array(4), w: 2, h: 2, factor: 2, win: { x0: 0, y0: 0, w: 2, h: 2, zone: 15 } };

/** A runner that finishes at once; one candidate per tile with the given score, an overview unless told not to. */
const quick = (score: (t: HuntTile) => number = () => 70, noLidar: (t: HuntTile) => boolean = () => false): TileRunner => async (t): Promise<TileOutcome> => {
  if (noLidar(t)) return { error: 'no-tiles' };
  const [lng, lat] = centre(t);
  return { candidates: [{ lat, lng, outline: [[lng, lat]], score: score(t), height_m: 1.2, diameter_m: 18, evidence: [], alt: 'Unknown' }], sources: ['S'], overview };
};

/** A runner that waits until released, so a scan can be looked at part-way. */
const held = () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const run: TileRunner = async (t) => { await gate; return quick()(t, { minScore: 0, overviewFactor: 2 }); };
  return { run, release };
};

const setup = (runner: TileRunner, areasAtOnce?: number, concurrency = 1) => {
  const d = mkdtempSync(join(tmpdir(), 'klidar-live-snap-'));
  const jobs = new JobManager(d, runner, { concurrency, retries: 0 });
  const surveys = new SurveyManager(d, jobs, areasAtOnce ? { areasAtOnce } : {});
  return { d, jobs, surveys };
};

const parse = (areas: unknown[], name = 'S') => {
  const r = parseSurvey(JSON.stringify({ name, areas }));
  if ('error' in r) throw new Error(r.error);
  return r.data;
};
const circle = (name: string, lat: number) => ({ name, lat, lng: -94.6, radius_m: 300 });
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe('live snapshot', () => {
  it('projects a box to 0..1 with the right aspect', () => {
    // A 5,000 km2 box is more than one scan may cover, so the projection is fed the job directly.
    const jobs = { get: () => ({ name: 'Box', area: AREA, state: 'done', tiles: 0, done: [], failed: [] }) } as unknown as JobManager;
    const p = projectionFor({ kind: 'job', id: 'box' }, jobs, {} as SurveyManager);
    // The fit reaches the box and every tile core, which overhang it to the east and north.
    const cores = tilesOf({ area: AREA }).map((t) => t.core);
    const w = Math.min(AREA.west, ...cores.map((c) => c[0])), e = Math.max(AREA.east, ...cores.map((c) => c[2]));
    const s = Math.min(AREA.south, ...cores.map((c) => c[1])), n = Math.max(AREA.north, ...cores.map((c) => c[3]));
    const expected = (n - s) / ((e - w) * Math.cos((((s + n) / 2) * Math.PI) / 180));
    expect(Math.abs(p.aspect / expected - 1)).toBeLessThan(0.01);
    // With the tiles added it is still close to the box's own shape.
    expect(Math.abs(p.aspect / (0.5 / Math.cos((35.25 * Math.PI) / 180)) - 1)).toBeLessThan(0.05);
    for (const [lng, lat] of [[-95, 35], [-94, 35], [-95, 35.5], [-94, 35.5]] as const) {
      const { x, y } = p.at(lng, lat);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(p.aspect);
    }
    expect(p.at(-95, 35.5).x).toBeLessThan(p.at(-94, 35.5).x);
    expect(p.at(-95, 35.5).y).toBeLessThan(p.at(-95, 35).y);
  });

  it('keeps every tile and candidate inside the page, even when tiles overhang a small box', async () => {
    const { jobs, surveys } = setup(quick());
    // About 5 km across: the tiles are anchored west and south and overhang east and north.
    const r = jobs.start({ west: -95, south: 35, east: -94.945, north: 35.045 }, { name: 'Small' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const snap = buildSnapshot({ kind: 'job', id: r.data.id }, jobs, surveys)!;
    const eps = 1e-5;
    expect(snap.tiles.length).toBeGreaterThan(4);
    for (const t of snap.tiles) {
      expect(t.x).toBeGreaterThanOrEqual(-eps);
      expect(t.y).toBeGreaterThanOrEqual(-eps);
      expect(t.x + t.w).toBeLessThanOrEqual(1 + eps);
      expect(t.y + t.h).toBeLessThanOrEqual(snap.aspect + eps);
    }
    for (const c of snap.candidates) {
      expect(c.x).toBeGreaterThanOrEqual(0); expect(c.x).toBeLessThanOrEqual(1);
      expect(c.y).toBeGreaterThanOrEqual(0); expect(c.y).toBeLessThanOrEqual(snap.aspect);
    }
    // The tiles reach edge to edge, and the same fit comes from projectionFor.
    expect(Math.max(...snap.tiles.map((t) => t.x + t.w))).toBeGreaterThan(0.9);
    expect(Math.max(...snap.tiles.map((t) => t.y + t.h))).toBeGreaterThan(snap.aspect - 0.1);
    const p = projectionFor({ kind: 'job', id: r.data.id }, jobs, surveys);
    expect(Math.abs(p.aspect - snap.aspect)).toBeLessThan(1e-5);
  });

  it('fits the union of every survey area box', () => {
    const { jobs, surveys } = setup(quick(), 1);
    const s = surveys.start(parse([circle('North', 35.6), circle('South', 35.2)]));
    const p = projectionFor({ kind: 'survey', id: s.id }, jobs, surveys);
    for (const a of s.areas) for (const [lng, lat] of [[a.box.west, a.box.south], [a.box.east, a.box.north]] as const) {
      const { x, y } = p.at(lng, lat);
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1);
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(p.aspect);
    }
    // Two areas 0.4 degrees apart in latitude and nothing apart in longitude: tall, not square.
    expect(p.aspect).toBeGreaterThan(1);
  });

  it('snapshot of a finished job has every tile done or no-lidar and no lat or lng anywhere', async () => {
    const { jobs, surveys } = setup(quick(() => 70, (t) => t.idx % 3 === 0));
    const r = jobs.start({ west: -95, south: 35, east: -94.95, north: 35.04 }, { name: 'Small' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const snap = buildSnapshot({ kind: 'job', id: r.data.id }, jobs, surveys)!;
    expect(snap.tiles.length).toBe(jobs.get(r.data.id)!.tiles);
    expect(snap.tiles.every((t) => t.state === 'done' || t.state === 'no-lidar')).toBe(true);
    expect(snap.tiles.filter((t) => t.state === 'no-lidar').map((t) => t.idx)).toEqual(snap.tiles.filter((t) => t.idx % 3 === 0).map((t) => t.idx));
    expect(snap.tiles.some((t) => t.state === 'done')).toBe(true);
    const json = JSON.stringify(snap);
    expect(json).not.toMatch(/"lat"/);
    expect(json).not.toMatch(/"lng"/);
    expect(snap.candidates.length).toBeGreaterThan(0);
    for (const c of snap.candidates) {
      expect(c.x).toBeGreaterThanOrEqual(0); expect(c.x).toBeLessThanOrEqual(1);
      expect(c.y).toBeGreaterThanOrEqual(0); expect(c.y).toBeLessThanOrEqual(snap.aspect);
      expect(c.area).toBe(0);
    }
  });

  it('a done tile with no saved overview is no-lidar, and a failed tile is unread', async () => {
    const noOverview: TileRunner = async (t) => {
      if (t.idx === 1) return { error: 'read-failed' };
      return { candidates: [], sources: ['S'], ...(t.idx === 0 ? { overview } : {}) };
    };
    const { jobs, surveys } = setup(noOverview);
    const r = jobs.start({ west: -95, south: 35, east: -94.95, north: 35.04 }, { name: 'Mixed' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const states = buildSnapshot({ kind: 'job', id: r.data.id }, jobs, surveys)!.tiles.map((t) => t.state);
    expect(states[0]).toBe('done');
    expect(states[1]).toBe('unread');
    expect(states.slice(2).every((s) => s === 'no-lidar')).toBe(true);
  });

  it('shows a tile as scanning while it is in flight and the rest as waiting', async () => {
    const h = held();
    const { jobs, surveys } = setup(h.run, undefined, 2);
    const r = jobs.start({ west: -95, south: 35, east: -94.95, north: 35.04 }, { name: 'Busy' });
    if ('error' in r) throw new Error(r.error);
    await tick();
    const snap = buildSnapshot({ kind: 'job', id: r.data.id }, jobs, surveys)!;
    expect(snap.tiles.filter((t) => t.state === 'scanning').map((t) => t.idx)).toEqual(jobs.inFlight(r.data.id));
    expect(snap.tiles.filter((t) => t.state === 'scanning')).toHaveLength(2);
    expect(snap.tiles.filter((t) => t.state === 'waiting').length).toBe(snap.tiles.length - 2);
    expect(snap.progress.state).toBe('running');
    h.release();
    await jobs.idle(r.data.id);
  });

  it('a waiting survey area lists its tiles as waiting', async () => {
    const h = held();
    const { jobs, surveys } = setup(h.run, 1);
    const s = surveys.start(parse([circle('First', 35.3), circle('Second', 35.4)]));
    await tick();
    const snap = buildSnapshot({ kind: 'survey', id: s.id }, jobs, surveys)!;
    const second = snap.tiles.filter((t) => t.area === 1);
    expect(second.length).toBeGreaterThan(0);
    expect(second.every((t) => t.state === 'waiting')).toBe(true);
    expect(snap.tiles.filter((t) => t.area === 0).some((t) => t.state === 'scanning')).toBe(true);
    expect(snap.progress.areas.map((a) => a.state)).toEqual(['running', 'waiting']);
    expect(snap.progress.areas.map((a) => a.name)).toEqual(['First', 'Second']);
    expect(snap.progress.total).toBe(s.areas[0].tiles + s.areas[1].tiles);
    h.release();
    await surveys.idle(s.id);
  });

  it('shows the tiles of a survey area that could not start as unread, not waiting', async () => {
    const { jobs, surveys } = setup(quick(), 2);
    const ok = parse([circle('Fine', 35.3)]).areas[0];
    // Too large for one scan, so the job cannot start (the importer would have left it out).
    const box = { west: -95, south: 35, east: -94, north: 35.5 };
    const bad = { name: 'Too big', ring: [[box.west, box.south], [box.east, box.south], [box.east, box.north], [box.west, box.north]] as [number, number][], box, tiles: 3 };
    const s = surveys.start({ areas: [ok, bad], rejected: [], tiles: ok.tiles + bad.tiles });
    await surveys.idle(s.id);
    expect(s.areas[1].error).toBeTruthy();
    const snap = buildSnapshot({ kind: 'survey', id: s.id }, jobs, surveys)!;
    expect(snap.progress.areas.map((a) => a.state)).toEqual(['done', 'failed']);
    const badTiles = snap.tiles.filter((t) => t.area === 1);
    expect(badTiles.length).toBeGreaterThan(0);
    expect(badTiles.every((t) => t.state === 'unread')).toBe(true);
    expect(snap.tiles.filter((t) => t.area === 0).every((t) => t.state === 'done')).toBe(true);
  });

  it('maps a job to its area index with areaOf', async () => {
    const h = held();
    const { jobs, surveys } = setup(h.run, 2);
    const s = surveys.start(parse([circle('A', 35.3), circle('B', 35.4)]));
    const [a, b] = s.areas;
    expect(areaOf({ kind: 'survey', id: s.id }, a.jobId!, surveys)).toBe(0);
    expect(areaOf({ kind: 'survey', id: s.id }, b.jobId!, surveys)).toBe(1);
    expect(areaOf({ kind: 'survey', id: s.id }, 'other-job', surveys)).toBe(-1);
    expect(areaOf({ kind: 'job', id: 'anything' }, 'anything', surveys)).toBe(0);
    h.release();
    await surveys.idle(s.id);
  });

  it('progress counts strong candidates at 60 and above', async () => {
    const scores = [59, 60, 80];
    const { jobs, surveys } = setup(quick((t) => scores[t.idx % 3]));
    const r = jobs.start({ west: -95, south: 35, east: -94.95, north: 35.014 }, { name: 'Scores' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    expect(jobs.get(r.data.id)!.tiles).toBe(3);
    const p = buildProgress({ kind: 'job', id: r.data.id }, jobs, surveys);
    expect(p.candidates).toBe(3);
    expect(p.strong).toBe(2);
    expect(p).toMatchObject({ state: 'done', done: 3, total: 3, minLeft: null, perMin: null });
    const snap = buildSnapshot({ kind: 'job', id: r.data.id }, jobs, surveys)!;
    expect(snap.candidates.map((c) => c.score).sort()).toEqual([59, 60, 80]);
  });

  it('adds up pace and time left across the running areas of a survey', async () => {
    const h = held();
    const { jobs, surveys } = setup(h.run, 2);
    const s = surveys.start(parse([circle('A', 35.3), circle('B', 35.4)]));
    // Nothing has finished yet, so there is no pace.
    expect(buildProgress({ kind: 'survey', id: s.id }, jobs, surveys)).toMatchObject({ perMin: null, minLeft: null, state: 'running', done: 0 });
    const idA = s.areas[0].jobId!, idB = s.areas[1].jobId!;
    const spy = vi.spyOn(jobs, 'pace').mockImplementation((id) => (id === idA ? { perMin: 3, minLeft: 1 } : id === idB ? { perMin: 1, minLeft: 1 } : null));
    const p = buildProgress({ kind: 'survey', id: s.id }, jobs, surveys);
    expect(p.perMin).toBe(4);
    expect(p.minLeft).toBe(Math.ceil((p.total - p.done) / 4));
    spy.mockRestore();
    h.release();
    await surveys.idle(s.id);
  });

  describe('time running', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('counts a running scan from when it started, and has none once it stops', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const h = held();
      const { jobs, surveys } = setup(h.run);
      const r = jobs.start(SMALL, { name: 'J' });
      if ('error' in r) throw new Error(r.error);
      const t: LiveTarget = { kind: 'job', id: r.data.id };
      expect(buildProgress(t, jobs, surveys).runMs).toBe(0);
      vi.advanceTimersByTime(90_000);
      expect(buildProgress(t, jobs, surveys).runMs).toBe(90_000);
      h.release();
      await jobs.idle(r.data.id);
      expect(buildProgress(t, jobs, surveys).runMs).toBeNull();
    });

    it('starts again from zero when a paused scan is resumed', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const h = held();
      const { jobs, surveys } = setup(h.run);
      const r = jobs.start(SMALL, { name: 'J' });
      if ('error' in r) throw new Error(r.error);
      const t: LiveTarget = { kind: 'job', id: r.data.id };
      vi.advanceTimersByTime(60_000);
      jobs.cancel(r.data.id);
      h.release();
      await jobs.idle(r.data.id);
      expect(buildProgress(t, jobs, surveys)).toMatchObject({ state: 'cancelled', runMs: null });
      vi.advanceTimersByTime(300_000);
      const again = jobs.resume(r.data.id);
      expect('data' in again).toBe(true);
      vi.advanceTimersByTime(5_000);
      expect(buildProgress(t, jobs, surveys).runMs).toBe(5_000);
      await jobs.idle(r.data.id);
    });

    it('counts a survey from its own start, not from the area that is running now', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const gates: (() => void)[] = [];
      const run: TileRunner = async (tile) => {
        await new Promise<void>((r) => gates.push(r));
        return quick()(tile, { minScore: 0, overviewFactor: 2 });
      };
      const { jobs, surveys } = setup(run, 1);
      const s = surveys.start(parse([circle('A', 35.3), circle('B', 35.4)]));
      const t: LiveTarget = { kind: 'survey', id: s.id };
      vi.advanceTimersByTime(120_000);
      expect(buildProgress(t, jobs, surveys).runMs).toBe(120_000);
      // Area A finishes and area B starts; the survey clock keeps going.
      while (surveys.get(s.id)!.areas[1].jobId === undefined) { gates.splice(0).forEach((g) => g()); await tick(); }
      vi.advanceTimersByTime(30_000);
      expect(buildProgress(t, jobs, surveys).runMs).toBe(150_000);
      for (let i = 0; i < 50 && surveys.get(s.id)!.state === 'running'; i++) { gates.splice(0).forEach((g) => g()); await tick(); }
      expect(buildProgress(t, jobs, surveys)).toMatchObject({ state: 'done', runMs: null });
    });

    it('stops a survey clock on pause and restarts it on resume', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const h = held();
      const { jobs, surveys } = setup(h.run, 1);
      const s = surveys.start(parse([circle('A', 35.3), circle('B', 35.4)]));
      const t: LiveTarget = { kind: 'survey', id: s.id };
      vi.advanceTimersByTime(45_000);
      surveys.cancel(s.id);
      expect(buildProgress(t, jobs, surveys)).toMatchObject({ state: 'cancelled', runMs: null });
      vi.advanceTimersByTime(600_000);
      surveys.resume(s.id);
      vi.advanceTimersByTime(7_000);
      expect(buildProgress(t, jobs, surveys).runMs).toBe(7_000);
      h.release();
      await surveys.idle(s.id);
    });
  });

  it('resolveTarget prefers the running survey, then a running lone job, then the newest', async () => {
    const h = held();
    const { jobs, surveys } = setup(h.run, 1);
    // Nothing yet.
    expect(resolveTarget(undefined, jobs, surveys)).toBeNull();
    expect(resolveTarget('missing', jobs, surveys)).toBeNull();

    const lone1 = jobs.start({ west: -95, south: 35, east: -94.99, north: 35.01 }, { name: 'Lone one' });
    if ('error' in lone1) throw new Error(lone1.error);
    await tick();
    const survey = surveys.start(parse([circle('A', 35.3)]));
    await tick();
    const lone2 = jobs.start({ west: -95, south: 36, east: -94.99, north: 36.01 }, { name: 'Lone two' });
    if ('error' in lone2) throw new Error(lone2.error);

    // A running survey wins over running lone jobs, and its own area job is not a lone job.
    expect(resolveTarget(undefined, jobs, surveys)).toEqual({ kind: 'survey', id: survey.id });
    // An id picks a survey first, else a job.
    expect(resolveTarget(survey.id, jobs, surveys)).toEqual({ kind: 'survey', id: survey.id });
    expect(resolveTarget(lone1.data.id, jobs, surveys)).toEqual({ kind: 'job', id: lone1.data.id });

    // Stop the survey: the running lone job (the newer of the two) is next.
    surveys.cancel(survey.id);
    const next = resolveTarget(undefined, jobs, surveys) as LiveTarget;
    expect(next.kind).toBe('job');
    expect([lone1.data.id, lone2.data.id]).toContain(next.id);
    expect(next.id).not.toBe(survey.areas[0].jobId);

    // Everything finished: the newest of the survey and the lone jobs.
    h.release();
    await Promise.all([jobs.idle(lone1.data.id), jobs.idle(lone2.data.id), jobs.idle(survey.areas[0].jobId!)]);
    await tick();
    expect(resolveTarget(undefined, jobs, surveys)).toEqual({ kind: 'job', id: lone2.data.id });
    // A survey made later is the newest.
    await tick(20);
    const later = surveys.start(parse([circle('B', 35.5)], 'Later'));
    await surveys.idle(later.id);
    expect(resolveTarget(undefined, jobs, surveys)).toEqual({ kind: 'survey', id: later.id });
  });

  it('never picks an archived survey or job', async () => {
    const { jobs, surveys } = setup(quick());
    const s = surveys.start(parse([circle('A', 35.3)]));
    await surveys.idle(s.id);
    const lone = jobs.start({ west: -95, south: 35, east: -94.99, north: 35.01 }, { name: 'Lone' });
    if ('error' in lone) throw new Error(lone.error);
    await jobs.idle(lone.data.id);
    expect(surveys.archive(s.id)).toEqual({ data: true });
    expect(jobs.archive(lone.data.id)).toEqual({ data: true });
    expect(resolveTarget(undefined, jobs, surveys)).toBeNull();
    expect(resolveTarget(s.id, jobs, surveys)).toBeNull();
    expect(resolveTarget(lone.data.id, jobs, surveys)).toBeNull();
  });

  it('answers null for a target that is gone and never throws', () => {
    const { jobs, surveys } = setup(quick());
    expect(buildSnapshot({ kind: 'survey', id: 'nope' }, jobs, surveys)).toBeNull();
    expect(buildSnapshot({ kind: 'job', id: 'nope' }, jobs, surveys)).toBeNull();
    expect(buildProgress({ kind: 'job', id: 'nope' }, jobs, surveys)).toMatchObject({ done: 0, total: 0, areas: [] });
  });

  it('builds a 5,000-tile snapshot in under 500 ms', async () => {
    const h = held();
    const { jobs, surveys } = setup(h.run, 1);
    // About 5 tiles across and 1 down per area, up to the importer limits.
    const areas = Array.from({ length: MAX_AREAS }, (_, i) => ({
      name: `Strip ${i + 1}`,
      west: -97 + (i % 40) * 0.1, east: -97 + (i % 40) * 0.1 + 0.09,
      south: 34 + Math.floor(i / 40) * 0.02, north: 34 + Math.floor(i / 40) * 0.02 + 0.0152,
    }));
    const r = parseSurvey(JSON.stringify({ name: 'Big', areas }));
    if ('error' in r) throw new Error(r.error);
    expect(r.data.tiles).toBeGreaterThan(4000);
    expect(r.data.tiles).toBeLessThanOrEqual(MAX_SURVEY_TILES);
    const s = surveys.start(r.data);
    await tick();
    const t0 = performance.now();
    const snap = buildSnapshot({ kind: 'survey', id: s.id }, jobs, surveys)!;
    const ms = performance.now() - t0;
    expect(snap.tiles.length).toBe(r.data.tiles);
    expect(snap.tiles.filter((t) => t.state === 'waiting').length).toBeGreaterThan(r.data.tiles - 20);
    expect(snap.progress.areas).toHaveLength(MAX_AREAS);
    expect(ms).toBeLessThan(500);
    // Stop the survey and let its one held tile finish, so no job is left pending.
    surveys.cancel(s.id);
    h.release();
    await surveys.idle(s.id);
    await jobs.idle(s.areas[0].jobId!);
  });
});
