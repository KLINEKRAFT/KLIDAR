// @vitest-environment node
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, tilesOf, type Job, type JobCandidate, type TileOutcome, type TileOverview, type TileRunner } from '../../mcp/jobs';
import { SurveyManager, type Survey } from '../../mcp/surveys';
import { parseSurvey } from '../../mcp/surveyFile';
import { DecisionStore } from '../../mcp/decisions';
import { pickId } from '../../mcp/pickId';
import { buildSnapshot } from '../../mcp/live/snapshot';
import { composeSurveyMap, surveyFacts, surveySummaries, SURVEY_MAP_PX } from '../../mcp/report/surveyData';
import { windowForView } from '../../src/elevation/window';
import { areaKm2, type HuntTile } from '../../src/hunt/tiles';
import { fmtKm2 } from '../../mcp/report';

// Made-up ground only: round numbers, nowhere in particular.
const LNG = -100.0;
const BG = [11, 15, 20];

/** A tile's overview as the runner saves it: its scan window, every cell the same grey. */
const overviewOf = (t: HuntTile, factor: number, grey: number): TileOverview => {
  const win = windowForView(t.bbox);
  const w = Math.ceil(win.w / factor), h = Math.ceil(win.h / factor);
  return { gray: new Uint8Array(w * h).fill(grey), w, h, factor, win };
};

/** Two candidates in each area. The area at latitude 30.0 reads grey 200, at 30.1 grey 100, at 30.2 fails, at 30.3 has no lidar. */
const runner: TileRunner = async (t): Promise<TileOutcome> => {
  // Each 300 m circle sits in the north-west corner of its one tile; the picks go near the circle's centre.
  const lat = t.core[3] - 300 / 111000, lng = t.core[0] + 300 / (111000 * Math.cos((t.core[3] * Math.PI) / 180));
  const band = Math.round((t.core[1] - 30.0) * 10);
  if (band >= 3) return { error: 'no-tiles' };
  if (band === 2) return { error: 'read-failed' };
  const score = band === 0 ? 72 : 55;
  return {
    candidates: [
      { lat, lng, outline: [[lng, lat]], score, height_m: 1.25, diameter_m: 18.4, evidence: [], alt: 'Unknown' },
      { lat: lat - 0.0005, lng, outline: [[lng, lat]], score: score - 2, height_m: 0.8, diameter_m: 12, evidence: [], alt: 'Unknown' },
    ],
    sources: ['S'],
    overview: overviewOf(t, 25, band === 0 ? 200 : 100),
  };
};

async function survey(n = 4) {
  const d = mkdtempSync(join(tmpdir(), 'klidar-survey-data-'));
  const jobs = new JobManager(d, runner, { concurrency: 1, retries: 0 });
  const surveys = new SurveyManager(d, jobs, { areasAtOnce: 4 });
  const r = parseSurvey(JSON.stringify({ name: 'Test survey', areas: Array.from({ length: n }, (_, i) => ({ name: `Spot ${i + 1}`, lat: 30.0 + i * 0.1, lng: LNG, radius_m: 300 })) }));
  if ('error' in r) throw new Error(r.error);
  const s = surveys.start(r.data);
  await surveys.idle(s.id);
  return { d, jobs, surveys, s: surveys.get(s.id)!, decisions: new DecisionStore(jobs) };
}

const px = (img: { w: number; rgb: Uint8Array }, x: number, y: number) => Array.from(img.rgb.slice((y * img.w + x) * 3, (y * img.w + x) * 3 + 3));

describe('survey map', () => {
  it("the map places two areas' tiles apart and leaves an unread tile blank", async () => {
    const { jobs, surveys, s } = await survey();
    const { image, aspect } = composeSurveyMap(s, jobs, surveys);
    const snap = buildSnapshot({ kind: 'survey', id: s.id }, jobs, surveys)!;
    expect(aspect).toBe(snap.aspect);
    expect(Math.max(image.w, image.h)).toBe(SURVEY_MAP_PX);
    expect(Math.abs(image.h / image.w / aspect - 1)).toBeLessThan(0.02);
    const scale = image.w;
    const centreOf = (area: number) => {
      const t = snap.tiles.find((x) => x.area === area)!;
      return { t, x: Math.round((t.x + t.w / 2) * scale), y: Math.round((t.y + t.h / 2) * scale) };
    };
    const a = centreOf(0), b = centreOf(1), c = centreOf(2), e = centreOf(3);
    expect(a.t.state).toBe('done');
    expect(b.t.state).toBe('done');
    expect(c.t.state).toBe('unread');
    expect(e.t.state).toBe('no-lidar');
    // Each read tile shows its own hillshade, at its own place.
    expect(px(image, a.x, a.y)).toEqual([200, 200, 200]);
    expect(px(image, b.x, b.y)).toEqual([100, 100, 100]);
    expect(Math.abs(a.y - b.y)).toBeGreaterThan(50);
    // Between them, and on the unread and no-lidar tiles, only the page background.
    expect(px(image, a.x, Math.round((a.y + b.y) / 2))).toEqual(BG);
    expect(px(image, c.x, c.y)).toEqual(BG);
    expect(px(image, e.x, e.y)).toEqual(BG);
  });
});

describe('survey summaries', () => {
  it('summaries carry the overall rank, the area index and no coordinate', async () => {
    const { jobs, surveys, s, decisions } = await survey();
    const list = surveys.candidates(s.id);
    const first = list[0];
    decisions.set(first.jobId, pickId(first.jobId, first), { decision: 'reject', reason: 'pond' });
    const { picks } = surveySummaries(s, jobs, surveys, decisions);
    const snap = buildSnapshot({ kind: 'survey', id: s.id }, jobs, surveys)!;
    expect(picks.length).toBe(list.length);
    expect(picks.length).toBe(4);
    picks.forEach((p, i) => {
      const c = list[i];
      expect(p.rank).toBe(c.overall);
      expect(p.area).toBe(s.areas.findIndex((a) => a.jobId === c.jobId));
      expect(p.score).toBe(c.score);
      expect(p.d).toBe(Math.round(c.diameter_m));
      expect(p.h).toBe(Math.round(c.height_m * 10) / 10);
      expect(p.fx).toBe(snap.candidates[i].x);
      expect(p.fy).toBeCloseTo(snap.candidates[i].y / snap.aspect, 9);
      expect(p.fx).toBeGreaterThanOrEqual(0);
      expect(p.fx).toBeLessThanOrEqual(1);
      expect(p.fy).toBeGreaterThanOrEqual(0);
      expect(p.fy).toBeLessThanOrEqual(1);
    });
    expect(picks[0]).toMatchObject({ decision: 'reject', reason: 'pond' });
    expect(picks[1].decision).toBeUndefined();
    // Nothing that places a pick on the ground.
    const text = JSON.stringify(picks);
    expect(text).not.toMatch(/"(lat|lng|lon|coords|outline)"/);
    for (const c of list) {
      expect(text).not.toContain(c.lat.toFixed(3));
      expect(text).not.toContain(c.lng.toFixed(3));
    }
  });

  it("jobOf finds each pick's scan", async () => {
    const { jobs, surveys, s, decisions } = await survey();
    const list = surveys.candidates(s.id);
    const { picks, jobOf } = surveySummaries(s, jobs, surveys, decisions);
    expect(jobOf.size).toBe(picks.length);
    picks.forEach((p, i) => {
      expect(jobOf.get(p.id)).toBe(list[i].jobId);
      // The same id the scan's own report gives, so a decision follows the pick.
      expect(p.id).toBe(pickId(list[i].jobId, list[i]));
    });
    expect(new Set(jobOf.values()).size).toBe(2);
  });
});

describe('survey facts', () => {
  it('facts add the areas with tiles, read and seconds', async () => {
    const { jobs, surveys, s, decisions } = await survey();
    const list = surveys.candidates(s.id);
    decisions.set(list[0].jobId, pickId(list[0].jobId, list[0]), { decision: 'keep' });
    decisions.set(list[2].jobId, pickId(list[2].jobId, list[2]), { decision: 'unsure' });
    // A decision for a pick that is gone is not counted.
    decisions.set(list[0].jobId, 'aaaaaaaaaaaa', { decision: 'keep' });
    const f = surveyFacts(s, jobs, surveys, decisions);
    const counts = surveys.counts(s.id);
    expect(f.name).toBe('Test survey');
    expect(f.date).toBe(s.created.slice(0, 10));
    expect(f.tiles).toBe(counts.tiles);
    expect(f.read).toBe(counts.tilesRead);
    expect(f.failed).toBe(1);
    expect(f.minScore).toBe(s.minScore);
    expect(f.possibilities).toBe(4);
    expect(f.strong).toBe(2);
    expect(f.top).toBe(72);
    expect(f.reviewed).toBe(2);
    expect(f.engine).toBe(jobs.get(s.areas[0].jobId!)!.engine);
    expect(f.km2).toBe(fmtKm2(s.areas.reduce((n, a) => n + areaKm2(a.ring), 0)));
    expect(f.areas.map((a) => a.name)).toEqual(['Spot 1', 'Spot 2', 'Spot 3', 'Spot 4']);
    expect(f.areas.map((a) => a.state)).toEqual(['done', 'done', 'failed', 'no-lidar']);
    s.areas.forEach((a, i) => {
      const j = jobs.get(a.jobId!)!;
      expect(f.areas[i].tiles).toBe(a.tiles);
      expect(f.areas[i].read).toBe(j.done.length);
      if (j.finished) expect(f.areas[i].seconds).toBe(Math.max(0, Math.round((Date.parse(j.finished) - Date.parse(j.created)) / 1000)));
      else expect(f.areas[i].seconds).toBeUndefined();
    });
    expect(f.areas[0].seconds).toBeTypeOf('number');
    // Facts carry no position.
    expect(JSON.stringify(f)).not.toMatch(/"(lat|lng|box|ring)"/);
  });

  it('an area that has not started has no read tiles and no seconds', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-survey-data-'));
    const jobs = new JobManager(d, runner, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs, { areasAtOnce: 1 });
    const r = parseSurvey(JSON.stringify({ name: 'Two', areas: [{ name: 'A', lat: 30.0, lng: LNG, radius_m: 300 }, { name: 'B', lat: 30.1, lng: LNG, radius_m: 300 }] }));
    if ('error' in r) throw new Error(r.error);
    const s = surveys.start(r.data);
    // Stopped straight away: the second area never starts.
    surveys.cancel(s.id);
    await surveys.idle(s.id);
    for (const a of surveys.get(s.id)!.areas) if (a.jobId) await jobs.idle(a.jobId);
    const f = surveyFacts(surveys.get(s.id)!, jobs, surveys, new DecisionStore(jobs));
    expect(f.areas[1]).toMatchObject({ name: 'B', read: 0 });
    expect(f.areas[1].seconds).toBeUndefined();
    expect(f.areas[1].state).toBe('waiting');
  });
});

describe('a large survey', () => {
  it('15,000 picks summarise in under 1 s', () => {
    // 300 areas of 50 picks each, written to disk as finished scans and loaded as the app would load them.
    const d = mkdtempSync(join(tmpdir(), 'klidar-survey-big-'));
    const created = '2026-01-01T00:00:00.000Z', finished = '2026-01-01T00:10:00.000Z';
    const areas: Survey['areas'] = [];
    for (let i = 0; i < 300; i++) {
      const west = LNG + (i % 20) * 0.05, south = 30.0 + Math.floor(i / 20) * 0.05;
      const box = { west, south, east: west + 0.01, north: south + 0.01 };
      const ring: [number, number][] = [[box.west, box.south], [box.east, box.south], [box.east, box.north], [box.west, box.north]];
      const tiles = tilesOf({ area: box, ring });
      const id = `job-${i}`;
      const job: Job = { id, name: `Area ${i + 1}`, created, finished, area: box, ring, minScore: 50, engine: '0.0.0', state: 'done', tiles: tiles.length, done: tiles.map((t) => t.idx), failed: [], sources: ['S'], overviewFactor: 2 };
      const cands: JobCandidate[] = Array.from({ length: 50 }, (_, k) => ({
        lat: south + (k + 1) * 0.0001, lng: west + (k + 1) * 0.0001, outline: [], score: 50 + ((i * 7 + k * 13) % 50),
        height_m: 1, diameter_m: 20, evidence: [], alt: 'Unknown', tile: tiles[0].idx, rank: 0,
      }));
      mkdirSync(join(d, id), { recursive: true });
      writeFileSync(join(d, id, 'job.json'), JSON.stringify(job));
      writeFileSync(join(d, id, 'candidates.json'), JSON.stringify(cands));
      areas.push({ name: `Area ${i + 1}`, ring, box, tiles: tiles.length, jobId: id });
    }
    const sv: Survey = { id: 'big', name: 'Big', created, finished, minScore: 50, state: 'done', areas };
    mkdirSync(join(d, 'surveys', 'big'), { recursive: true });
    writeFileSync(join(d, 'surveys', 'big', 'survey.json'), JSON.stringify(sv));
    const jobs = new JobManager(d, runner, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const decisions = new DecisionStore(jobs);
    const s = surveys.get('big')!;
    decisions.set('job-0', 'aaaaaaaaaaaa', { decision: 'keep' });

    const t0 = performance.now();
    const { picks, jobOf } = surveySummaries(s, jobs, surveys, decisions);
    const f = surveyFacts(s, jobs, surveys, decisions);
    const ms = performance.now() - t0;
    expect(picks.length).toBe(15000);
    expect(jobOf.size).toBe(15000);
    expect(f.possibilities).toBe(15000);
    expect(f.areas.length).toBe(300);
    expect(ms).toBeLessThan(1000);
  });
});
