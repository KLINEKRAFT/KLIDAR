// The connector's tools as plain handlers, so tests can call them without a transport.
// Read-only toward KLIDAR's data: nothing here touches the app's database, and every file stays on this Mac.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { JobManager, Job, JobCandidate } from './jobs.js';
import { encodePng, shrink, type Raster } from './png.js';
import { composeOverview } from './overview.js';
import { buildReport, candidateLine } from './report.js';
import { buildReportHtml, type ReliefPatch } from './reportHtml.js';
import type { PointPatch } from './lidarPoints.js';
import { ENGINE_VERSION } from '../src/scan/pipeline.js';

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
export interface ToolResult { content: Content[]; isError?: boolean; [k: string]: unknown }

export interface Tool {
  title: string;
  description: string;
  inputSchema: z.ZodRawShape;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handler(args: any): Promise<ToolResult>;
}

export interface ToolDeps {
  /** Hillshade, openness and contours around one candidate; null when the lidar cannot be read. */
  views(c: JobCandidate): Promise<Raster | null>;
  /** A small square of ground heights around one candidate, for the 3D view in the interactive report. */
  relief?(c: JobCandidate): Promise<ReliefPatch | null>;
  /** Longest one sheet may take before it is left out. */
  sheetTimeoutMs?: number;
  /** The lidar points around one candidate, for the 3D view in the interactive report; null when there are none. */
  points?(c: JobCandidate): Promise<PointPatch | null>;
  /** Longest the report waits for all the points together before going on without the rest. */
  pointsBudgetMs?: number;
  /** Open a file on this Mac in its default app (the browser, for report.html). */
  open?(path: string): Promise<void>;
}

/** Most candidate sheets put in the chat by write_report; the rest are in the folder. */
export const MAX_SHOWN = 6;
/** Longest side of the overview copy sent to the chat; the saved overview.png keeps full size. */
export const CHAT_OVERVIEW_PX = 560;
/** Most picture data (base64 characters) sent in one answer, so the chat can carry it. */
export const CHAT_IMAGE_BUDGET = 800_000;

/** Longest one candidate sheet may take; the lidar index sometimes stalls for a minute. */
export const SHEET_TIMEOUT_MS = 25_000;
const SHEETS_AT_ONCE = 3;

/** The work's result, or null once ms have passed. */
const orNull = <T>(work: Promise<T | null>, ms: number): Promise<T | null> => new Promise((done) => {
  const timer = setTimeout(() => done(null), ms);
  work.then((v) => { clearTimeout(timer); done(v); }, () => { clearTimeout(timer); done(null); });
});

/** Longest write_report waits for lidar points before finishing without the rest. */
export const POINTS_BUDGET_MS = 40_000;
const POINTS_AT_ONCE = 3;

/** Read the points of several candidates, a few at a time, and stop waiting when the time is up. */
async function gatherPoints(list: JobCandidate[], deps: ToolDeps): Promise<Map<number, PointPatch>> {
  const got = new Map<number, PointPatch>();
  if (!deps.points || !list.length) return got;
  const queue = [...list];
  let open = true;
  const worker = async () => {
    for (let x = queue.shift(); x && open; x = queue.shift()) {
      const p = await deps.points!(x).catch(() => null);
      if (p && open) got.set(x.rank, p);
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(POINTS_AT_ONCE, list.length) }, worker)),
    new Promise<void>((done) => { timer = setTimeout(done, deps.pointsBudgetMs ?? POINTS_BUDGET_MS); }),
  ]);
  open = false;
  clearTimeout(timer);
  return got;
}

const text = (t: string): Content => ({ type: 'text', text: t });
const image = (r: Raster): Content => ({ type: 'image', data: Buffer.from(encodePng(r)).toString('base64'), mimeType: 'image/png' });
const fail = (t: string): ToolResult => ({ content: [text(t)], isError: true });
const POSSIBLE = 'These are possibilities only, picked by shape from lidar; none is a known or recorded site.';

const progress = (j: Job) => `${j.done.length + j.failed.length} of ${j.tiles} tiles${j.failed.length ? ` (${j.failed.length} could not be read)` : ''}`;
const jobId = { job_id: z.string().describe('The job id that scan_area returned.') };

/** Says which look-alike checks could not be reached, so two runs of one area that differ can be explained. Empty when none were missed. */
export function checksLine(skipped: Record<string, number> | undefined): string {
  const parts = Object.entries(skipped ?? {}).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k} (${n} tile${n === 1 ? '' : 's'})`);
  return parts.length ? `Look-alike checks that could not be reached: ${parts.join(', ')}. Scores there can run high; scanning again later may change them.` : '';
}

export function createTools(jobs: JobManager, deps: ToolDeps): Record<string, Tool> {
  const need = (id: string): Job | ToolResult => jobs.get(id) ?? fail(`No scan job ${id}. Use list_jobs to see the jobs on this Mac.`);
  const isJob = (x: Job | ToolResult): x is Job => 'tiles' in x;

  return {
    scan_area: {
      title: 'Scan an area for possible mounds',
      description: 'Start a background KLIDAR scan of a lng/lat box (up to 3000 km2) in USGS 1 m lidar. Returns at once with a job id and an estimate; check progress with scan_status. Results are possibilities only, saved on this Mac.',
      inputSchema: {
        west: z.number().describe('West edge, degrees longitude'),
        south: z.number().describe('South edge, degrees latitude'),
        east: z.number().describe('East edge, degrees longitude'),
        north: z.number().describe('North edge, degrees latitude'),
        name: z.string().optional().describe('A short name for the job folder'),
        min_score: z.number().min(0).max(100).optional().describe('Lowest score kept (default 50)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      async handler(a) {
        const r = jobs.start({ west: a.west, south: a.south, east: a.east, north: a.north }, { name: a.name, minScore: a.min_score });
        if ('error' in r) return fail(r.error);
        const j = r.data;
        return { content: [text(`Started job ${j.id}: ${j.tiles} tiles, about ${j.estimateMin} min. It runs in the background while Claude Desktop is open and resumes if it is reopened. Check it with scan_status. Results are saved in ${jobs.folder(j.id)}.`)] };
      },
    },

    scan_status: {
      title: 'Scan progress',
      description: 'Progress of a scan job and its top possibilities so far. When the scan is done, also returns the overview map image.',
      inputSchema: jobId,
      annotations: { readOnlyHint: true },
      async handler(a) {
        const j = need(a.job_id);
        if (!isJob(j)) return j;
        const c = jobs.candidates(j.id);
        const lines = [`Job ${j.id} (${j.name}): ${j.state}, ${progress(j)}. Engine ${j.engine}.`, `${c.length} possibilities so far; ${c.filter((x) => x.score >= 60).length} score 60 or more. ${POSSIBLE}`];
        const none = j.noLidar ?? 0;
        lines.push(`Tiles: ${j.done.length - none} scanned, ${none} with no 1 m lidar, ${j.failed.length} could not be read, ${j.tiles - j.done.length - j.failed.length} to go.`);
        const pace = jobs.pace(j.id);
        if (pace) lines.push(`Pace so far: ${pace.perMin < 10 ? pace.perMin.toFixed(1) : Math.round(pace.perMin)} tiles a minute, about ${pace.minLeft} min left at that pace.`);
        if (j.state === 'running') lines.push('Ranks can still change while the scan runs.');
        else if (j.engine !== ENGINE_VERSION) lines.push(`This scan ran on an older engine (current is ${ENGINE_VERSION}), so its scores are not comparable with newer scans. rescan_area scans the same ground again on the current engine.`);
        if (checksLine(j.skipped)) lines.push(checksLine(j.skipped));
        else if (j.skipped) lines.push(`Look-alike checks: all reached${j.state === 'running' ? ' so far' : ''}. A look-alike of "Unknown" means none of them matched.`);
        if (c.length) lines.push('', 'Top possibilities:', ...c.slice(0, 10).map(candidateLine));
        const content: Content[] = [text(lines.join('\n'))];
        if (j.state !== 'running' && c.length) content.push(image(shrink(composeOverview(j, c, (i) => jobs.overview(j.id, i)), CHAT_OVERVIEW_PX)));
        return { content };
      },
    },

    list_jobs: {
      title: 'Scan jobs on this Mac',
      description: 'The KLIDAR scan jobs saved on this Mac, newest first. Archived jobs are left out unless archived is true.',
      inputSchema: { archived: z.boolean().optional().describe('true to list the archived jobs instead') },
      annotations: { readOnlyHint: true },
      async handler(a) {
        const list = a?.archived ? jobs.list(true).filter((j) => j.archived) : jobs.list();
        if (!list.length) return { content: [text(a?.archived ? 'Nothing is archived.' : 'No scan jobs yet. Start one with scan_area.')] };
        return { content: [text(list.map((j) => `${j.id}  ${j.name}  ${j.state}  ${progress(j)}  ${jobs.candidates(j.id).length} possibilities  engine ${j.engine}${j.engine === ENGINE_VERSION ? '' : ' (older)'}`).join('\n'))] };
      },
    },

    list_candidates: {
      title: 'List possibilities',
      description: 'Possibilities from a scan job, best first, with score, position, size, likely look-alike and evidence.',
      inputSchema: {
        ...jobId,
        min_score: z.number().optional().describe('Only list these scores and up'),
        limit: z.number().int().min(1).max(500).optional().describe('How many to list (default 50)'),
      },
      annotations: { readOnlyHint: true },
      async handler(a) {
        const j = need(a.job_id);
        if (!isJob(j)) return j;
        const c = jobs.candidates(j.id).filter((x) => x.score >= (a.min_score ?? 0)).slice(0, a.limit ?? 50);
        return { content: [text([`${c.length} possibilities from ${j.name}. ${POSSIBLE}`, '', ...c.map(candidateLine)].join('\n'))] };
      },
    },

    candidate_views: {
      title: 'Look at possibilities',
      description: 'Images of up to 6 possibilities by rank: hillshade, openness and 0.25 m contours side by side, with the rise circled. Reads the lidar again around each one.',
      inputSchema: { ...jobId, ranks: z.array(z.number().int().min(1)).min(1).describe('Ranks from list_candidates, at most 6') },
      annotations: { readOnlyHint: true, openWorldHint: true },
      async handler(a) {
        const j = need(a.job_id);
        if (!isJob(j)) return j;
        if (a.ranks.length > 6) return fail('Ask for at most 6 at a time.');
        const all = jobs.candidates(j.id);
        const content: Content[] = [text(`Left to right: hillshade, openness, 0.25 m contours. ${POSSIBLE}`)];
        let used = 0;
        const left: number[] = [];
        for (const r of a.ranks as number[]) {
          const c = all[r - 1];
          if (!c) { content.push(text(`#${r}: no such rank.`)); continue; }
          if (left.length) { left.push(r); continue; }
          const img = await deps.views(c);
          const shot = img ? image(img) : null;
          // One picture always goes through; after that the chat's picture budget decides.
          if (shot && shot.type === 'image' && used && used + shot.data.length > CHAT_IMAGE_BUDGET) { left.push(r); continue; }
          if (shot && shot.type === 'image') used += shot.data.length;
          content.push(text(candidateLine(c)), shot ?? text(`#${r}: the lidar could not be read just now.`));
        }
        if (left.length) content.push(text(`These pictures filled the chat's limit. Ask again for rank${left.length > 1 ? 's' : ''} ${left.join(', ')}.`));
        return { content };
      },
    },

    write_report: {
      title: 'Write the report',
      description: 'Write the report for a scan and show it in the chat: the report text, the overview map and the top candidate sheets (hillshade, openness and contours). Also saves report.md, an interactive report.html (ranked list with score bars and a 3D view of the lidar points around each top possibility, as on the phone), overview.png and the sheets in the job folder on this Mac. Nothing is uploaded. Use open_report to open the interactive page.',
      inputSchema: {
        ...jobId,
        top: z.number().int().min(0).max(30).optional().describe('How many candidate sheets to draw and save (default 10)'),
        show: z.number().int().min(0).max(MAX_SHOWN).optional().describe(`How many of those sheets to show in the chat (default 5, at most ${MAX_SHOWN})`),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      async handler(a) {
        const j = need(a.job_id);
        if (!isJob(j)) return j;
        const c = jobs.candidates(j.id);
        const folder = jobs.folder(j.id);
        const ov = composeOverview(j, c, (i) => jobs.overview(j.id, i));
        const ovPng = encodePng(ov);
        writeFileSync(join(folder, 'overview.png'), ovPng);
        const sheets = new Map<number, Uint8Array>();
        const relief = new Map<number, ReliefPatch>();
        const want = Math.min(a.top ?? 10, c.length);
        if (want) mkdirSync(join(folder, 'sheets'), { recursive: true });
        // The points are read while the sheets are drawn.
        const reading = gatherPoints(c.slice(0, want), deps);
        // Sheets are drawn a few at a time, and one that stalls is left out, so the report always arrives.
        const queue = c.slice(0, want);
        const drawn = new Map<number, Uint8Array>();
        let late = 0;
        const limit = deps.sheetTimeoutMs ?? SHEET_TIMEOUT_MS;
        let stalled = 0;
        await Promise.all(Array.from({ length: Math.min(SHEETS_AT_ONCE, queue.length) }, async () => {
          for (let x = queue.shift(); x; x = queue.shift()) {
            // Once more than a full round has stalled in a row the service is plainly down; the rest are left for another try.
            if (stalled > SHEETS_AT_ONCE) { late++; continue; }
            const t0 = Date.now();
            const img = await orNull(deps.views(x), limit);
            if (!img) { if (Date.now() - t0 >= limit - 5) { late++; stalled++; } continue; }
            stalled = 0;
            const png = encodePng(img);
            writeFileSync(join(folder, 'sheets', `candidate-${x.rank}.png`), png);
            drawn.set(x.rank, png);
            const r = deps.relief ? await orNull(deps.relief(x), limit) : null;
            if (r) relief.set(x.rank, r);
          }
        }));
        for (const x of c.slice(0, want)) if (drawn.has(x.rank)) sheets.set(x.rank, drawn.get(x.rank)!);
        const points = await reading;
        const ranks = [...sheets.keys()];
        const md = buildReport(j, c, { top: Math.max(want, Math.min(20, c.length)), sheets: ranks });
        writeFileSync(join(folder, 'report.md'), md);
        writeFileSync(join(folder, 'report.html'), buildReportHtml(j, c, { overview: ovPng, sheets, relief, points }));
        const note = (j.state === 'running' ? ' The scan is still running, so this report is partial.' : '')
          + (late ? ` ${late} sheet${late > 1 ? 's' : ''} could not be drawn in time because the lidar service was slow; ask for the report again to add ${late > 1 ? 'them' : 'it'}.` : '');
        const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
        const small = b64(encodePng(shrink(ov, CHAT_OVERVIEW_PX)));
        const content: Content[] = [
          text(`Report written to ${folder}: report.md, report.html (interactive), overview.png and ${sheets.size} candidate sheets.${note} ${POSSIBLE} Show the user the report below and the images that follow; open_report opens the interactive page in the browser.`),
          text(md),
          { type: 'image', data: small, mimeType: 'image/png' },
        ];
        // Sheets go in best first until the chat's picture budget is used.
        let used = small.length, shown = 0;
        for (const r of ranks.slice(0, Math.min(a.show ?? 5, MAX_SHOWN))) {
          const data = b64(sheets.get(r)!);
          if (used + data.length > CHAT_IMAGE_BUDGET) break;
          used += data.length; shown++;
          content.push(text(`Possibility #${r}: hillshade, openness, 0.25 m contours.`), { type: 'image', data, mimeType: 'image/png' });
        }
        if (ranks.length > shown) content.push(text(`${ranks.length - shown} more sheets are in ${join(folder, 'sheets')}; candidate_views shows any rank here.`));
        return { content };
      },
    },

    open_report: {
      title: 'Open the interactive report',
      description: 'Open a scan\'s interactive report (report.html) in the default browser on this Mac: a ranked, sortable list with score bars, the overview map and a 3D view of the lidar points around each top possibility. The page is a local file and loads nothing from the internet. Run write_report first.',
      inputSchema: jobId,
      annotations: { readOnlyHint: true, openWorldHint: false },
      async handler(a) {
        const j = need(a.job_id);
        if (!isJob(j)) return j;
        const file = join(jobs.folder(j.id), 'report.html');
        if (!existsSync(file)) return fail('There is no interactive report for this scan yet. Run write_report first.');
        if (!deps.open) return fail(`This connector cannot open files here. The report is at ${file}.`);
        try { await deps.open(file); } catch { return fail(`Could not open the report. It is at ${file}.`); }
        return { content: [text(`Opened ${file} in the browser. ${POSSIBLE}`)] };
      },
    },

    resume_scan: {
      title: 'Resume a scan',
      description: 'Carry on with a stopped or interrupted scan job, and try again any tiles that could not be read. Tiles already scanned are not scanned again.',
      inputSchema: jobId,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      async handler(a) {
        const j = need(a.job_id);
        if (!isJob(j)) return j;
        const r = jobs.resume(j.id);
        if ('error' in r) return fail(r.error);
        const left = j.tiles - j.done.length;
        return { content: [text(`Resumed ${j.id}: ${left} tiles to go, about ${jobs.estimateMin(left)} min. Check it with scan_status.`)] };
      },
    },

    rescan_area: {
      title: 'Scan the same area again',
      description: 'Start a new scan of the same ground as an earlier scan job, on the current engine, with the same name, outline and lowest score. Use it for a scan marked as run on an older engine. The earlier scan and its report are kept.',
      inputSchema: jobId,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      async handler(a) {
        const old = need(a.job_id);
        if (!isJob(old)) return old;
        if (old.state === 'running') return fail('That scan is still running; wait for it or stop it first.');
        const r = jobs.start(old.area, { name: old.name, minScore: old.minScore, ring: old.ring });
        if ('error' in r) return fail(r.error);
        const j = r.data;
        return { content: [text(`Started job ${j.id}: the same area as ${old.id} (engine ${old.engine}), now on engine ${j.engine}. ${j.tiles} tiles, about ${j.estimateMin} min. Check it with scan_status. The earlier scan is kept; archive_scans puts it out of sight.`)] };
      },
    },

    cancel_scan: {
      title: 'Stop a scan',
      description: 'Stop a running scan job after the tiles in progress. What was found so far is kept.',
      inputSchema: jobId,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async handler(a) {
        const r = jobs.cancel(a.job_id);
        if ('error' in r) return fail(r.error);
        return { content: [text(`Stopping ${a.job_id}. Results so far are kept.`)] };
      },
    },
  };
}
