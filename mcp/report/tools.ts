// write_report and open_report: the report for one scan, in the chat and as a self-contained report.html.
// The chat answer, report.md, overview.png and the sheets are drawn as before; the page gets clean pictures
// (no baked rings or numbers), the panels as separate layers, and an aerial photo where one arrives in time.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Decision, DecisionStore } from '../decisions.js';
import type { LiveServer } from '../live/server.js';
import { readTileOverview, type Job, type JobCandidate, type JobManager } from '../jobs.js';
import { encodePng, shrink } from '../png.js';
import { composeOverview } from '../overview.js';
import { buildReport } from '../report.js';
import type { PointPatch } from '../lidarPoints.js';
import type { PickWindow } from '../lidarViews.js';
import type { PanelSet } from '../views.js';
import { aerialUrlForArea, readCachedAerial } from '../aerial.js';
import { pickId } from '../pickId.js';
import { designate, factsFor, summarise, REJECT_REASONS, type DecisionCounts, type DecisionKind, type PickDetail, type PickSummary, type ReportData } from './data.js';
import { aerialOf, keepPoints, keptPoints, panelPngs, pickAerialUrl, pickDetail, readPickLidar, type PickLidar } from './pick.js';
import { reportPage } from './page.js';
import { buildShowcaseData, buildSurveyShowcaseData, choosePicks, wordsFor, MAX_CHAPTERS, type PickRule } from './showcase.js';
import { composeSurveyMap, surveyFacts, surveySummaries, type SurveyFacts } from './surveyData.js';
import { STRONG_SCORE } from '../live/snapshot.js';
import type { Survey, SurveyCandidate, SurveyManager } from '../surveys.js';
import { klssIndex, type Klss } from '../klss.js';
import { showcasePage } from './showcasePage.js';
import { CHAT_IMAGE_BUDGET, CHAT_OVERVIEW_PX, MAX_SHOWN, POINTS_BUDGET_MS, SHEET_TIMEOUT_MS, orNull, type Tool, type ToolDeps, type ToolResult } from '../tools.js';

export interface ReportDeps extends ToolDeps {
  /** Clean panels and the ground window they cover for one pick; null when the lidar cannot be read. */
  panels?(c: JobCandidate): Promise<{ panels: PanelSet; win: PickWindow } | null>;
  /** JPEG bytes of an aerial photo, kept in the folder under name; null when none arrives. */
  aerial?(folder: string, name: string, url: string): Promise<Uint8Array | null>;
  /** Longest the report waits for aerial photos, all of them together. */
  aerialBudgetMs?: number;
}

/** Longest write_report waits for aerial photos before going on without the rest. */
export const AERIAL_BUDGET_MS = 20_000;
const SHEETS_AT_ONCE = 3;
const DETAILS_AT_ONCE = 3;
const POINTS_AT_ONCE = 3;

type Decisions = Record<string, { decision: DecisionKind; reason?: string; note?: string }>;
type Content = ToolResult['content'][number];

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
const pngUrl = (png: Uint8Array) => `data:image/png;base64,${b64(png)}`;
const jpegUrl = (jpg: Uint8Array) => `data:image/jpeg;base64,${b64(jpg)}`;

/** A pick to show in full in the file: the candidate, its id, and the folder of the scan it belongs to. */
interface DetailItem { x: JobCandidate; id: string; folder: string }

/**
 * The point clouds of several picks. Ones kept in the scan folder are always used, as kept aerial photos are.
 * The rest are read a few at a time. What is in when the time is up goes in the file; the reading goes on in
 * the background through every pick, and each cloud is kept when it arrives, so the next report, the served
 * report or the showcase has it.
 */
async function gatherPoints(items: DetailItem[], deps: ToolDeps): Promise<Map<JobCandidate, PointPatch>> {
  const got = new Map<JobCandidate, PointPatch>();
  const queue: DetailItem[] = [];
  for (const it of items) {
    const kept = keptPoints(it.folder, it.id);
    if (kept) got.set(it.x, kept); else queue.push(it);
  }
  if (!deps.points || !queue.length) return got;
  const workers = Math.min(POINTS_AT_ONCE, queue.length);
  let open = true;
  const worker = async () => {
    for (let it = queue.shift(); it; it = queue.shift()) {
      const p = await deps.points!(it.x).catch(() => null);
      if (!p) continue;
      keepPoints(it.folder, it.id, p);
      if (open) got.set(it.x, p);
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(Array.from({ length: workers }, worker)),
    new Promise<void>((done) => { timer = setTimeout(done, deps.pointsBudgetMs ?? POINTS_BUDGET_MS); }),
  ]);
  open = false;
  clearTimeout(timer);
  return got;
}

type Gathered = Partial<PickLidar>;

/** Asks for an aerial photo under one budget that starts now; photos kept in the folder are always used. */
type InTime = (folder: string, name: string, url: string) => Promise<Uint8Array | null>;
function aerialInTime(deps: ReportDeps): InTime {
  const aerial = aerialOf(deps);
  const aerialBy = Date.now() + (deps.aerialBudgetMs ?? AERIAL_BUDGET_MS);
  return (folder, name, url) => {
    const kept = readCachedAerial(folder, name);
    if (kept) return Promise.resolve(kept);
    const left = aerialBy - Date.now();
    if (left <= 0) return Promise.resolve(null);
    let work: Promise<Uint8Array | null>;
    try { work = aerial(folder, name, url); } catch { return Promise.resolve(null); }
    return orNull(work, left);
  };
}

/**
 * The file's full detail for each item: panels, aerial photo, surface and points. Panels and points are read a
 * few at a time; every aerial request starts at once, under inTime's budget, because a pick's window is known
 * without its lidar, so a slow lidar read does not push its photo past the deadline.
 */
async function gatherDetails(items: DetailItem[], deps: ReportDeps, inTime: InTime, o: { coordinates: boolean; note: (id: string) => string | undefined }): Promise<Record<string, PickDetail>> {
  const limit = deps.sheetTimeoutMs ?? SHEET_TIMEOUT_MS;
  const photos = Promise.all(items.map((it) => inTime(it.folder, it.id, pickAerialUrl(it.x))));
  const got = new Map<DetailItem, Gathered>();
  const queue = [...items];
  let stalled = 0;
  const worker = async () => {
    for (let it = queue.shift(); it; it = queue.shift()) {
      const g: Gathered = {};
      got.set(it, g);
      // Once more than a full round has stalled in a row the lidar service is plainly down.
      if (stalled > DETAILS_AT_ONCE) continue;
      const t0 = Date.now();
      const read = await readPickLidar(it.x, deps, limit);
      if (!read) { if (Date.now() - t0 >= limit - 5) stalled++; continue; }
      stalled = 0;
      Object.assign(g, read);
    }
  };
  const [, points, pickPhotos] = await Promise.all([
    Promise.all(Array.from({ length: Math.min(DETAILS_AT_ONCE, items.length) }, worker)),
    gatherPoints(items, deps),
    photos,
  ]);
  const details: Record<string, PickDetail> = {};
  items.forEach((it, i) => {
    const { x, id } = it;
    const g = got.get(it) ?? {};
    const pngs = g.panels ? panelPngs(g.panels.panels) : null;
    const photo = pickPhotos[i];
    const note = o.note(id);
    details[id] = pickDetail(id, x, {
      ...(g.panels ? { ringFrac: g.panels.win.ringFrac } : {}),
      ...(pngs ? { panels: { hillshade: pngUrl(pngs.hillshade), open: pngUrl(pngs.open), contours: pngUrl(pngs.contours) } } : {}),
      ...(photo ? { aerial: jpegUrl(photo) } : {}),
      ...(g.surface ? { surface: g.surface } : {}),
      ...(points.has(x) ? { points: points.get(x)! } : {}),
      ...(note ? { note } : {}),
      ...(o.coordinates ? { coords: [x.lat, x.lng] as [number, number] } : {}),
    });
  });
  return details;
}

/** Decisions over the given picks, as the served page counts them. */
function countOf(picks: PickSummary[]): DecisionCounts {
  const counts: DecisionCounts = { reviewed: 0, keep: 0, unsure: 0, reject: 0 };
  for (const x of picks) if (x.decision) { counts.reviewed++; counts[x.decision]++; }
  return counts;
}

/**
 * The file-mode data for one scan: the clean overview, every pick's summary, and for the top `top` picks
 * their panels, aerial photo, surface and points. Photos kept in the folder are always used, and anything
 * not in by the budget is left out, so the report always arrives.
 */
/** The KLSS numbers for every scan and survey on this Mac, archived ones included. */
export const klssOf = (jobs: JobManager, surveys?: SurveyManager): Klss => klssIndex(jobs.list(true), surveys?.list(true) ?? []);

export async function buildScanData(job: Job, cands: JobCandidate[], folder: string, deps: ReportDeps, o: { top: number; coordinates: boolean; decisions?: Decisions; klss?: Klss }): Promise<ReportData> {
  const inTime = aerialInTime(deps);
  const clean = composeOverview(job, cands, (i) => readTileOverview(folder, i), 30, false);
  const ovPhoto = inTime(folder, 'overview', aerialUrlForArea(job.area, clean.w, clean.h));
  const detailed = cands.slice(0, Math.max(0, Math.min(o.top, cands.length)));
  const [details, ov] = await Promise.all([
    gatherDetails(detailed.map((x) => ({ x, id: pickId(job.id, x), folder })), deps, inTime, { coordinates: o.coordinates, note: (id) => o.decisions?.[id]?.note }),
    ovPhoto,
  ]);
  const picks = summarise(job, cands, o.decisions);
  const data: ReportData = {
    kind: 'scan', id: job.id, facts: factsFor(job, cands), overview: pngUrl(encodePng(clean)), aspect: clean.h / clean.w,
    picks, details, reasons: REJECT_REASONS, coordinates: o.coordinates, written: new Date().toISOString(),
  };
  // Over the picks still in the scan, as the served page counts them.
  if (o.decisions) data.counts = countOf(picks);
  if (ov) data.overviewAerial = jpegUrl(ov);
  return o.klss ? designate(data, o.klss) : data;
}

/**
 * The file-mode data for a survey: the survey map, every area's picks in the survey's order, its facts, and the
 * top `top` picks across the survey in full. Each pick's aerial photo is kept in the folder of its own scan.
 * There is no aerial on the survey map: the slider fades the selected pick's close-up only.
 */
export async function buildSurveyData(s: Survey, jobs: JobManager, surveys: SurveyManager, decisions: DecisionStore, deps: ReportDeps, o: { top: number; coordinates: boolean; map?: Uint8Array }): Promise<ReportData> {
  const png = o.map ?? encodePng(composeSurveyMap(s, jobs, surveys).image);
  const { w, h } = pngSize(png);
  const { picks, jobOf } = surveySummaries(s, jobs, surveys, decisions);
  const cands = surveys.candidates(s.id);
  const detailed = cands.slice(0, Math.max(0, Math.min(o.top, cands.length)));
  const saved = new Map<string, Record<string, Decision>>();
  const noteOf = (jobId: string, id: string) => {
    let d = saved.get(jobId);
    if (!d) saved.set(jobId, (d = decisions.all(jobId)));
    return d[id]?.note;
  };
  const items = detailed.map((x) => ({ x, id: pickId(x.jobId, x), folder: jobs.folder(x.jobId), jobId: x.jobId }));
  const details = await gatherDetails(items, deps, aerialInTime(deps), { coordinates: o.coordinates, note: (id) => { const it = items.find((k) => k.id === id); return it ? noteOf(it.jobId, id) : undefined; } });
  return designate({
    kind: 'survey', id: s.id, facts: surveyFacts(s, jobs, surveys, decisions), overview: pngUrl(png), aspect: h / w,
    picks, details, reasons: REJECT_REASONS, coordinates: o.coordinates, written: new Date().toISOString(), counts: countOf(picks),
  }, klssOf(jobs, surveys), (id) => jobOf.get(id));
}

/** Width and height from a PNG's header. */
export const pngSize = (png: Uint8Array): { w: number; h: number } => {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { w: v.getUint32(16), h: v.getUint32(20) };
};

/** What write_showcase and the Build showcase button say when a scan has no possibilities. */
export const SHOWCASE_EMPTY = 'This scan has no possibilities, so there is nothing to show.';
/** The last line of write_showcase's answer when coordinates are left out. */
export const SHOWCASE_ANON = 'Coordinates are left out, but someone who knows the ground could still match the aerial photo or the hillshade.';

export type ShowcaseOutcome =
  | { file: string; chapters: number; reviewed: boolean }
  | { nothing: 'empty' | 'no-match' }
  | { error: string };

/**
 * Writes showcase.html in the scan's folder. Doubts are keyed by rank, as Claude sees the picks; ranks not in
 * the scan are ignored. A scan with no possibilities, or a rule that matches none, writes nothing.
 */
export async function writeShowcase(
  job: Job, cands: JobCandidate[], folder: string, deps: ReportDeps,
  o: { decisions: Record<string, Decision>; rule?: PickRule; doubts?: Record<string, string>; title?: string; coordinates: boolean; klss?: Klss },
): Promise<ShowcaseOutcome> {
  if (!cands.length) return { nothing: 'empty' };
  if (!choosePicks(cands, (c) => o.decisions[pickId(job.id, c)], o.rule).picks.length) return { nothing: 'no-match' };
  const doubts: Record<string, string> = {};
  for (const [rank, t] of Object.entries(o.doubts ?? {})) {
    const c = cands.find((x) => String(x.rank) === rank.trim());
    if (c && t.trim()) doubts[pickId(job.id, c)] = t.trim();
  }
  const data = await buildShowcaseData(job, cands, folder, deps, { decisions: o.decisions, rule: o.rule, doubts, title: o.title, coordinates: o.coordinates, klss: o.klss });
  const file = join(folder, 'showcase.html');
  try { writeFileSync(file, showcasePage(data)); } catch (e) { return { error: `The showcase could not be saved: ${e instanceof Error ? e.message : String(e)}` }; }
  return { file, chapters: data.chapters.length, reviewed: data.reviewed };
}

/** What write_showcase and the Build showcase button say when a survey has no possibilities. */
export const SURVEY_SHOWCASE_EMPTY = 'This survey has no possibilities, so there is nothing to show.';

/**
 * Writes showcase.html in the survey's folder from the picks of every area. Decisions are read from each pick's
 * own scan; doubts and a rule's ranks are the survey's overall ranks. The hero is the survey map (`map`, the PNG
 * the page server keeps, or drawn here). Each pick's photo and pictures stay in its own scan's folder.
 */
export async function writeSurveyShowcase(
  s: Survey, jobs: JobManager, surveys: SurveyManager, decisions: DecisionStore, deps: ReportDeps,
  o: { rule?: PickRule; doubts?: Record<string, string>; title?: string; coordinates: boolean; map?: Uint8Array },
): Promise<ShowcaseOutcome> {
  const cands = surveys.candidates(s.id);
  if (!cands.length) return { nothing: 'empty' };
  const saved = new Map<string, Record<string, Decision>>();
  const decisionOf = (c: SurveyCandidate) => {
    let d = saved.get(c.jobId);
    if (!d) saved.set(c.jobId, (d = decisions.all(c.jobId)));
    return d[pickId(c.jobId, c)];
  };
  if (!choosePicks(cands.map((c) => ({ ...c, rank: c.overall })), decisionOf, o.rule).picks.length) return { nothing: 'no-match' };
  const doubts: Record<string, string> = {};
  for (const [rank, t] of Object.entries(o.doubts ?? {})) {
    const c = cands.find((x) => String(x.overall) === rank.trim());
    if (c && t.trim()) doubts[pickId(c.jobId, c)] = t.trim();
  }
  const png = o.map ?? encodePng(composeSurveyMap(s, jobs, surveys).image);
  const places = new Map(surveySummaries(s, jobs, surveys, decisions).picks.map((p) => [p.id, { fx: p.fx, fy: p.fy }] as const));
  const engines = [...new Set(s.areas.map((a) => (a.jobId ? jobs.get(a.jobId)?.engine : undefined)).filter((e): e is string => !!e))];
  const folder = surveys.folder(s.id);
  const data = await buildSurveyShowcaseData(s, cands, folder, deps, {
    decisionOf, rule: o.rule, doubts, title: o.title, coordinates: o.coordinates, hero: pngUrl(png),
    folderOf: (jobId) => jobs.folder(jobId), at: (id) => places.get(id), ...(engines.length ? { engine: engines.join(', ') } : {}),
    klss: klssOf(jobs, surveys),
  });
  const file = join(folder, 'showcase.html');
  try { writeFileSync(file, showcasePage(data)); } catch (e) { return { error: `The showcase could not be saved: ${e instanceof Error ? e.message : String(e)}` }; }
  return { file, chapters: data.chapters.length, reviewed: data.reviewed };
}

const text = (t: string): Content => ({ type: 'text', text: t });
const fail = (t: string): ToolResult => ({ content: [text(t)], isError: true });
const POSSIBLE = 'These are possibilities only, picked by shape from lidar; none is a known or recorded site.';
const jobId = {
  job_id: z.string().optional().describe('The job id that scan_area returned. Give this or survey_id, not both.'),
  survey_id: z.string().optional().describe('The survey id that import_survey returned, for the survey across every area. Give this or job_id, not both.'),
};

export function createReportTools(d: { jobs: JobManager; surveys: SurveyManager; decisions: DecisionStore; ensureServer?: () => Promise<LiveServer> } & ReportDeps): Record<string, Tool> {
  const { jobs, surveys } = d;
  const need = (id: string): Job | ToolResult => jobs.get(id) ?? fail(`No scan job ${id}. Use list_jobs to see the jobs on this Mac.`);
  const isJob = (x: Job | ToolResult): x is Job => 'tiles' in x;
  /** The scan or the survey asked for: exactly one of job_id and survey_id. */
  const which = (a: { job_id?: string; survey_id?: string }): { job: Job } | { survey: Survey } | ToolResult => {
    const hasJob = typeof a.job_id === 'string' && a.job_id.trim() !== '';
    const hasSurvey = typeof a.survey_id === 'string' && a.survey_id.trim() !== '';
    if (hasJob && hasSurvey) return fail('Give either a job_id or a survey_id, not both.');
    if (!hasJob && !hasSurvey) return fail('Give a job_id for one scan or a survey_id for a survey.');
    if (hasSurvey) {
      const sv = surveys.get(a.survey_id!.trim());
      return sv ? { survey: sv } : fail(`No survey ${a.survey_id}. Use survey_status to see the surveys on this Mac.`);
    }
    const j = need(a.job_id!.trim());
    return isJob(j) ? { job: j } : j;
  };
  const isResult = (x: object): x is ToolResult => 'content' in x;

  /** write_report for a survey: survey.html in the survey's folder, and a short answer with the survey map. */
  const surveyReport = async (sv: Survey, a: { top?: number; coordinates?: boolean }): Promise<ToolResult> => {
    const folder = surveys.folder(sv.id);
    const map = composeSurveyMap(sv, jobs, surveys).image;
    const data = await buildSurveyData(sv, jobs, surveys, d.decisions, d, { top: a.top ?? 10, coordinates: a.coordinates ?? true, map: encodePng(map) });
    const file = join(folder, 'survey.html');
    try {
      mkdirSync(folder, { recursive: true });
      writeFileSync(file, reportPage({ mode: 'file', data }));
    } catch (e) { return fail(`The survey report could not be saved: ${e instanceof Error ? e.message : String(e)}`); }
    const f = data.facts as SurveyFacts;
    const n = Object.keys(data.details).length;
    const note = sv.state === 'running' ? ' The survey is still running, so this report is partial.' : '';
    const small = b64(encodePng(shrink(map, CHAT_OVERVIEW_PX)));
    return {
      content: [
        text(`Survey report written to ${file}: ${f.read} of ${f.tiles} tiles read across ${sv.areas.length} ${sv.areas.length === 1 ? 'area' : 'areas'}, ${f.possibilities} possibilities, ${f.strong} scoring ${STRONG_SCORE} or more, ${f.reviewed} reviewed.${note} The page shows the survey map, every area's picks in one ranked list, and the top ${n} in full. ${POSSIBLE} Show the user the survey map below; open_report with this survey_id opens the page to review the picks.`),
        { type: 'image', data: small, mimeType: 'image/png' },
      ],
    };
  };

  return {
    write_report: {
      title: 'Write the report',
      description: 'Write the report for a scan and show it in the chat: the report text, the overview map and the top candidate sheets (hillshade, openness and contours). Also saves report.md, an interactive report.html, overview.png and the sheets in the job folder on this Mac. report.html is one self-contained page: the map and the ranked list side by side, a slider that fades a USDA aerial photo over the lidar, and for each top possibility its three views, score parts, evidence and a 3D view of the lidar points. With survey_id in place of job_id it writes survey.html in the survey folder: the run summary with one bar per area, the survey map, and every area\'s picks in one ranked list. Nothing is uploaded. Use open_report to open the interactive page.',
      inputSchema: {
        ...jobId,
        top: z.number().int().min(0).max(30).optional().describe('How many candidate sheets to draw and save, and how many possibilities the page shows in full (default 10)'),
        show: z.number().int().min(0).max(MAX_SHOWN).optional().describe(`How many of those sheets to show in the chat (default 5, at most ${MAX_SHOWN})`),
        coordinates: z.boolean().optional().describe('Put each possibility\'s latitude and longitude in report.html (default true). With false the page holds no coordinates at all and no lidar project name; the scan, survey and area names stay, so use write_showcase for a page to show others.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      async handler(a) {
        const w = which(a);
        if (isResult(w)) return w;
        if ('survey' in w) return surveyReport(w.survey, a);
        const j = w.job;
        const c = jobs.candidates(j.id);
        const folder = jobs.folder(j.id);
        const ov = composeOverview(j, c, (i) => jobs.overview(j.id, i));
        const ovPng = encodePng(ov);
        writeFileSync(join(folder, 'overview.png'), ovPng);
        const sheets = new Map<number, Uint8Array>();
        const want = Math.min(a.top ?? 10, c.length);
        if (want) mkdirSync(join(folder, 'sheets'), { recursive: true });
        // The page's pictures, aerial and points are gathered while the sheets are drawn.
        // The decisions as they stand go into the file, which shows them read-only.
        const building = buildScanData(j, c, folder, d, { top: want, coordinates: a.coordinates ?? true, decisions: d.decisions.all(j.id), klss: klssOf(jobs, surveys) });
        // Sheets are drawn a few at a time, and one that stalls is left out, so the report always arrives.
        const queue = c.slice(0, want);
        const drawn = new Map<number, Uint8Array>();
        let late = 0;
        const limit = d.sheetTimeoutMs ?? SHEET_TIMEOUT_MS;
        let stalled = 0;
        await Promise.all(Array.from({ length: Math.min(SHEETS_AT_ONCE, queue.length) }, async () => {
          for (let x = queue.shift(); x; x = queue.shift()) {
            // Once more than a full round has stalled in a row the service is plainly down; the rest are left for another try.
            if (stalled > SHEETS_AT_ONCE) { late++; continue; }
            const t0 = Date.now();
            const img = await orNull(d.views(x), limit);
            if (!img) { if (Date.now() - t0 >= limit - 5) { late++; stalled++; } continue; }
            stalled = 0;
            const png = encodePng(img);
            writeFileSync(join(folder, 'sheets', `candidate-${x.rank}.png`), png);
            drawn.set(x.rank, png);
          }
        }));
        for (const x of c.slice(0, want)) if (drawn.has(x.rank)) sheets.set(x.rank, drawn.get(x.rank)!);
        const data = await building;
        const ranks = [...sheets.keys()];
        const md = buildReport(j, c, { top: Math.max(want, Math.min(20, c.length)), sheets: ranks });
        writeFileSync(join(folder, 'report.md'), md);
        writeFileSync(join(folder, 'report.html'), reportPage({ mode: 'file', data }));
        const note = (j.state === 'running' ? ' The scan is still running, so this report is partial.' : '')
          + (late ? ` ${late} sheet${late > 1 ? 's' : ''} could not be drawn in time because the lidar service was slow; ask for the report again to add ${late > 1 ? 'them' : 'it'}.` : '');
        const small = b64(encodePng(shrink(ov, CHAT_OVERVIEW_PX)));
        const content: Content[] = [
          text(`Report written to ${folder}: report.md, report.html (interactive), overview.png and ${sheets.size} candidate sheets.${note} ${POSSIBLE} Show the user the report below and the images that follow; open_report opens the interactive page in the browser.`),
          text(md),
          { type: 'image', data: small, mimeType: 'image/png' },
        ];
        // Sheets go in best first until the chat's picture budget is used.
        let used = small.length, shown = 0;
        for (const r of ranks.slice(0, Math.min(a.show ?? 5, MAX_SHOWN))) {
          const img = b64(sheets.get(r)!);
          if (used + img.length > CHAT_IMAGE_BUDGET) break;
          used += img.length; shown++;
          content.push(text(`Possibility #${r}: hillshade, openness, 0.25 m contours.`), { type: 'image', data: img, mimeType: 'image/png' });
        }
        if (ranks.length > shown) content.push(text(`${ranks.length - shown} more sheets are in ${join(folder, 'sheets')}; candidate_views shows any rank here.`));
        return { content };
      },
    },

    write_showcase: {
      title: 'Write the showcase',
      description: 'Write showcase.html for a scan, or with survey_id for a survey across every area: a self-contained picture page of its best possibilities, one chapter per pick with the hillshade, openness, contours, an aerial photo swipe and the 3D view, a Print version for paper, and its main doubt. Use this tool for any showcase, picture page, gallery or write-up page of scan results; never build one by hand. By default the chapters are the picks kept in the report (Keep), best first; with nothing kept, the top five by score, marked as not reviewed. picks takes a rule instead: min_score, limit and ranks. doubts sets the main doubt of a pick, keyed by rank, unless a note saved with that pick says otherwise. Coordinates are left out unless include_coordinates is true; set title too so a scan name does not give the place away. For a survey the ranks are its overall ranks (as survey_candidates gives them), the kept picks come from every area, and the hero is the survey map. Saved in the scan\'s folder, or the survey\'s, on this Mac and opened in the browser; nothing is uploaded.',
      inputSchema: {
        ...jobId,
        picks: z.union([
          z.literal('kept'),
          z.object({
            min_score: z.number().min(0).max(100).optional().describe('Only picks scoring at least this'),
            limit: z.number().int().min(1).max(MAX_CHAPTERS).optional().describe(`At most this many chapters (at most ${MAX_CHAPTERS})`),
            ranks: z.array(z.number().int().min(1)).max(MAX_CHAPTERS * 4).optional().describe('Only these ranks (overall ranks for a survey)'),
          }),
        ]).optional().describe('Which picks become chapters: "kept" (the default) or a rule.'),
        doubts: z.record(z.string(), z.string().max(400)).optional().describe('The main doubt to print for a pick, keyed by its rank, e.g. {"3": "Could be spoil from the pond"}'),
        title: z.string().max(120).optional().describe('The page title. Without coordinates the default is "Scan of <date>" ("Survey of <date>" for a survey), which names no place.'),
        include_coordinates: z.boolean().optional().describe('Put each chapter\'s latitude and longitude, the scan or survey name and the lidar project name in the file (default false).'),
        open: z.boolean().optional().describe('Open the page in the browser when it is written (default true)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      async handler(a) {
        const w = which(a);
        if (isResult(w)) return w;
        const coordinates = a.include_coordinates === true;
        const rule: PickRule | undefined = a.picks;
        const what = 'survey' in w ? 'survey' : 'scan';
        const out = 'survey' in w
          ? await writeSurveyShowcase(w.survey, jobs, surveys, d.decisions, d, { rule, doubts: a.doubts, title: a.title, coordinates })
          : await writeShowcase(w.job, jobs.candidates(w.job.id), jobs.folder(w.job.id), d, {
            decisions: d.decisions.all(w.job.id), rule, doubts: a.doubts, title: a.title, coordinates, klss: klssOf(jobs, surveys),
          });
        if ('error' in out) return fail(out.error);
        if ('nothing' in out) {
          if (out.nothing === 'empty') return { content: [text(what === 'survey' ? SURVEY_SHOWCASE_EMPTY : SHOWCASE_EMPTY)] };
          return { content: [text(what === 'survey'
            ? 'No possibility in this survey matches that rule, so no showcase was written. survey_candidates shows the scores and overall ranks there are.'
            : 'No possibility in this scan matches that rule, so no showcase was written. list_candidates shows the scores and ranks there are.')] };
        }
        const n = out.chapters;
        const said = !out.reviewed
          ? `Nothing has been kept yet, so these are the top ${wordsFor(n).toLowerCase()} by score and are not reviewed.`
          : rule && rule !== 'kept' ? 'They are the picks that match the rule given.' : what === 'survey' ? 'They are the picks kept in the report, from every area, best first.' : 'They are the picks kept in the report, best first.';
        let opened = '';
        if (a.open !== false) {
          if (!d.open) opened = ' This connector cannot open the browser here.';
          else {
            try { await d.open(out.file); opened = ' Opened it in the browser.'; } catch { opened = ' It could not be opened in the browser from here.'; }
          }
        }
        const lines = [`Showcase written to ${out.file} with ${n} ${n === 1 ? 'chapter' : 'chapters'}. ${said}${opened} ${POSSIBLE}`];
        if (!coordinates) lines.push(SHOWCASE_ANON);
        return { content: [text(lines.join(' '))] };
      },
    },

    open_report: {
      title: 'Open the interactive report',
      description: 'Open a scan\'s interactive report, or with survey_id a survey\'s across every area, in the default browser on this Mac, served by the connector\'s page server (the same one as the live view): the map and a ranked, sortable list, an aerial photo slider, and for every possibility its three views, score parts and a 3D view of the lidar points, loaded on demand. Keep, Not sure and Reject (with a reason) are saved in the scan\'s folder as decisions.json (for a survey, in the folder of the area scan each pick belongs to); list_candidates and review_export read them. The page is only reachable from this Mac, at a private address, and loads nothing from the internet. If the page server cannot start, it opens the saved report.html (survey.html for a survey) instead, which is read-only.',
      inputSchema: jobId,
      annotations: { readOnlyHint: true, openWorldHint: false },
      async handler(a) {
        const w = which(a);
        if (isResult(w)) return w;
        const id = 'survey' in w ? w.survey.id : w.job.id;
        const name = 'survey' in w ? w.survey.name : w.job.name;
        let url: string | null = null;
        if (d.ensureServer) {
          try { url = (await d.ensureServer()).reportUrl(id); } catch { url = null; }
        }
        if (url) {
          // The address carries the page server's token, so it is opened but never put in the chat.
          if (!d.open) return fail('This connector cannot open the browser here.');
          try { await d.open(url); } catch { return fail('The report is being served on this Mac but could not be opened in the browser from here. Try again in a moment.'); }
          const where = 'survey' in w ? 'in the folder of the area scan each pick belongs to' : 'in the scan\'s folder';
          return { content: [text(`Opened the report of ${name} in the browser. Keep, Not sure and Reject are saved ${where} as you go. The page is only reachable from this Mac. ${POSSIBLE}`)] };
        }
        const file = 'survey' in w ? join(surveys.folder(id), 'survey.html') : join(jobs.folder(id), 'report.html');
        const why = d.ensureServer ? 'The page server could not be started on this Mac, so decisions cannot be saved just now. ' : '';
        const thisOne = 'survey' in w ? 'this survey' : 'this scan';
        if (!existsSync(file)) return fail(`${why}There is no saved report for ${thisOne} either. Run write_report first, or try again in a moment.`);
        if (!d.open) return fail(`${why}This connector cannot open files here. The saved report is at ${file}.`);
        try { await d.open(file); } catch { return fail(`${why}Could not open the saved report. It is at ${file}.`); }
        return { content: [text(`${why}Opened the saved report ${file} in the browser. It is a read-only snapshot from the last write_report. ${POSSIBLE}`)] };
      },
    },
  };
}
