// The survey report's data: the survey map picture, one summary per pick across every area, and the run's facts.
// Summaries carry no latitude or longitude: positions are the live view's page units, as fractions of the map.
import { smallParts } from '../klss.js';
import { areaKm2, type HuntTile } from '../../src/hunt/tiles.js';
import { ENGINE_VERSION } from '../../src/scan/pipeline.js';
import { tilesOf, type Job, type JobManager } from '../jobs.js';
import type { Survey, SurveyManager } from '../surveys.js';
import type { DecisionStore } from '../decisions.js';
import { pickId } from '../pickId.js';
import { raster, type Raster, type Rgb } from '../png.js';
import { fmtKm2 } from '../report.js';
import { buildSnapshot, liveCandidate, projectionFor, STRONG_SCORE, type LiveTarget } from '../live/snapshot.js';
import { coreRaster } from '../live/tileImage.js';
import { classOf, kindFields, type PickSummary, type ReportFacts } from './data.js';

/** Longest side of the survey map, in pixels. */
export const SURVEY_MAP_PX = 1800;
/** The page background, so unread and no-lidar tiles stay blank. */
const BG: Rgb = [11, 15, 20];

export interface SurveyFacts extends ReportFacts {
  reviewed: number;
  areas: { name: string; tiles: number; read: number; seconds?: number; state: string }[];
}

const target = (s: Survey): LiveTarget => ({ kind: 'survey', id: s.id });
const jobOfArea = (jobs: JobManager, a: Survey['areas'][number]): Job | undefined => (a.jobId ? jobs.get(a.jobId) : undefined);
const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** Paste src into r, scaled (nearest cell) to fill the w x h rectangle with its top-left at (ox, oy). */
function pasteScaled(r: Raster, src: Raster, ox: number, oy: number, w: number, h: number): void {
  for (let y = 0; y < h; y++) {
    const ty = oy + y;
    if (ty < 0 || ty >= r.h) continue;
    const sy = Math.min(src.h - 1, Math.floor((y * src.h) / h));
    for (let x = 0; x < w; x++) {
      const tx = ox + x;
      if (tx < 0 || tx >= r.w) continue;
      const sx = Math.min(src.w - 1, Math.floor((x * src.w) / w));
      const si = (sy * src.w + sx) * 3, ti = (ty * r.w + tx) * 3;
      r.rgb[ti] = src.rgb[si]; r.rgb[ti + 1] = src.rgb[si + 1]; r.rgb[ti + 2] = src.rgb[si + 2];
    }
  }
}

/**
 * The survey's real tile layout as one picture: every read tile's hillshade pasted where the live view draws it,
 * on the page background. Unread, no-lidar and waiting tiles stay blank. At most SURVEY_MAP_PX a side.
 */
export function composeSurveyMap(s: Survey, jobs: JobManager, surveys: SurveyManager): { image: Raster; aspect: number } {
  const snap = buildSnapshot(target(s), jobs, surveys);
  const aspect = snap?.aspect ?? 1;
  const W = aspect <= 1 ? SURVEY_MAP_PX : Math.max(1, Math.round(SURVEY_MAP_PX / aspect));
  const H = aspect <= 1 ? Math.max(1, Math.round(SURVEY_MAP_PX * aspect)) : SURVEY_MAP_PX;
  const image = raster(W, H, BG);
  if (!snap) return { image, aspect };
  // x runs 0..1 across and y 0..aspect down, so one scale serves both.
  const scale = W;
  const cores = new Map<number, Map<number, HuntTile['core']>>();
  const coreOf = (area: number, idx: number) => {
    let m = cores.get(area);
    if (!m) {
      const a = s.areas[area];
      m = new Map(a ? tilesOf({ area: a.box, ring: a.ring }).map((t) => [t.idx, t.core] as const) : []);
      cores.set(area, m);
    }
    return m.get(idx);
  };
  for (const t of snap.tiles) {
    if (t.state !== 'done') continue;
    const jobId = s.areas[t.area]?.jobId;
    const core = coreOf(t.area, t.idx);
    if (!jobId || !core) continue;
    const x0 = Math.round(t.x * scale), y0 = Math.round(t.y * scale);
    const w = Math.round((t.x + t.w) * scale) - x0, h = Math.round((t.y + t.h) * scale) - y0;
    if (w < 1 || h < 1) continue;
    try {
      const o = jobs.overview(jobId, t.idx);
      if (!o || o.w < 1 || o.h < 1 || o.gray.length < o.w * o.h || !(o.factor > 0)) continue;
      pasteScaled(image, coreRaster(o, core, Math.max(w, h)), x0, y0, w, h);
    } catch (err) {
      // A damaged tile file leaves that tile blank; the rest of the map is still drawn.
      console.error('survey map tile failed:', err instanceof Error ? err.message : err);
    }
  }
  return { image, aspect };
}

/**
 * One summary per pick across every area, best first, with the overall rank, the area's index and the pick's
 * place on the survey map (fx across, fy down, both 0..1). jobOf maps each pick id to the scan it belongs to,
 * where its decision is kept. The id is the one the scan's own report gives, so decisions follow the pick.
 */
export function surveySummaries(s: Survey, jobs: JobManager, surveys: SurveyManager, decisions: DecisionStore): { picks: PickSummary[]; jobOf: Map<string, string> } {
  const proj = projectionFor(target(s), jobs, surveys);
  const aspect = round(proj.aspect);
  const areaIndex = new Map<string, number>();
  s.areas.forEach((a, i) => { if (a.jobId) areaIndex.set(a.jobId, i); });
  const saved = new Map<string, ReturnType<DecisionStore['all']>>();
  const decisionsOf = (jobId: string) => {
    let d = saved.get(jobId);
    if (!d) saved.set(jobId, (d = decisions.all(jobId)));
    return d;
  };
  const jobOf = new Map<string, string>();
  const picks = surveys.candidates(s.id).map((c) => {
    const area = areaIndex.get(c.jobId) ?? -1;
    const at = liveCandidate(area, c, proj);
    const id = pickId(c.jobId, c);
    jobOf.set(id, c.jobId);
    const p: PickSummary = {
      id, rank: c.overall, score: c.score, d: Math.round(c.diameter_m), h: Math.round(c.height_m * 10) / 10, alt: c.alt, ...kindFields(c),
      fx: at.x, fy: aspect > 0 ? at.y / aspect : 0, area, sr: c.rank, cls: classOf(c),
    };
    const d = decisionsOf(c.jobId)[id];
    if (d) {
      p.decision = d.decision;
      if (d.reason !== undefined) p.reason = d.reason;
    }
    return p;
  });
  return { picks, jobOf };
}

/** The survey's facts for the report's opening: totals across every area, how many picks are reviewed, and one line per area. */
export function surveyFacts(s: Survey, jobs: JobManager, surveys: SurveyManager, decisions: DecisionStore): SurveyFacts {
  let tiles = 0, read = 0, failed = 0, km2 = 0, possibilities = 0, strong = 0, top = 0, tooLarge = 0, reviewed = 0;
  const engines: string[] = [];
  const areas: SurveyFacts['areas'] = s.areas.map((a) => {
    tiles += a.tiles;
    km2 += areaKm2(a.ring);
    const j = jobOfArea(jobs, a);
    const line: SurveyFacts['areas'][number] = { name: a.name, tiles: a.tiles, read: j?.done.length ?? 0, state: surveys.status(a) };
    if (!j) return line;
    read += j.done.length;
    failed += j.failed.length;
    if (!engines.includes(j.engine)) engines.push(j.engine);
    if (j.finished) line.seconds = Math.max(0, Math.round((Date.parse(j.finished) - Date.parse(j.created)) / 1000));
    const cands = jobs.candidates(j.id);
    possibilities += cands.length;
    for (const c of cands) {
      if (c.score >= STRONG_SCORE) strong++;
      if (c.score > top) top = c.score;
      if (!smallParts(c.components)) tooLarge++;
    }
    reviewed += decisions.counts(j.id, cands.map((c) => pickId(j.id, c))).reviewed;
    return line;
  });
  return {
    name: s.name, date: s.created.slice(0, 10), tiles, read, failed,
    engine: engines.length ? engines.join(', ') : ENGINE_VERSION, minScore: s.minScore, km2: fmtKm2(km2),
    possibilities, strong, top, tooLarge, reviewed, areas,
  };
}
