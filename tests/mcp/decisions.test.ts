// @vitest-environment node
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner, type TileOutcome, type JobCandidate } from '../../mcp/jobs';
import { DecisionStore, REASONS } from '../../mcp/decisions';
import { REJECT_REASONS } from '../../mcp/report/data';
import { pickId } from '../../mcp/pickId';
import { summarise } from '../../mcp/report/data';
import type { HuntTile } from '../../src/hunt/tiles';

const AREA = { west: -100.05, south: 30.0, east: -100.0, north: 30.05 };
const centre = (t: HuntTile): [number, number] => [(t.core[0] + t.core[2]) / 2, (t.core[1] + t.core[3]) / 2];
const runner: TileRunner = async (tile): Promise<TileOutcome> => {
  const [lng, lat] = centre(tile);
  return { candidates: [{ lat, lng, outline: [[lng, lat]], score: 50 + tile.idx, height_m: 0.8, diameter_m: 20, evidence: ['Round rise'], alt: 'Unknown' }], sources: [] };
};

async function setup() {
  const d = mkdtempSync(join(tmpdir(), 'klidar-dec-'));
  const jobs = new JobManager(d, runner, { concurrency: 3, retries: 0 });
  const r = jobs.start(AREA);
  if ('error' in r) throw new Error(r.error);
  await jobs.idle(r.data.id);
  return { d, jobs, id: r.data.id };
}

describe('DecisionStore', () => {
  it('lists the eleven reasons in order, with well pads and mine waste apart from other pads and pits', () => {
    expect(REASONS.map((r) => r.key)).toEqual(['pond', 'pad', 'well', 'mine', 'road', 'natural', 'tree', 'pit', 'fence', 'artifact', 'other']);
    expect(REASONS.find((r) => r.key === 'well')?.label).toBe('Well pad or tank site');
    expect(REASONS.find((r) => r.key === 'mine')?.label).toBe('Mine waste');
    expect(REJECT_REASONS).toEqual(REASONS);
    expect(REASONS[0].label).toBe('Pond dam or spoil');
  });

  it('a decision survives a new store on the same folder', async () => {
    const { jobs, id } = await setup();
    const t = new Date('2026-12-15T10:00:00Z');
    expect(new DecisionStore(jobs, () => t).set(id, 'abc', { decision: 'keep' })).toEqual({ data: true });
    const back = new DecisionStore(jobs).all(id);
    expect(back.abc).toEqual({ decision: 'keep', at: t.toISOString() });
    const raw = JSON.parse(readFileSync(join(jobs.folder(id), 'decisions.json'), 'utf8'));
    expect(raw.v).toBe(1);
    expect(Object.keys(raw.picks)).toEqual(['abc']);
  });

  it('null clears a decision', async () => {
    const { jobs, id } = await setup();
    const s = new DecisionStore(jobs);
    s.set(id, 'abc', { decision: 'unsure' });
    expect(s.set(id, 'abc', null)).toEqual({ data: true });
    expect(s.all(id)).toEqual({});
  });

  it('a reason is dropped unless the decision is reject', async () => {
    const { jobs, id } = await setup();
    const s = new DecisionStore(jobs);
    s.set(id, 'a', { decision: 'keep', reason: 'pond' });
    s.set(id, 'b', { decision: 'reject', reason: '  pond  ' });
    s.set(id, 'c', { decision: 'reject', reason: 'x'.repeat(200) });
    const all = s.all(id);
    expect(all.a.reason).toBeUndefined();
    expect(all.b.reason).toBe('pond');
    expect(all.c.reason).toHaveLength(80);
  });

  it('a long note is cut to 500', async () => {
    const { jobs, id } = await setup();
    const s = new DecisionStore(jobs);
    s.set(id, 'a', { decision: 'keep', note: 'n'.repeat(900) });
    expect(s.all(id).a.note).toHaveLength(500);
  });

  it('an unknown job gives an error and writes nothing', async () => {
    const { d, jobs } = await setup();
    const before = readdirSync(d);
    const r = new DecisionStore(jobs).set('nope', 'a', { decision: 'keep' });
    expect('error' in r).toBe(true);
    expect(readdirSync(d)).toEqual(before);
    expect(new DecisionStore(jobs).all('nope')).toEqual({});
  });

  it('a damaged file reads as empty and the next set replaces it', async () => {
    const { jobs, id } = await setup();
    const f = join(jobs.folder(id), 'decisions.json');
    writeFileSync(f, '{not json');
    const s = new DecisionStore(jobs);
    expect(s.all(id)).toEqual({});
    expect(s.set(id, 'a', { decision: 'keep' })).toEqual({ data: true });
    expect(Object.keys(s.all(id))).toEqual(['a']);
    expect(readdirSync(jobs.folder(id)).filter((n) => n.includes('tmp'))).toEqual([]);
    expect(existsSync(f)).toBe(true);
  });

  it('counts ignores decisions whose pick is no longer in the scan', async () => {
    const { jobs, id } = await setup();
    const s = new DecisionStore(jobs);
    s.set(id, 'a', { decision: 'keep' });
    s.set(id, 'b', { decision: 'reject', reason: 'pond' });
    s.set(id, 'c', { decision: 'unsure' });
    expect(s.counts(id, ['a', 'c'])).toEqual({ reviewed: 2, keep: 1, unsure: 1, reject: 0 });
    expect(Object.keys(s.all(id)).sort()).toEqual(['a', 'b', 'c']);
  });

  it('decisions follow the same pick after ranks move', async () => {
    // Built by hand: two candidate lists for the same job id, the second with a new higher-scoring pick.
    const { jobs, id } = await setup();
    const job = jobs.get(id)!;
    const before = jobs.candidates(id);
    const target = before[3];
    const pid = pickId(id, target);
    new DecisionStore(jobs).set(id, pid, { decision: 'reject', reason: 'pad' });
    const fresh: JobCandidate = { ...before[0], tile: 999, lat: before[0].lat + 0.0001, lng: before[0].lng, score: 99, rank: 1 };
    const after = [fresh, ...before].map((c, i) => ({ ...c, rank: i + 1 }));
    const dec = new DecisionStore(jobs).all(id);
    const rows = summarise(job, after, dec);
    const row = rows.find((r) => r.id === pid)!;
    expect(row.rank).toBe(target.rank + 1);
    expect(row.decision).toBe('reject');
    expect(row.reason).toBe('pad');
    expect(rows.find((r) => r.rank === 1)!.decision).toBeUndefined();
  });
});
