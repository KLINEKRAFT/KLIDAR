// @vitest-environment node
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner, type TileOutcome } from '../../mcp/jobs';
import type { HuntTile } from '../../src/hunt/tiles';

const AREA = { west: -81.7657, south: 29.1849, east: -81.7142, north: 29.2301 };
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
    const r = jobs.start(AREA, { name: 'Ocala test' });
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
    const jobs = new JobManager(dir(), run, { concurrency: 2, retries: 2, retryDelayMs: 0 });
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
