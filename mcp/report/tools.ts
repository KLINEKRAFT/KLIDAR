// write_report and open_report: the report for one scan, in the chat and as a self-contained report.html.
// The chat answer, report.md, overview.png and the sheets are drawn as before; the page gets clean pictures
// (no baked rings or numbers), the panels as separate layers, and an aerial photo where one arrives in time.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { DecisionStore } from '../decisions.js';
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
import { factsFor, summarise, REJECT_REASONS, type DecisionCounts, type DecisionKind, type PickDetail, type ReportData } from './data.js';
import { aerialOf, panelPngs, pickAerialUrl, pickDetail, readPickLidar, type PickLidar } from './pick.js';
import { reportPage } from './page.js';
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

type Gathered = Partial<PickLidar>;

/**
 * The file-mode data for one scan: the clean overview, every pick's summary, and for the top `top` picks
 * their panels, aerial photo, relief and points. Panels and points are read a few at a time. Every aerial
 * request starts at once and they share one budget; photos kept in the folder are always used, and anything
 * not in by the budget is left out, so the report always arrives.
 */
export async function buildScanData(job: Job, cands: JobCandidate[], folder: string, deps: ReportDeps, o: { top: number; coordinates: boolean; decisions?: Decisions }): Promise<ReportData> {
  const aerial = aerialOf(deps);
  const limit = deps.sheetTimeoutMs ?? SHEET_TIMEOUT_MS;
  const aerialBy = Date.now() + (deps.aerialBudgetMs ?? AERIAL_BUDGET_MS);
  // A photo already kept in the folder is always used; only new requests are held to the budget.
  const inTime = (name: string, url: string): Promise<Uint8Array | null> => {
    const kept = readCachedAerial(folder, name);
    if (kept) return Promise.resolve(kept);
    const left = aerialBy - Date.now();
    if (left <= 0) return Promise.resolve(null);
    let work: Promise<Uint8Array | null>;
    try { work = aerial(folder, name, url); } catch { return Promise.resolve(null); }
    return orNull(work, left);
  };

  const clean = composeOverview(job, cands, (i) => readTileOverview(folder, i), 30, false);
  const detailed = cands.slice(0, Math.max(0, Math.min(o.top, cands.length)));
  // Every aerial request starts now, under the one budget: a pick's window is known without its lidar,
  // so a slow lidar read does not push its photo past the deadline.
  const photos = Promise.all([
    inTime('overview', aerialUrlForArea(job.area, clean.w, clean.h)),
    ...detailed.map((x) => inTime(pickId(job.id, x), pickAerialUrl(x))),
  ]);

  const got = new Map<number, Gathered>();
  const queue = [...detailed];
  let stalled = 0;
  const worker = async () => {
    for (let x = queue.shift(); x; x = queue.shift()) {
      const g: Gathered = {};
      got.set(x.rank, g);
      // Once more than a full round has stalled in a row the lidar service is plainly down.
      if (stalled > DETAILS_AT_ONCE) continue;
      const t0 = Date.now();
      const read = await readPickLidar(x, deps, limit);
      if (!read) { if (Date.now() - t0 >= limit - 5) stalled++; continue; }
      stalled = 0;
      Object.assign(g, read);
    }
  };
  const [, points, [ovPhoto, ...pickPhotos]] = await Promise.all([
    Promise.all(Array.from({ length: Math.min(DETAILS_AT_ONCE, detailed.length) }, worker)),
    gatherPoints(detailed, deps),
    photos,
  ]);
  const details: Record<string, PickDetail> = {};
  detailed.forEach((x, i) => {
    const id = pickId(job.id, x);
    const g = got.get(x.rank) ?? {};
    const pngs = g.panels ? panelPngs(g.panels.panels) : null;
    const photo = pickPhotos[i];
    details[id] = pickDetail(id, x, {
      ...(g.panels ? { ringFrac: g.panels.win.ringFrac } : {}),
      ...(pngs ? { panels: { hillshade: pngUrl(pngs.hillshade), open: pngUrl(pngs.open), contours: pngUrl(pngs.contours) } } : {}),
      ...(photo ? { aerial: jpegUrl(photo) } : {}),
      ...(g.relief ? { relief: g.relief } : {}),
      ...(points.has(x.rank) ? { points: points.get(x.rank)! } : {}),
      ...(o.decisions?.[id]?.note ? { note: o.decisions[id].note } : {}),
      ...(o.coordinates ? { coords: [x.lat, x.lng] as [number, number] } : {}),
    });
  });

  const picks = summarise(job, cands, o.decisions);
  const data: ReportData = {
    kind: 'scan', id: job.id, facts: factsFor(job, cands), overview: pngUrl(encodePng(clean)), aspect: clean.h / clean.w,
    picks, details, reasons: REJECT_REASONS, coordinates: o.coordinates, written: new Date().toISOString(),
  };
  if (o.decisions) {
    // Over the picks still in the scan, as the served page counts them.
    const counts: DecisionCounts = { reviewed: 0, keep: 0, unsure: 0, reject: 0 };
    for (const x of picks) if (x.decision) { counts.reviewed++; counts[x.decision]++; }
    data.counts = counts;
  }
  if (ovPhoto) data.overviewAerial = jpegUrl(ovPhoto);
  return data;
}

const text = (t: string): Content => ({ type: 'text', text: t });
const fail = (t: string): ToolResult => ({ content: [text(t)], isError: true });
const POSSIBLE = 'These are possibilities only, picked by shape from lidar; none is a known or recorded site.';
const jobId = { job_id: z.string().describe('The job id that scan_area returned.') };

export function createReportTools(d: { jobs: JobManager; decisions: DecisionStore; ensureServer?: () => Promise<LiveServer> } & ReportDeps): Record<string, Tool> {
  const { jobs } = d;
  const need = (id: string): Job | ToolResult => jobs.get(id) ?? fail(`No scan job ${id}. Use list_jobs to see the jobs on this Mac.`);
  const isJob = (x: Job | ToolResult): x is Job => 'tiles' in x;

  return {
    write_report: {
      title: 'Write the report',
      description: 'Write the report for a scan and show it in the chat: the report text, the overview map and the top candidate sheets (hillshade, openness and contours). Also saves report.md, an interactive report.html, overview.png and the sheets in the job folder on this Mac. report.html is one self-contained page: the map and the ranked list side by side, a slider that fades a USGS aerial photo over the lidar, and for each top possibility its three views, score parts, evidence and a 3D view of the lidar points. Nothing is uploaded. Use open_report to open the interactive page.',
      inputSchema: {
        ...jobId,
        top: z.number().int().min(0).max(30).optional().describe('How many candidate sheets to draw and save, and how many possibilities the page shows in full (default 10)'),
        show: z.number().int().min(0).max(MAX_SHOWN).optional().describe(`How many of those sheets to show in the chat (default 5, at most ${MAX_SHOWN})`),
        coordinates: z.boolean().optional().describe('Put each possibility\'s latitude and longitude in report.html (default true). With false the page holds no coordinates at all.'),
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
        const want = Math.min(a.top ?? 10, c.length);
        if (want) mkdirSync(join(folder, 'sheets'), { recursive: true });
        // The page's pictures, aerial and points are gathered while the sheets are drawn.
        // The decisions as they stand go into the file, which shows them read-only.
        const building = buildScanData(j, c, folder, d, { top: want, coordinates: a.coordinates ?? true, decisions: d.decisions.all(j.id) });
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

    open_report: {
      title: 'Open the interactive report',
      description: 'Open a scan\'s interactive report in the default browser on this Mac, served by the connector\'s page server (the same one as the live view): the map and a ranked, sortable list, an aerial photo slider, and for every possibility its three views, score parts and a 3D view of the lidar points, loaded on demand. Keep, Not sure and Reject (with a reason) are saved in the scan\'s folder as decisions.json; list_candidates and review_export read them. The page is only reachable from this Mac, at a private address, and loads nothing from the internet. If the page server cannot start, it opens the saved report.html instead, which is read-only.',
      inputSchema: jobId,
      annotations: { readOnlyHint: true, openWorldHint: false },
      async handler(a) {
        const j = need(a.job_id);
        if (!isJob(j)) return j;
        let url: string | null = null;
        if (d.ensureServer) {
          try { url = (await d.ensureServer()).reportUrl(j.id); } catch { url = null; }
        }
        if (url) {
          // The address carries the page server's token, so it is opened but never put in the chat.
          if (!d.open) return fail('This connector cannot open the browser here.');
          try { await d.open(url); } catch { return fail('The report is being served on this Mac but could not be opened in the browser from here. Try again in a moment.'); }
          return { content: [text(`Opened the report of ${j.name} in the browser. Keep, Not sure and Reject are saved in the scan's folder as you go. The page is only reachable from this Mac. ${POSSIBLE}`)] };
        }
        const file = join(jobs.folder(j.id), 'report.html');
        const why = d.ensureServer ? 'The page server could not be started on this Mac, so decisions cannot be saved just now. ' : '';
        if (!existsSync(file)) return fail(`${why}There is no saved report for this scan either. Run write_report first, or try again in a moment.`);
        if (!d.open) return fail(`${why}This connector cannot open files here. The saved report is at ${file}.`);
        try { await d.open(file); } catch { return fail(`${why}Could not open the saved report. It is at ${file}.`); }
        return { content: [text(`${why}Opened the saved report ${file} in the browser. It is a read-only snapshot from the last write_report. ${POSSIBLE}`)] };
      },
    },
  };
}
