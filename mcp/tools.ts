// The connector's tools as plain handlers, so tests can call them without a transport.
// Read-only toward KLIDAR's data: nothing here touches the app's database, and every file stays on this Mac.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { JobManager, Job, JobCandidate } from './jobs.js';
import { encodePng, type Raster } from './png.js';
import { composeOverview } from './overview.js';
import { buildReport, candidateLine } from './report.js';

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
}

const text = (t: string): Content => ({ type: 'text', text: t });
const image = (r: Raster): Content => ({ type: 'image', data: Buffer.from(encodePng(r)).toString('base64'), mimeType: 'image/png' });
const fail = (t: string): ToolResult => ({ content: [text(t)], isError: true });
const POSSIBLE = 'These are possibilities only, picked by shape from lidar; none is a known or recorded site.';

const progress = (j: Job) => `${j.done.length + j.failed.length} of ${j.tiles} tiles${j.failed.length ? ` (${j.failed.length} could not be read)` : ''}`;
const jobId = { job_id: z.string().describe('The job id that scan_area returned.') };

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
        const lines = [`Job ${j.id} (${j.name}): ${j.state}, ${progress(j)}.`, `${c.length} possibilities so far; ${c.filter((x) => x.score >= 60).length} score 60 or more. ${POSSIBLE}`];
        if (j.state === 'running') lines.push('Ranks can still change while the scan runs.');
        if (c.length) lines.push('', 'Top possibilities:', ...c.slice(0, 10).map(candidateLine));
        const content: Content[] = [text(lines.join('\n'))];
        if (j.state !== 'running' && c.length) content.push(image(composeOverview(j, c, (i) => jobs.overview(j.id, i))));
        return { content };
      },
    },

    list_jobs: {
      title: 'Scan jobs on this Mac',
      description: 'The KLIDAR scan jobs saved on this Mac, newest first.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
      async handler() {
        const list = jobs.list();
        if (!list.length) return { content: [text('No scan jobs yet. Start one with scan_area.')] };
        return { content: [text(list.map((j) => `${j.id}  ${j.name}  ${j.state}  ${progress(j)}  ${jobs.candidates(j.id).length} possibilities`).join('\n'))] };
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
        for (const r of a.ranks as number[]) {
          const c = all[r - 1];
          if (!c) { content.push(text(`#${r}: no such rank.`)); continue; }
          content.push(text(candidateLine(c)));
          const img = await deps.views(c);
          content.push(img ? image(img) : text(`#${r}: the lidar could not be read just now.`));
        }
        return { content };
      },
    },

    write_report: {
      title: 'Write the report',
      description: 'Write report.md, overview.png and candidate sheets for the top possibilities into the job folder on this Mac. Returns the folder path and the overview image. Nothing is uploaded.',
      inputSchema: { ...jobId, top: z.number().int().min(0).max(30).optional().describe('How many candidate sheets to draw (default 10)') },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      async handler(a) {
        const j = need(a.job_id);
        if (!isJob(j)) return j;
        const c = jobs.candidates(j.id);
        const folder = jobs.folder(j.id);
        const ov = composeOverview(j, c, (i) => jobs.overview(j.id, i));
        writeFileSync(join(folder, 'overview.png'), encodePng(ov));
        const sheets: number[] = [];
        const want = Math.min(a.top ?? 10, c.length);
        if (want) mkdirSync(join(folder, 'sheets'), { recursive: true });
        for (const x of c.slice(0, want)) {
          const img = await deps.views(x);
          if (!img) continue;
          writeFileSync(join(folder, 'sheets', `candidate-${x.rank}.png`), encodePng(img));
          sheets.push(x.rank);
        }
        writeFileSync(join(folder, 'report.md'), buildReport(j, c, { top: Math.max(want, Math.min(20, c.length)), sheets }));
        const note = j.state === 'running' ? ' The scan is still running, so this report is partial.' : '';
        return { content: [text(`Report written to ${folder} (report.md, overview.png, ${sheets.length} candidate sheets).${note} ${POSSIBLE}`), image(ov)] };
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
