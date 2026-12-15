// @vitest-environment node
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner, type TileOutcome } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey, type ParsedSurvey } from '../../mcp/surveyFile';
import type { HuntTile } from '../../src/hunt/tiles';

const dir = () => mkdtempSync(join(tmpdir(), 'klidar-surveys-'));
// Small circles a few km apart: one tile each.
const file = (n: number): ParsedSurvey => {
  const r = parseSurvey(JSON.stringify({ name: 'Test survey', areas: Array.from({ length: n }, (_, i) => ({ name: `Spot ${i + 1}`, lat: 35.3 + i * 0.05, lng: -94.6, radius_m: 300 })) }));
  if ('error' in r) throw new Error(r.error);
  return r.data;
};
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** One candidate at each area's centre; score rises with latitude. Tracks how many tiles run at once. */
function runner(opts: { failLat?: number; hold?: boolean } = {}) {
  const state = { calls: 0, now: 0, most: 0, release: [] as (() => void)[] };
  const run: TileRunner = async (tile: HuntTile): Promise<TileOutcome> => {
    state.calls++; state.now++; state.most = Math.max(state.most, state.now);
    if (opts.hold) await new Promise<void>((r) => state.release.push(r)); else await tick();
    state.now--;
    // Each 300 m circle sits in the north-west corner of its one tile; put the candidate at the circle's centre.
    const lat = tile.core[3] - 300 / 111000, lng = tile.core[0] + 300 / (111000 * Math.cos((tile.core[3] * Math.PI) / 180));
    if (opts.failLat !== undefined && Math.abs(lat - opts.failLat) < 0.02) return { error: 'read-failed' };
    return { candidates: [{ lat, lng, outline: [[lng, lat]], score: Math.round(50 + (lat - 35.3) * 100), height_m: 1, diameter_m: 20, evidence: [], alt: 'Unknown' }], sources: ['S'] };
  };
  return Object.assign(run, { state });
}

describe('SurveyManager', () => {
  it('scans every area, never more than two at a time, and saves the survey', async () => {
    const d = dir();
    const run = runner();
    const jobs = new JobManager(d, run, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs, { areasAtOnce: 2 });
    const s = surveys.start(file(5));
    expect(s.name).toBe('Test survey');
    await surveys.idle(s.id);
    expect(surveys.get(s.id)!.state).toBe('done');
    expect(run.state.most).toBeLessThanOrEqual(2);
    const c = surveys.counts(s.id);
    expect(c).toMatchObject({ areas: 5, done: 5, running: 0, waiting: 0, failed: 0, noLidar: 0, tiles: c.tilesRead });
    expect(existsSync(join(surveys.folder(s.id), 'survey.json'))).toBe(true);
  });

  it('gives one ranked list across the areas, tagged with area, job and in-job rank', async () => {
    const d = dir();
    const jobs = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const s = surveys.start(file(3));
    await surveys.idle(s.id);
    const list = surveys.candidates(s.id);
    expect(list.map((c) => c.area)).toEqual(['Spot 3', 'Spot 2', 'Spot 1']);
    expect(list.map((c) => c.overall)).toEqual(list.map((_, i) => i + 1));
    for (let i = 1; i < list.length; i++) expect(list[i - 1].score).toBeGreaterThanOrEqual(list[i].score);
    for (const c of list) {
      expect(c.area).toMatch(/^Spot \d$/);
      expect(jobs.get(c.jobId)).toBeDefined();
      expect(c.rank).toBeGreaterThanOrEqual(1);
    }
  });

  it('counts an area whose tiles cannot be read as failed and still finishes', async () => {
    const d = dir();
    const jobs = new JobManager(d, runner({ failLat: 35.35 }), { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const s = surveys.start(file(3));
    await surveys.idle(s.id);
    expect(surveys.get(s.id)!.state).toBe('done');
    expect(surveys.counts(s.id)).toMatchObject({ areas: 3, done: 2, failed: 1 });
  });

  it('carries on after a restart without scanning finished areas again', async () => {
    const d = dir();
    const first = runner({ hold: true });
    const jobs1 = new JobManager(d, first, { concurrency: 1, retries: 0 });
    const surveys1 = new SurveyManager(d, jobs1, { areasAtOnce: 1 });
    const s = surveys1.start(file(3));
    await tick();
    // Finish the first area only, then "quit" with the second mid-scan.
    first.state.release.shift()!();
    await tick(30);
    expect(surveys1.counts(s.id)).toMatchObject({ done: 1, running: 1, waiting: 1 });

    const second = runner();
    const jobs2 = new JobManager(d, second, { concurrency: 1, retries: 0 });
    jobs2.resumeInterrupted();
    const surveys2 = new SurveyManager(d, jobs2, { areasAtOnce: 1 });
    expect(surveys2.resumeInterrupted()).toEqual([s.id]);
    await surveys2.idle(s.id);
    expect(surveys2.get(s.id)!.state).toBe('done');
    expect(surveys2.counts(s.id)).toMatchObject({ areas: 3, done: 3 });
    // Only the two unfinished areas were scanned by the new process.
    expect(second.state.calls).toBe(2);
  });

  it('cancel starts no more areas; resume carries on with the rest', async () => {
    const d = dir();
    const run = runner({ hold: true });
    const jobs = new JobManager(d, run, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs, { areasAtOnce: 1 });
    const s = surveys.start(file(3));
    await tick();
    expect(surveys.cancel(s.id)).toBe(true);
    // The area in hand finishes its tile before it stops; the rest never start.
    expect(surveys.counts(s.id)).toMatchObject({ running: 1, stopped: 0, waiting: 2 });
    run.state.release.shift()!();
    await surveys.idle(s.id);
    await tick(20);
    expect(surveys.get(s.id)!.state).toBe('cancelled');
    expect(run.state.calls).toBe(1);
    expect(surveys.counts(s.id)).toMatchObject({ running: 0, stopped: 1, waiting: 2 });

    expect(surveys.resume(s.id)).toBe(true);
    for (let i = 0; i < 40 && surveys.get(s.id)!.state === 'running'; i++) { run.state.release.shift()?.(); await tick(); }
    expect(surveys.get(s.id)!.state).toBe('done');
    expect(surveys.counts(s.id)).toMatchObject({ areas: 3, done: 3 });
    expect(surveys.cancel('nope')).toBe(false);
  });

  it('archives, restores and removes a survey together with its area scans', async () => {
    const d = dir();
    const jobs = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const s = surveys.start(file(2));
    expect(surveys.archive(s.id)).toHaveProperty('error');   // still running
    await surveys.idle(s.id);
    const ids = surveys.get(s.id)!.areas.map((a) => a.jobId!);
    expect(surveys.owner(ids[0])!.id).toBe(s.id);
    expect(surveys.archive(s.id)).toEqual({ data: true });
    expect(existsSync(join(d, 'Archive', 'surveys', s.id, 'survey.json'))).toBe(true);
    for (const id of ids) expect(existsSync(join(d, 'Archive', 'surveys', s.id, 'areas', id, 'job.json'))).toBe(true);
    expect(surveys.list()).toHaveLength(0);
    expect(surveys.list(true)).toHaveLength(1);

    const jobs2 = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
    const surveys2 = new SurveyManager(d, jobs2);
    expect(surveys2.get(s.id)!.archived).toBe(true);
    expect(surveys2.counts(s.id)).toMatchObject({ areas: 2, done: 2 });
    expect(surveys2.unarchive(s.id)).toEqual({ data: true });
    expect(existsSync(join(d, 'surveys', s.id, 'survey.json'))).toBe(true);
    expect(jobs2.list().map((j) => j.id)).toEqual(expect.arrayContaining(ids));

    expect(surveys2.remove(s.id)).toEqual({ data: true });
    expect(surveys2.get(s.id)).toBeUndefined();
    for (const id of ids) expect(jobs2.get(id)).toBeUndefined();
    expect(existsSync(join(d, 'surveys', s.id))).toBe(false);
  });

  it('makes each area scan inside the survey folder', async () => {
    const d = dir();
    const jobs = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const s = surveys.start(file(3));
    await surveys.idle(s.id);
    for (const a of surveys.get(s.id)!.areas) expect(jobs.folder(a.jobId!)).toBe(join(surveys.areasDir(s.id), a.jobId!));
    expect(readdirSync(d)).toEqual(['surveys']);
  });

  it('archives a survey as one folder and reads it back after a restart', async () => {
    const d = dir();
    const jobs = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const s = surveys.start(file(3));
    await surveys.idle(s.id);
    const ids = surveys.get(s.id)!.areas.map((a) => a.jobId!);
    expect(surveys.archive(s.id)).toEqual({ data: true });
    expect(existsSync(join(d, 'surveys', s.id))).toBe(false);
    for (const id of ids) expect(existsSync(join(d, 'Archive', 'surveys', s.id, 'areas', id, 'job.json'))).toBe(true);

    const jobs2 = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
    const surveys2 = new SurveyManager(d, jobs2);
    expect(surveys2.get(s.id)!.archived).toBe(true);
    for (const id of ids) expect(jobs2.get(id)!.archived).toBe(true);
    expect(surveys2.candidates(s.id)).toHaveLength(3);

    expect(surveys2.unarchive(s.id)).toEqual({ data: true });
    expect(existsSync(join(d, 'Archive', 'surveys', s.id))).toBe(false);
    for (const id of ids) {
      expect(existsSync(join(d, 'surveys', s.id, 'areas', id, 'job.json'))).toBe(true);
      expect(jobs2.get(id)!.archived).toBeUndefined();
    }
    expect(surveys2.get(s.id)!.archived).toBeUndefined();
    const jobs3 = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
    for (const id of ids) expect(jobs3.get(id)!.archived).toBeUndefined();
  });

  it('removes a survey and leaves nothing behind', async () => {
    const d = dir();
    const jobs = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const s = surveys.start(file(2));
    await surveys.idle(s.id);
    expect(surveys.remove(s.id)).toEqual({ data: true });
    expect(existsSync(join(d, 'surveys', s.id))).toBe(false);
    expect(jobs.list(true)).toEqual([]);
  });

  it('archives and resumes a survey stopped before every area started', async () => {
    const d = dir();
    const run = runner({ hold: true });
    const jobs = new JobManager(d, run, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs, { areasAtOnce: 1 });
    const s = surveys.start(file(3));
    await tick();
    surveys.cancel(s.id);
    for (const r of run.state.release.splice(0)) r();
    await surveys.idle(s.id);
    for (const a of surveys.get(s.id)!.areas) if (a.jobId) await jobs.idle(a.jobId);
    expect(surveys.get(s.id)!.areas.filter((a) => !a.jobId).length).toBeGreaterThan(0);
    expect(surveys.archive(s.id)).toEqual({ data: true });
    expect(surveys.unarchive(s.id)).toEqual({ data: true });
    expect(surveys.resume(s.id)).toBe(true);
    while (surveys.get(s.id)!.state === 'running') { for (const r of run.state.release.splice(0)) r(); await tick(); }
    expect(surveys.get(s.id)!.state).toBe('done');
    expect(surveys.counts(s.id).done).toBe(3);
    for (const a of surveys.get(s.id)!.areas) expect(jobs.folder(a.jobId!)).toBe(join(surveys.areasDir(s.id), a.jobId!));
  });
  it('never gives a survey and a scan the same id, whichever starts first in the same minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-02T03:04:05Z'));
    try {
      const d = dir();
      const jobs = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
      const surveys = new SurveyManager(d, jobs);
      const one = (name: string) => {
        const r = parseSurvey(JSON.stringify({ name, areas: [{ name, lat: 30.0, lng: -100.0, radius_m: 300 }] }));
        if ('error' in r) throw new Error(r.error);
        return r.data;
      };
      // A survey "Bend" whose one area is also "Bend": the area scan starts in the same minute.
      const s = surveys.start(one('Bend'));
      const area = surveys.get(s.id)!.areas[0].jobId!;
      expect(area).toBeDefined();
      expect(area).not.toBe(s.id);
      expect(surveys.get(area)).toBeUndefined();
      // A lone scan of the same name in the same minute.
      const lone = jobs.start({ west: -100.05, south: 30.5, east: -100.0, north: 30.55 }, { name: 'Bend' });
      if ('error' in lone) throw new Error(lone.error);
      expect([s.id, area]).not.toContain(lone.data.id);
      // A survey started after a lone scan "Field" took the plain id.
      const first = jobs.start({ west: -100.05, south: 31.0, east: -100.0, north: 31.05 }, { name: 'Field' });
      if ('error' in first) throw new Error(first.error);
      const later = surveys.start(one('Field'));
      expect(later.id).not.toBe(first.data.id);
      expect(jobs.get(later.id)).toBeUndefined();
      await surveys.idle(s.id);
      await surveys.idle(later.id);
      await jobs.idle(lone.data.id);
      await jobs.idle(first.data.id);
    } finally {
      vi.useRealTimers();
    }
  });
});
