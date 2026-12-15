// @vitest-environment node
import { mkdtempSync, existsSync, readdirSync, mkdirSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner, type TileOutcome } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey, type ParsedSurvey } from '../../mcp/surveyFile';
import type { HuntTile } from '../../src/hunt/tiles';

const dir = () => mkdtempSync(join(tmpdir(), 'klidar-migrate-'));
// Made-up ground with no known site: small circles a few km apart, one tile each.
const file = (n: number): ParsedSurvey => {
  const r = parseSurvey(JSON.stringify({ name: 'Test survey', areas: Array.from({ length: n }, (_, i) => ({ name: `Spot ${i + 1}`, lat: 30.0 + i * 0.05, lng: -100.3, radius_m: 300 })) }));
  if ('error' in r) throw new Error(r.error);
  return r.data;
};
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function runner(opts: { hold?: boolean } = {}) {
  const state = { release: [] as (() => void)[] };
  const run: TileRunner = async (tile: HuntTile): Promise<TileOutcome> => {
    if (opts.hold) await new Promise<void>((r) => state.release.push(r)); else await tick();
    const lat = tile.core[3] - 300 / 111000, lng = tile.core[0] + 300 / (111000 * Math.cos((tile.core[3] * Math.PI) / 180));
    return { candidates: [{ lat, lng, outline: [[lng, lat]], score: 60, height_m: 1, diameter_m: 20, evidence: [], alt: 'Unknown' }], sources: ['S'] };
  };
  return Object.assign(run, { state });
}

/** Put a survey's area scans back where older builds kept them, then reopen the folder. */
function flatten(d: string, surveys: SurveyManager, jobs: JobManager, id: string, to: string[] = [], run: TileRunner = runner()) {
  mkdirSync(join(d, ...to), { recursive: true });
  for (const a of surveys.get(id)!.areas) if (a.jobId) renameSync(jobs.folder(a.jobId), join(d, ...to, a.jobId));
  const again = new JobManager(d, run, { concurrency: 1, retries: 0 });
  return { jobs: again, surveys: new SurveyManager(d, again, { areasAtOnce: 1 }) };
}

async function made(n = 3) {
  const d = dir();
  const jobs = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
  const surveys = new SurveyManager(d, jobs, { areasAtOnce: 1 });
  const s = surveys.start(file(n));
  await surveys.idle(s.id);
  return { d, jobs, surveys, id: s.id, ids: s.areas.map((a) => a.jobId!) };
}

describe('survey folder migration', () => {
  it('moves flat area scans into their survey', async () => {
    const m = await made();
    const f = flatten(m.d, m.surveys, m.jobs, m.id);
    for (const j of m.ids) expect(existsSync(join(m.d, j))).toBe(true);
    expect(f.surveys.migrate()).toEqual({ moved: 3, skipped: [] });
    const top = readdirSync(m.d);
    for (const j of m.ids) expect(top).not.toContain(j);
    for (const j of m.ids) expect(f.jobs.folder(j)).toBe(join(f.surveys.areasDir(m.id), j));
    expect(f.surveys.candidates(m.id)).toHaveLength(3);
    const j2 = new JobManager(m.d, runner(), { concurrency: 1, retries: 0 });
    const s2 = new SurveyManager(m.d, j2);
    for (const j of m.ids) expect(j2.folder(j)).toBe(join(s2.areasDir(m.id), j));
    expect(s2.candidates(m.id)).toHaveLength(3);
  });

  it("moves an archived survey's scans inside Archive", async () => {
    const m = await made();
    expect(m.surveys.archive(m.id)).toEqual({ data: true });
    const f = flatten(m.d, m.surveys, m.jobs, m.id, ['Archive']);
    expect(f.surveys.migrate()).toEqual({ moved: 3, skipped: [] });
    for (const j of m.ids) {
      expect(f.jobs.folder(j)).toBe(join(m.d, 'Archive', 'surveys', m.id, 'areas', j));
      expect(f.jobs.get(j)!.archived).toBe(true);
    }
  });

  it('brings an area scan out of Archive when its survey is live', async () => {
    const m = await made();
    const f = flatten(m.d, m.surveys, m.jobs, m.id, ['Archive']);
    for (const j of m.ids) expect(f.jobs.get(j)!.archived).toBe(true);
    expect(f.surveys.migrate()).toEqual({ moved: 3, skipped: [] });
    for (const j of m.ids) {
      expect(f.jobs.folder(j)).toBe(join(m.d, 'surveys', m.id, 'areas', j));
      expect(f.jobs.get(j)!.archived).toBeUndefined();
    }
  });

  it('does nothing the second time', async () => {
    const m = await made();
    const f = flatten(m.d, m.surveys, m.jobs, m.id);
    f.surveys.migrate();
    expect(f.surveys.migrate()).toEqual({ moved: 0, skipped: [] });
  });

  it('leaves a scan where it is when the destination exists', async () => {
    const m = await made();
    const f = flatten(m.d, m.surveys, m.jobs, m.id);
    const first = m.ids[0];
    mkdirSync(join(f.surveys.areasDir(m.id), first), { recursive: true });
    const r = f.surveys.migrate();
    expect(r.moved).toBe(2);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0].job).toBe(first);
    expect(r.skipped[0].reason).toMatch(/already there/);
    expect(f.jobs.folder(first)).toBe(join(m.d, first));
    expect(f.jobs.candidates(first)).toHaveLength(1);
  });

  it('leaves lone scans and other folders alone', async () => {
    const m = await made(1);
    const lone = m.jobs.start({ west: -100.32, south: 30.3, east: -100.31, north: 30.31 }, { name: 'Lone' });
    if ('error' in lone) throw new Error(lone.error);
    await m.jobs.idle(lone.data.id);
    mkdirSync(join(m.d, 'survey-files'));
    writeFileSync(join(m.d, 'survey-files', 'a.json'), '{}');
    const j2 = new JobManager(m.d, runner(), { concurrency: 1, retries: 0 });
    const s2 = new SurveyManager(m.d, j2);
    expect(s2.migrate()).toEqual({ moved: 0, skipped: [] });
    expect(existsSync(join(m.d, lone.data.id, 'job.json'))).toBe(true);
    expect(j2.folder(lone.data.id)).toBe(join(m.d, lone.data.id));
    expect(existsSync(join(m.d, 'survey-files', 'a.json'))).toBe(true);
  });

  it('a survey interrupted mid-run carries on after the move', async () => {
    const d = dir();
    const held = runner({ hold: true });
    const jobs = new JobManager(d, held, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs, { areasAtOnce: 1 });
    const s = surveys.start(file(3));
    await tick();
    expect(held.state.release).toHaveLength(1);
    // Stands in for a restart: the first area's scan is marked running on disk and nothing is working on it.
    const run2 = runner();
    const f = flatten(d, surveys, jobs, s.id, [], run2);
    expect(f.surveys.migrate()).toEqual({ moved: 1, skipped: [] });
    f.jobs.resumeInterrupted();
    f.surveys.resumeInterrupted();
    await f.surveys.idle(s.id);
    expect(f.surveys.get(s.id)!.state).toBe('done');
    expect(f.surveys.counts(s.id).done).toBe(3);
    for (const a of f.surveys.get(s.id)!.areas) expect(f.jobs.folder(a.jobId!)).toBe(join(f.surveys.areasDir(s.id), a.jobId!));
  });

  it('moves area scans an older build left at the top level later', async () => {
    const m = await made();
    const f = flatten(m.d, m.surveys, m.jobs, m.id);
    expect(f.surveys.migrate().moved).toBe(3);
    const g = flatten(m.d, f.surveys, f.jobs, m.id);
    expect(g.surveys.migrate()).toEqual({ moved: 3, skipped: [] });
  });

  it('a survey archived while one scan is still outside points every inside scan at the new place', async () => {
    const m = await made();
    const f = flatten(m.d, m.surveys, m.jobs, m.id);
    const [outside, ...inside] = m.ids;
    // Leave the first area outside: its place inside is taken. The rest move in.
    mkdirSync(join(f.surveys.areasDir(m.id), outside), { recursive: true });
    expect(f.surveys.migrate().moved).toBe(2);
    // Its folder goes missing, so archiving cannot bring it in either.
    rmSync(join(m.d, outside), { recursive: true });
    const r = f.surveys.archive(m.id);
    expect('error' in r && r.error).toMatch(/already there|could not be moved/);
    expect(f.surveys.get(m.id)!.archived).toBe(true);
    for (const j of inside) {
      expect(f.jobs.folder(j)).toBe(join(m.d, 'Archive', 'surveys', m.id, 'areas', j));
      expect(f.jobs.get(j)!.archived).toBe(true);
      expect(existsSync(join(f.jobs.folder(j), 'job.json'))).toBe(true);
    }
  });
});
