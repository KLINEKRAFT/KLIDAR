import { describe, expect, it } from 'vitest';
import { pickId } from '../../mcp/pickId.js';
import { factsFor, summarise } from '../../mcp/report/data.js';
import type { Job, JobCandidate } from '../../mcp/jobs.js';

const job = {
  id: 'job-1', name: 'Test ground', created: '2026-12-15T10:20:00.000Z', minScore: 50, engine: 'e1', tiles: 4,
  area: { west: 10, south: 20, east: 11, north: 21 }, done: [0, 1, 2], failed: [{ idx: 3, error: 'x' }],
} as unknown as Job;

const comps = { ring: 1 } as never;
const cand = (rank: number, score: number, lat: number, lng: number, withParts = true): JobCandidate => ({
  rank, tile: 0, lat, lng, score, outline: [], height_m: 1.26, diameter_m: 24.6, evidence: ['e'], alt: 'natural rise',
  ...(withParts ? { components: comps } : {}),
});

describe('pickId', () => {
  const c = { tile: 2, lat: 20.123456, lng: 10.654321 };
  it('is 12 hex characters and stable', () => {
    expect(pickId('job-1', c)).toMatch(/^[0-9a-f]{12}$/);
    expect(pickId('job-1', c)).toBe(pickId('job-1', { ...c }));
  });
  it('differs when the tile or the position differs', () => {
    const base = pickId('job-1', c);
    expect(pickId('job-1', { ...c, tile: 3 })).not.toBe(base);
    expect(pickId('job-1', { ...c, lat: 20.123457 })).not.toBe(base);
    expect(pickId('job-1', { ...c, lng: 10.654322 })).not.toBe(base);
    expect(pickId('job-2', c)).not.toBe(base);
  });
  it('holds no digits of the coordinate', () => {
    const id = pickId('job-1', c);
    expect(id).not.toContain(c.lat.toFixed(3).replace('.', ''));
    expect(id).not.toContain(c.lng.toFixed(3).replace('.', ''));
  });
});

describe('summarise', () => {
  const cands = [cand(1, 72, 20.25, 10.5), cand(2, 55, 20.75, 10.25)];
  it('carries rank, score, size and fractions but no latitude or longitude', () => {
    const s = summarise(job, cands);
    const j = JSON.stringify(s);
    expect(j).not.toContain('"lat"');
    expect(j).not.toContain('"lng"');
    expect(s[0]).toMatchObject({ rank: 1, score: 72, d: 25, h: 1.3, alt: 'natural rise', fx: 0.5, fy: 0.75 });
    expect(s[0].id).toBe(pickId('job-1', cands[0]));
  });
  it('applies decisions by pick id', () => {
    const id = pickId('job-1', cands[1]);
    const s = summarise(job, cands, { [id]: { decision: 'reject', reason: 'pond' } });
    expect(s[0].decision).toBeUndefined();
    expect(s[1]).toMatchObject({ decision: 'reject', reason: 'pond' });
  });
});

describe('factsFor', () => {
  it('counts strong at 60 and large rises without parts', () => {
    const f = factsFor(job, [cand(1, 60, 20.5, 10.5), cand(2, 59, 20.5, 10.5, false), cand(3, 80, 20.6, 10.6, false)]);
    expect(f).toMatchObject({
      name: 'Test ground', date: '2026-12-15', tiles: 4, read: 3, failed: 1, engine: 'e1', minScore: 50,
      possibilities: 3, strong: 2, top: 80, tooLarge: 2,
    });
    expect(typeof f.km2).toBe('string');
  });
  it('on no candidates gives zeros', () => {
    const f = factsFor(job, []);
    expect(f).toMatchObject({ possibilities: 0, strong: 0, top: 0, tooLarge: 0 });
  });
});
