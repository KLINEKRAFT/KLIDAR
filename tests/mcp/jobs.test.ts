// @vitest-environment node
import { mkdtempSync, readFileSync, existsSync, mkdirSync, renameSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner, type TileOutcome, type TileEvent } from '../../mcp/jobs';
import type { HuntTile } from '../../src/hunt/tiles';

// Made-up ground: a small box with no known site in it.
const AREA = { west: -100.05, south: 30.0, east: -100.0, north: 30.045 };
const centre = (t: HuntTile): [number, number] => [(t.core[0] + t.core[2]) / 2, (t.core[1] + t.core[3]) / 2];

/** One candidate in the middle of every tile, scored by tile index. */
const fakeRunner = (fails: Set<number> = new Set()): TileRunner & { calls: number[] } => {
  const calls: number[] = [];
  const run = Object.assign(async (tile: HuntTile): Promise<TileOutcome> => {
    calls.push(tile.idx);
    if (fails.has(tile.idx)) return { error: 'read-failed' };
    const [lng, lat] = centre(tile);
    return {
      candidates: [{ lat, lng, outline: [[lng, lat]], score: 50 + tile.idx, height_m: 0.8, diameter_m: 20, evidence: ['Round rise'], alt: 'Unknown' }],
      sources: ['FL_Test_2018'],
    };
  }, { calls });
  return run;
};

const dir = () => mkdtempSync(join(tmpdir(), 'klidar-jobs-'));

describe('JobManager', () => {
  it('scans every tile of an area, ranks candidates by score and saves them', async () => {
    const d = dir();
    const jobs = new JobManager(d, fakeRunner(), { concurrency: 3, retries: 0 });
    const r = jobs.start(AREA, { name: 'Demo test' });
    if ('error' in r) throw new Error(r.error);
    expect(r.data.tiles).toBe(9);
    await jobs.idle(r.data.id);
    const job = jobs.get(r.data.id)!;
    expect(job.state).toBe('done');
    expect(job.done).toHaveLength(9);
    expect(job.sources).toEqual(['FL_Test_2018']);
    const c = jobs.candidates(r.data.id);
    expect(c).toHaveLength(9);
    expect(c[0].rank).toBe(1);
    expect(c[0].score).toBe(58);
    expect(c.map((x) => x.score)).toEqual([...c.map((x) => x.score)].sort((a, b) => b - a));
    expect(existsSync(join(d, r.data.id, 'job.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(d, r.data.id, 'candidates.json'), 'utf8'))).toHaveLength(9);
  });

  it('saves candidates.json best first and numbered, in the same order as candidates(), ties broken by position', async () => {
    const d = dir();
    const level: TileRunner = async (tile) => {
      const [lng, lat] = centre(tile);
      const row = { outline: [] as [number, number][], height_m: 1, diameter_m: 15, evidence: [], alt: 'Unknown' };
      // Every tile gives two rises of the same score, so the order rests on the tie-break alone.
      return { candidates: [{ ...row, lat, lng, score: 70 }, { ...row, lat, lng: lng + 0.001, score: 70 }], sources: [] };
    };
    const jobs = new JobManager(d, level, { concurrency: 3, retries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const saved = JSON.parse(readFileSync(join(d, r.data.id, 'candidates.json'), 'utf8')) as { rank: number; lat: number; lng: number }[];
    expect(saved.map((c) => c.rank)).toEqual(saved.map((_, i) => i + 1));
    expect(saved.map((c) => [c.lat, c.lng])).toEqual(jobs.candidates(r.data.id).map((c) => [c.lat, c.lng]));
    for (let i = 1; i < saved.length; i++) {
      const [a, b] = [saved[i - 1], saved[i]];
      expect(a.lat > b.lat || (a.lat === b.lat && a.lng < b.lng)).toBe(true);
    }
  });

  it('counts candidates, all or at a minimum score, without ranking them', async () => {
    const jobs = new JobManager(dir(), fakeRunner(), { concurrency: 3, retries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const scores = jobs.candidates(r.data.id).map((c) => c.score);
    expect(jobs.countCandidates(r.data.id)).toBe(scores.length);
    for (const min of [0, 50, 55, 58, 59]) expect(jobs.countCandidates(r.data.id, min), String(min)).toBe(scores.filter((s) => s >= min).length);
    expect(jobs.countCandidates('missing')).toBe(0);
  });

  it('keeps only candidates inside the area asked for', async () => {
    const outside: TileRunner = async (tile) => {
      const [lng, lat] = centre(tile);
      const row = { outline: [] as [number, number][], score: 70, height_m: 1, diameter_m: 15, evidence: [], alt: 'Unknown' };
      return { candidates: [{ ...row, lat, lng }, { ...row, lat: AREA.south - 0.002, lng }], sources: [] };
    };
    const jobs = new JobManager(dir(), outside, { retries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    expect(jobs.candidates(r.data.id).every((c) => c.lat >= AREA.south)).toBe(true);
    expect(jobs.candidates(r.data.id)).toHaveLength(9);
  });

  it('refuses areas that are too big or not a box', () => {
    const jobs = new JobManager(dir(), fakeRunner());
    expect(jobs.start({ west: -100, south: 30, east: -98, north: 32 })).toEqual({ error: expect.stringMatching(/km2/) });
    expect(jobs.start({ west: -81, south: 29.2, east: -81.1, north: 29.3 })).toEqual({ error: expect.stringMatching(/west/) });
  });

  it('retries a failed tile, then records it as failed', async () => {
    const run = fakeRunner(new Set([4]));
    const jobs = new JobManager(dir(), run, { concurrency: 2, retries: 2, retryDelayMs: 0, lateRetries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    expect(run.calls.filter((i) => i === 4)).toHaveLength(3);
    const job = jobs.get(r.data.id)!;
    expect(job.failed).toEqual([{ idx: 4, error: 'read-failed' }]);
    expect(job.state).toBe('done');
    // Resuming a finished scan tries only the tile that failed.
    const before = run.calls.length;
    expect(jobs.resume(r.data.id)).toEqual({ data: true });
    await jobs.idle(r.data.id);
    expect(run.calls.slice(before)).toEqual([4, 4, 4]);
  });

  it('tries tiles that failed once more after the rest, so an outage of a few minutes does not leave holes', async () => {
    let left = 3;
    const inner = fakeRunner();
    const flaky: TileRunner = async (tile, o) => (tile.idx === 4 && left-- > 0 ? { error: 'read-failed' } : inner(tile, o));
    const lines: string[] = [];
    const jobs = new JobManager(dir(), flaky, { concurrency: 2, retries: 2, retryDelayMs: 0, lateRetries: 1, lateRetryDelayMs: 0, log: (l) => lines.push(l) });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const job = jobs.get(r.data.id)!;
    expect(job.failed).toEqual([]);
    expect([...job.done].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(jobs.candidates(r.data.id)).toHaveLength(9);
    expect(lines.some((l) => /trying 1 unread tile again/.test(l))).toBe(true);
  });

  it('records a tile that still fails on the late pass as unread, once', async () => {
    const run = fakeRunner(new Set([4]));
    const jobs = new JobManager(dir(), run, { concurrency: 2, retries: 1, retryDelayMs: 0, lateRetries: 1, lateRetryDelayMs: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    expect(run.calls.filter((i) => i === 4)).toHaveLength(4);
    expect(jobs.get(r.data.id)!.failed).toEqual([{ idx: 4, error: 'read-failed' }]);
  });

  it('stops at once when cancelled during the wait before the late pass, and keeps the tile unread', async () => {
    const run = fakeRunner(new Set([4]));
    let waiting!: () => void;
    const reached = new Promise<void>((r) => { waiting = r; });
    const jobs = new JobManager(dir(), run, { concurrency: 2, retries: 1, retryDelayMs: 0, lateRetries: 1, lateRetryDelayMs: 60_000, log: (l) => { if (/again/.test(l)) waiting(); } });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await reached;
    const t0 = Date.now();
    expect(jobs.cancel(r.data.id)).toEqual({ data: true });
    await jobs.idle(r.data.id);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(run.calls.filter((i) => i === 4)).toHaveLength(2);
    expect(jobs.get(r.data.id)!.failed).toEqual([{ idx: 4, error: 'read-failed' }]);
  });

  it('picks up an unfinished job after a restart without scanning done tiles again', async () => {
    const d = dir();
    const first = new JobManager(d, fakeRunner(), { concurrency: 1, retries: 0 });
    const r = first.start(AREA);
    if ('error' in r) throw new Error(r.error);
    first.cancel(r.data.id);
    await first.idle(r.data.id);
    const job = first.get(r.data.id)!;
    expect(job.state).toBe('cancelled');
    const doneBefore = job.done.length;
    expect(doneBefore).toBeLessThan(9);

    const run = fakeRunner();
    const second = new JobManager(d, run, { concurrency: 2, retries: 0 });
    expect(second.list().map((j) => j.id)).toContain(r.data.id);
    expect(second.resume(r.data.id)).toEqual({ data: true });
    await second.idle(r.data.id);
    expect(run.calls).toHaveLength(9 - doneBefore);
    expect(second.get(r.data.id)!.state).toBe('done');
    expect(second.candidates(r.data.id)).toHaveLength(9);
  });

  it('estimates time from the tile count', () => {
    const jobs = new JobManager(dir(), fakeRunner(), { concurrency: 3 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    expect(r.data.estimateMin).toBeGreaterThan(0);
  });
});

describe('JobManager with an outline', () => {
  // A thin triangle in the north-west corner of AREA.
  const ring: [number, number][] = [[AREA.west, AREA.north], [AREA.west + 0.012, AREA.north], [AREA.west, AREA.north - 0.012]];

  it('scans only the tiles the outline touches and keeps only what lies inside it', async () => {
    const run = fakeRunner();
    const jobs = new JobManager(dir(), run, { concurrency: 2, retries: 0 });
    const r = jobs.start(AREA, { name: 'Outline', ring });
    if ('error' in r) throw new Error(r.error);
    expect(r.data.tiles).toBeLessThan(9);
    expect(r.data.tiles).toBeGreaterThan(0);
    await jobs.idle(r.data.id);
    expect(run.calls).toHaveLength(r.data.tiles);
    // The fake puts one candidate at each tile centre; the first tile's centre is outside this thin triangle.
    const { inPolygon } = await import('../../src/hunt/tiles');
    for (const c of jobs.candidates(r.data.id)) expect(inPolygon(c.lng, c.lat, ring)).toBe(true);
    expect(jobs.get(r.data.id)!.ring).toEqual(ring);
  });

  it('counts tiles with no lidar and tells listeners when a job stops', async () => {
    const run: TileRunner = async (tile) => (tile.idx % 2 ? { error: 'no-tiles' } : { candidates: [], sources: ['S'] });
    const jobs = new JobManager(dir(), run, { concurrency: 3, retries: 0 });
    const stopped: string[] = [];
    jobs.onStop((id) => stopped.push(id));
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    expect(jobs.get(r.data.id)!.noLidar).toBe(4);
    expect(jobs.get(r.data.id)!.done).toHaveLength(9);
    expect(stopped).toEqual([r.data.id]);
  });

  it('records which look-alike checks a tile went without', async () => {
    const run: TileRunner = async (tile) => ({ candidates: [], sources: ['S'], skipped: tile.idx === 0 ? ['roads', 'wells'] : tile.idx === 1 ? ['roads'] : [] });
    const jobs = new JobManager(dir(), run, { concurrency: 3, retries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    expect(jobs.get(r.data.id)!.skipped).toEqual({ roads: 2, wells: 1 });
  });

  it('archives a finished job into Archive, finds it again after a restart, and restores it', async () => {
    const d = dir();
    const jobs = new JobManager(d, fakeRunner(), { concurrency: 3, retries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    const id = r.data.id;
    expect(jobs.archive(id)).toHaveProperty('error');   // still running
    await jobs.idle(id);
    expect(jobs.archive(id)).toEqual({ data: true });
    expect(existsSync(join(d, id))).toBe(false);
    expect(existsSync(join(d, 'Archive', id, 'job.json'))).toBe(true);
    expect(jobs.folder(id)).toBe(join(d, 'Archive', id));
    expect(jobs.list().map((j) => j.id)).not.toContain(id);
    expect(jobs.list(true).map((j) => j.id)).toContain(id);

    const again = new JobManager(d, fakeRunner(), { concurrency: 1, retries: 0 });
    expect(again.get(id)!.archived).toBe(true);
    expect(again.candidates(id)).toHaveLength(9);
    expect(again.resumeInterrupted()).toEqual([]);
    expect(again.unarchive(id)).toEqual({ data: true });
    expect(existsSync(join(d, id, 'job.json'))).toBe(true);
    expect(again.list().map((j) => j.id)).toContain(id);
    expect(again.archive('nope')).toHaveProperty('error');
  });

  it('removes a finished job for good, never a running one', async () => {
    const d = dir();
    const jobs = new JobManager(d, fakeRunner(), { concurrency: 3, retries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    expect(jobs.remove(r.data.id)).toHaveProperty('error');
    await jobs.idle(r.data.id);
    expect(jobs.remove(r.data.id)).toEqual({ data: true });
    expect(existsSync(join(d, r.data.id))).toBe(false);
    expect(jobs.get(r.data.id)).toBeUndefined();
  });
});

describe('tile events', () => {
  // A box well under one tile across: exactly one tile.
  const SMALL = { west: -100.03, south: 30.02, east: -100.025, north: 30.025 };
  const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };

  it('emits start then finish for each tile', async () => {
    const g = gate();
    const lng = (SMALL.west + SMALL.east) / 2, lat = (SMALL.south + SMALL.north) / 2;
    const held: TileRunner = async () => {
      await g.p;
      return { candidates: [{ lat, lng, outline: [[lng, lat]], score: 50, height_m: 0.8, diameter_m: 20, evidence: ['Round rise'], alt: 'Unknown' }], sources: ['FL_Test_2018'] };
    };
    const jobs = new JobManager(dir(), held, { concurrency: 1, retries: 0 });
    const events: TileEvent[] = [];
    jobs.onTile((e) => events.push(e));
    const r = jobs.start(SMALL);
    if ('error' in r) throw new Error(r.error);
    const id = r.data.id;
    expect(r.data.tiles).toBe(1);
    expect(events).toEqual([{ kind: 'start', job: id, idx: 0 }]);
    g.open();
    await jobs.idle(id);
    expect(events).toEqual([
      { kind: 'start', job: id, idx: 0 },
      { kind: 'finish', job: id, idx: 0, result: 'done', candidates: [expect.objectContaining({ tile: 0, score: 50 })] },
    ]);
    expect((events[1] as Extract<TileEvent, { kind: 'finish' }>).candidates).toHaveLength(1);
  });

  it('reports no-lidar and unread', async () => {
    const events: TileEvent[] = [];
    const none = new JobManager(dir(), async () => ({ error: 'no-tiles' }), { retries: 0 });
    none.onTile((e) => events.push(e));
    const a = none.start(SMALL);
    if ('error' in a) throw new Error(a.error);
    await none.idle(a.data.id);
    const bad = new JobManager(dir(), async () => ({ error: 'boom' }), { retries: 0 });
    bad.onTile((e) => events.push(e));
    const b = bad.start(SMALL);
    if ('error' in b) throw new Error(b.error);
    await bad.idle(b.data.id);
    const finishes = events.filter((e) => e.kind === 'finish');
    expect(finishes).toEqual([
      { kind: 'finish', job: a.data.id, idx: 0, result: 'no-lidar', candidates: [] },
      { kind: 'finish', job: b.data.id, idx: 0, result: 'unread', candidates: [] },
    ]);
  });

  it('hasOverview is true only for tiles whose overview was saved', async () => {
    const withView: TileRunner = async (tile) => (tile.idx === 0
      ? { candidates: [], sources: ['S'], overview: { gray: new Uint8Array(4), w: 2, h: 2, factor: 2, win: { x0: 0, y0: 0, w: 2, h: 2, zone: 15 } } }
      : { candidates: [], sources: ['S'] });
    const jobs = new JobManager(dir(), withView, { retries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    expect(jobs.hasOverview(r.data.id, 0)).toBe(true);
    expect(jobs.hasOverview(r.data.id, 1)).toBe(false);
    expect(jobs.hasOverview('no-such-job', 0)).toBe(false);
  });

  it('inFlight lists tiles being scanned', async () => {
    const g = gate();
    const base = fakeRunner();
    const held: TileRunner = async (tile, o) => { await g.p; return base(tile, o); };
    const jobs = new JobManager(dir(), held, { concurrency: 2, retries: 0 });
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    expect(jobs.inFlight(r.data.id)).toEqual([0, 1]);
    expect(jobs.inFlight('nope')).toEqual([]);
    g.open();
    await jobs.idle(r.data.id);
    expect(jobs.inFlight(r.data.id)).toEqual([]);
  });

  it('a throwing listener does not stop the scan', async () => {
    const jobs = new JobManager(dir(), fakeRunner(), { concurrency: 3, retries: 0 });
    const seen: TileEvent[] = [];
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    jobs.onTile(() => { throw new Error('listener broke'); });
    jobs.onTile((e) => seen.push(e));
    const r = jobs.start(AREA);
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    expect(jobs.get(r.data.id)!.state).toBe('done');
    expect(jobs.get(r.data.id)!.done).toHaveLength(9);
    expect(seen).toHaveLength(18);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('job homes', () => {
  const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };
  const make = async (d: string, home?: string, name = 'In survey') => {
    const jobs = new JobManager(d, fakeRunner(), { concurrency: 3, retries: 0 });
    const r = jobs.start(AREA, { name, ...(home ? { home } : {}) });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    return { jobs, id: r.data.id };
  };
  const again = (d: string) => new JobManager(d, fakeRunner(), { concurrency: 3, retries: 0 });

  it('makes a job in the home it is given', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { jobs, id } = await make(d, home);
    expect(existsSync(join(home, id, 'job.json'))).toBe(true);
    expect(existsSync(join(d, id))).toBe(false);
    expect(jobs.folder(id)).toBe(join(home, id));
    expect(existsSync(join(home, id, 'candidates.json'))).toBe(true);
  });

  it("finds a job in a survey's areas folder after a restart", async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { id } = await make(d, home);
    const j2 = again(d);
    expect(j2.get(id)).toBeDefined();
    expect(j2.candidates(id)).toHaveLength(9);
    expect(j2.get(id)!.archived).toBeUndefined();
    expect(j2.folder(id)).toBe(join(home, id));
  });

  it('reads a job under Archive/surveys as archived', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { id } = await make(d, home);
    mkdirSync(join(d, 'Archive', 'surveys'), { recursive: true });
    renameSync(join(d, 'surveys', 's1'), join(d, 'Archive', 'surveys', 's1'));
    const j2 = again(d);
    expect(j2.get(id)!.archived).toBe(true);
    expect(j2.folder(id)).toBe(join(d, 'Archive', 'surveys', 's1', 'areas', id));
    expect(j2.resumeInterrupted()).toEqual([]);
  });

  it('two scans of the same name in different homes get different ids', () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const jobs = new JobManager(d, fakeRunner(), { concurrency: 1, retries: 0 });
    const a = jobs.start(AREA, { name: 'Same', home });
    const b = jobs.start(AREA, { name: 'Same' });
    if ('error' in a || 'error' in b) throw new Error('start failed');
    expect(a.data.id).not.toBe(b.data.id);
  });

  it('rehome moves a stopped job', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { jobs, id } = await make(d, undefined, 'Lone');
    expect(jobs.rehome(id, home, false)).toEqual({ data: true });
    expect(existsSync(join(home, id, 'job.json'))).toBe(true);
    expect(existsSync(join(d, id))).toBe(false);
    expect(again(d).candidates(id)).toHaveLength(9);
  });

  it('rehome refuses a running job and an occupied destination', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const g = gate();
    const base = fakeRunner();
    const held: TileRunner = async (t, o) => { await g.p; return base(t, o); };
    const jobs = new JobManager(d, held, { concurrency: 3, retries: 0 });
    const r = jobs.start(AREA, { name: 'Held' });
    if ('error' in r) throw new Error(r.error);
    const id = r.data.id;
    const busy = jobs.rehome(id, home, false);
    expect('error' in busy && busy.error).toMatch(/still running/);
    g.open();
    await jobs.idle(id);
    mkdirSync(join(home, id), { recursive: true });
    const taken = jobs.rehome(id, home, false);
    expect('error' in taken && taken.error).toMatch(/already there/);
    expect(jobs.folder(id)).toBe(join(d, id));
    expect(again(d).candidates(id)).toHaveLength(9);
  });

  it('relocated records a folder that moved with its parent', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { jobs, id } = await make(d, home);
    mkdirSync(join(d, 'Archive', 'surveys'), { recursive: true });
    renameSync(join(d, 'surveys', 's1'), join(d, 'Archive', 'surveys', 's1'));
    const to = join(d, 'Archive', 'surveys', 's1', 'areas');
    jobs.relocated(id, to, true);
    expect(jobs.folder(id)).toBe(join(to, id));
    expect(jobs.get(id)!.archived).toBe(true);
    expect(JSON.parse(readFileSync(join(to, id, 'job.json'), 'utf8')).archived).toBe(true);
  });

  it('archive and unarchive refuse a job that lives in a survey', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { jobs, id } = await make(d, home);
    const a = jobs.archive(id);
    expect('error' in a && a.error).toMatch(/one area of a survey/);
    const u = jobs.unarchive(id);
    expect('error' in u && u.error).toMatch(/one area of a survey/);
    expect(existsSync(join(home, id, 'job.json'))).toBe(true);
  });

  it('uses the copy inside the survey when an id lies in two places', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { id } = await make(d, home);
    cpSync(join(home, id), join(d, id), { recursive: true });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const j2 = again(d);
    expect(j2.folder(id)).toBe(join(home, id));
    expect(err.mock.calls.some((c) => String(c[0]).includes(join(d, id)))).toBe(true);
    err.mockRestore();
    expect(existsSync(join(home, id))).toBe(true);
    expect(existsSync(join(d, id))).toBe(true);
  });

  it('skips stray files', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { id } = await make(d, home);
    writeFileSync(join(d, '.DS_Store'), 'x');
    writeFileSync(join(d, 'surveys', '.DS_Store'), 'x');
    writeFileSync(join(d, 'surveys', 's1', 'notes.zip'), 'x');
    writeFileSync(join(home, '.DS_Store'), 'x');
    mkdirSync(join(d, 'Archive', 'surveys'), { recursive: true });
    writeFileSync(join(d, 'Archive', '.DS_Store'), 'x');
    writeFileSync(join(d, 'Archive', 'surveys', '.DS_Store'), 'x');
    const j2 = again(d);
    expect(j2.get(id)).toBeDefined();
  });

  it('loads an area folder whose survey.json is missing', async () => {
    const d = dir(), home = join(d, 'surveys', 's1', 'areas');
    const { id } = await make(d, home);
    expect(existsSync(join(d, 'surveys', 's1', 'survey.json'))).toBe(false);
    expect(again(d).list().map((j) => j.id)).toContain(id);
  });
});

describe('JobManager log', () => {
  it('says when a scan starts and finishes, and which tiles could not be read', async () => {
    const lines: string[] = [];
    const jobs = new JobManager(dir(), fakeRunner(new Set([2])), { concurrency: 3, retries: 0, log: (l) => lines.push(l) });
    const r = jobs.start(AREA, { name: 'Demo test' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const id = r.data.id;
    expect(lines[0]).toBe(`klidar: scan ${id} started, 9 of 9 tiles to read`);
    expect(lines).toContain(`klidar: scan ${id} tile 2 unread: read-failed`);
    expect(lines.at(-1)).toMatch(new RegExp(`^klidar: scan ${id} finished: 8 of 9 tiles read, 1 unread, in \\d+ s$`));
  });

  it('a scan that finishes no tile for a while says so, with the tiles still out', async () => {
    vi.useFakeTimers();
    try {
      const lines: string[] = [];
      let release: () => void = () => {};
      const hang: TileRunner = (t) => (t.idx === 0 ? new Promise<TileOutcome>((res) => { release = () => res({ error: 'timeout' }); }) : new Promise<TileOutcome>(() => {}));
      const jobs = new JobManager(dir(), hang, { concurrency: 2, retries: 0, stallMs: 60_000, log: (l) => lines.push(l) });
      const r = jobs.start(AREA);
      if ('error' in r) throw new Error(r.error);
      await vi.advanceTimersByTimeAsync(59_000);
      expect(lines.some((l) => l.includes('no tile'))).toBe(false);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(lines.filter((l) => l.includes('no tile'))).toEqual([`klidar: scan ${r.data.id} has finished no tile for 1 min; tiles out: 0, 1`]);
      // Not one a check: the next comes a full minute later, still counting from the last tile.
      await vi.advanceTimersByTimeAsync(29_000);
      expect(lines.filter((l) => l.includes('no tile'))).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(lines.filter((l) => l.includes('no tile')).at(-1)).toBe(`klidar: scan ${r.data.id} has finished no tile for 2 min; tiles out: 0, 1`);
      release();
      await vi.advanceTimersByTimeAsync(1);
      expect(lines.some((l) => l.includes('tile 0 unread: timeout'))).toBe(true);
      jobs.cancel(r.data.id);
    } finally { vi.useRealTimers(); }
  });
});
