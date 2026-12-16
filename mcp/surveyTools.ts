// Tools for bulk surveys: one file of many areas, queued and scanned on this Mac.
// The file holds locations, so it is only ever read from disk here and never sent or logged.
import { statSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, extname, isAbsolute } from 'node:path';
import { z } from 'zod';
import type { JobManager } from './jobs.js';
import type { Tool, ToolResult } from './tools.js';
import { parseSurvey } from './surveyFile.js';
import { AREAS_AT_ONCE, type Survey, type SurveyCandidate, type SurveyCounts, type SurveyManager } from './surveys.js';
import { checksLine, decisionInput } from './tools.js';
import { describeLine, lookAlikeCell } from './report.js';
import { decisionText, passes, type Decision, type DecisionStore } from './decisions.js';
import { pickId } from './pickId.js';
export { checksLine };

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Rejected areas listed in a tool answer; the count of the rest is given. */
const REJECTED_SHOWN = 20;
const POSSIBLE = 'These are possibilities only, picked by shape from lidar; none is a known or recorded site.';

export interface SurveyToolDeps {
  /** Read the survey file as text; throws an Error whose message can be shown. */
  readFile?(path: string): Promise<string>;
  /** Saved decisions; each pick's is read from its own scan's folder. */
  decisions?: DecisionStore;
}

/** What to tell the person when a file cannot be opened: the path tried, and whether it is missing or blocked. */
export function readFailure(p: string, e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'ENOENT' || code === 'ENOTDIR') return `No file at ${p}. Check the folder and the file name, including the ending.`;
  if (code === 'EPERM' || code === 'EACCES') return `macOS did not allow the connector to read ${p}. Move the file into the KLIDAR Reports folder in Documents and give that path, or allow Claude to use this folder under System Settings, Privacy & Security, Files and Folders.`;
  return `The file at ${p} could not be read.`;
}

/** Read a .json or .geojson file from this Mac, up to 20 MB. A leading ~ means the home folder. */
export async function readSurveyFile(path: string): Promise<string> {
  const t = path.trim();
  const p = t === '~' || t.startsWith('~/') ? join(homedir(), t.slice(1)) : t;
  if (!isAbsolute(p)) throw new Error('Give the full path to the file, for example ~/Documents/areas.json.');
  if (!['.json', '.geojson'].includes(extname(p).toLowerCase())) throw new Error('The file must end in .json or .geojson.');
  let size: number;
  try { size = statSync(p).size; } catch (e) { throw new Error(readFailure(p, e), { cause: e }); }
  if (size > MAX_FILE_BYTES) throw new Error('The file is over 20 MB; split it into smaller files.');
  try { return readFileSync(p, 'utf8'); } catch (e) { throw new Error(readFailure(p, e), { cause: e }); }
}

/** How the areas stand. Once a survey is stopped, the areas in hand are finishing a tile and the rest were never started. */
export function areasLine(state: Survey['state'], c: SurveyCounts): string {
  const end = `${c.failed} with tiles that could not be read, ${c.noLidar} with no 1 m lidar`;
  if (state === 'cancelled') return `${c.areas} areas: ${c.done} done, ${c.running} finishing the tile in hand, ${c.stopped} stopped, ${c.waiting} not started, ${end}.`;
  return `${c.areas} areas: ${c.done} done, ${c.running} running, ${c.waiting} waiting, ${end}.`;
}

const text = (t: string) => ({ type: 'text' as const, text: t });
const fail = (t: string): ToolResult => ({ content: [text(t)], isError: true });
const f5 = (n: number) => n.toFixed(5);
export const surveyLine = (c: SurveyCandidate) => `#${c.overall}  score ${c.score}  ${c.area}  (job ${c.jobId}, #${c.rank} there)  ${f5(c.lat)}, ${f5(c.lng)}  ${describeLine(c)}`;

export function createSurveyTools(surveys: SurveyManager, jobs: JobManager, deps: SurveyToolDeps = {}): Record<string, Tool> {
  const read = deps.readFile ?? readSurveyFile;
  const surveyId = { survey_id: z.string().describe('The survey id that import_survey returned.') };
  const need = (id: string): Survey | ToolResult => surveys.get(id) ?? fail(`No survey ${id}. Use survey_status with no id to see the surveys on this Mac.`);
  const isSurvey = (x: Survey | ToolResult): x is Survey => 'areas' in x;
  const minutes = (tiles: number, areas: number) => Math.max(jobs.estimateMin(tiles), Math.ceil((areas * 15) / AREAS_AT_ONCE / 60));
  const took = (s: Survey) => {
    const sec = Math.max(0, Math.round(((s.finished ? Date.parse(s.finished) : Date.now()) - Date.parse(s.created)) / 1000));
    const t = sec < 90 ? `${sec} s` : `${Math.round(sec / 60)} min`;
    return s.state === 'done' ? `Took ${t}.` : s.state === 'running' ? `Running for ${t}.` : '';
  };
  const summary = (s: Survey) => {
    const c = surveys.counts(s.id);
    const state = s.state === 'cancelled' ? 'stopped' : s.state;
    return `${s.id} (${s.name}): ${state}. ${areasLine(s.state, c)} ${c.tilesRead} of ${c.tiles} tiles read. ${c.candidates} possibilities so far. ${took(s)} ${checksLine(c.skipped)}`.replace(/\s+/g, ' ').trim();
  };

  return {
    import_survey: {
      title: 'Import a bulk survey file',
      description: 'Read one JSON or GeoJSON file on this Mac that lists many areas (each a centre with radius_m, a west/south/east/north box, or an outline), check it, and queue every area for a lidar scan. Without start it only previews: how many areas are usable, which were rejected and why, how many tiles and roughly how long. Call again with start true to begin. The file never leaves this Mac.',
      inputSchema: {
        path: z.string().describe('Full path to the .json or .geojson file on this Mac; ~/ at the start means the home folder'),
        name: z.string().optional().describe('A short name for the survey'),
        min_score: z.number().min(0).max(100).optional().describe('Lowest score kept (default 50, or the file\'s min_score)'),
        start: z.boolean().optional().describe('true to queue and begin scanning; leave out to preview only'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      async handler(a) {
        let raw: string;
        try { raw = await read(a.path); } catch (e) { return fail(e instanceof Error ? e.message : 'The file could not be read.'); }
        const r = parseSurvey(raw);
        if ('error' in r) return fail(r.error);
        const p = r.data;
        const lines = [`${p.areas.length} area${p.areas.length === 1 ? '' : 's'} can be scanned: ${p.tiles} tiles, about ${minutes(p.tiles, p.areas.length)} min, ${AREAS_AT_ONCE} areas at a time.`];
        if (p.rejected.length) {
          lines.push('', `${p.rejected.length} area${p.rejected.length === 1 ? ' was' : 's were'} left out:`);
          for (const x of p.rejected.slice(0, REJECTED_SHOWN)) lines.push(`- entry ${x.index} (${x.name}): ${x.reason}`);
          if (p.rejected.length > REJECTED_SHOWN) lines.push(`- and ${p.rejected.length - REJECTED_SHOWN} more`);
        }
        if (!a.start) {
          lines.push('', 'Nothing has started. Call import_survey again with start true to queue these areas. Areas with no 1 m lidar are only found out once they are scanned.');
          return { content: [text(lines.join('\n'))] };
        }
        const s = surveys.start(p, { name: a.name, minScore: a.min_score });
        lines.push('', `Started survey ${s.id}. It runs in the background while Claude Desktop is open and carries on if it is reopened. Check it with survey_status. Everything is saved in ${surveys.folder(s.id)}. ${POSSIBLE}`);
        return { content: [text(lines.join('\n'))] };
      },
    },

    survey_status: {
      title: 'Bulk survey progress',
      description: 'Progress of a bulk survey: areas done, running, waiting, failed and with no lidar, tiles read and possibilities so far. With no survey_id, lists the surveys on this Mac.',
      inputSchema: { survey_id: z.string().optional().describe('The survey id; leave out to list all surveys') },
      annotations: { readOnlyHint: true },
      async handler(a) {
        if (!a.survey_id) {
          const all = surveys.list();
          return { content: [text(all.length ? all.map(summary).join('\n') : 'No surveys yet. Start one with import_survey.')] };
        }
        const s = need(a.survey_id);
        if (!isSurvey(s)) return s;
        const lines = [summary(s)];
        const bad = s.areas.filter((x) => ['failed', 'no-lidar'].includes(surveys.status(x)));
        if (bad.length) {
          lines.push('', 'Areas needing a look:');
          for (const x of bad.slice(0, REJECTED_SHOWN)) lines.push(`- ${x.name}: ${x.error ?? (surveys.status(x) === 'no-lidar' ? 'no 1 m lidar here' : 'some tiles could not be read; resume_survey tries them again')}`);
          if (bad.length > REJECTED_SHOWN) lines.push(`- and ${bad.length - REJECTED_SHOWN} more`);
        }
        const top = surveys.candidates(s.id).slice(0, 10);
        if (top.length) lines.push('', 'Top possibilities so far:', ...top.map(surveyLine), '', POSSIBLE);
        return { content: [text(lines.join('\n'))] };
      },
    },

    survey_candidates: {
      title: 'Bulk survey possibilities',
      description: 'One ranked list of possibilities across every area of a bulk survey, each with its area name, its job id and rank there (use those with candidate_views or write_report), and the decision saved in that scan\'s report. The decision filter lists only the picks kept, not sure, rejected, or not decided yet. Also saves the full list as survey.md in the survey folder.',
      inputSchema: {
        ...surveyId,
        min_score: z.number().optional().describe('Only list these scores and up'),
        limit: z.number().int().min(1).max(500).optional().describe('How many to list in the chat (default 50)'),
        decision: decisionInput,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async handler(a) {
        const s = need(a.survey_id);
        if (!isSurvey(s)) return s;
        const all = surveys.candidates(s.id).filter((c) => c.score >= (a.min_score ?? 0));
        const file = join(surveys.folder(s.id), 'survey.md');
        const md = [
          `# ${s.name}: possibilities across all areas`, '', summary(s), '', POSSIBLE,
          'Do not dig at or disturb any of these places. The per-area report (write_report) lists the laws that apply and who to tell.',
          'Keep this file private: it holds locations.', '',
          '| # | Score | Area | Job | # in job | Across | High | Look-alike | Lat | Lng |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
          ...all.map((c) => `| ${c.overall} | ${c.score} | ${c.area.replace(/\|/g, '/')} | ${c.jobId} | ${c.rank} | ${Math.round(c.diameter_m)} m | ${c.height_m.toFixed(1)} m | ${lookAlikeCell(c)} | ${f5(c.lat)} | ${f5(c.lng)} |`),
          '',
        ].join('\n');
        writeFileSync(file, md);
        // Each pick's decision is saved with its own scan, so each scan's file is read once.
        const byJob = new Map<string, Record<string, Decision>>();
        const decisionOf = (c: SurveyCandidate): Decision | undefined => {
          if (!deps.decisions) return undefined;
          if (!byJob.has(c.jobId)) byJob.set(c.jobId, deps.decisions.all(c.jobId));
          return byJob.get(c.jobId)![pickId(c.jobId, c)];
        };
        const picked = all.map((c) => ({ c, d: decisionOf(c) })).filter(({ d }) => passes(d, a.decision));
        const shown = picked.slice(0, a.limit ?? 50);
        const head = a.decision
          ? `${picked.length} of ${all.length} possibilities across ${s.areas.length} areas of ${s.name} have that decision; showing ${shown.length}.`
          : `${all.length} possibilities across ${s.areas.length} areas of ${s.name}; showing ${shown.length}.`;
        const lines = shown.map(({ c, d }) => [surveyLine(c), decisionText(d)].filter(Boolean).join('  '));
        return { content: [text([`${head} ${POSSIBLE}`, `The full list is saved at ${file}.`, '', ...lines].join('\n'))] };
      },
    },

    cancel_survey: {
      title: 'Stop a bulk survey',
      description: 'Stop a bulk survey: the areas being scanned stop after their tiles in progress and no more areas start. What was found so far is kept.',
      inputSchema: surveyId,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async handler(a) {
        if (!surveys.cancel(a.survey_id)) return fail(`No survey ${a.survey_id}.`);
        return { content: [text(`Stopping ${a.survey_id}. Results so far are kept; resume_survey carries on.`)] };
      },
    },

    resume_survey: {
      title: 'Resume a bulk survey',
      description: 'Carry on with a stopped bulk survey, and try again the areas whose tiles could not be read. Areas already scanned are not scanned again.',
      inputSchema: surveyId,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      async handler(a) {
        if (surveys.get(a.survey_id)?.archived) return fail('That survey is archived; bring it back with unarchive_scans first.');
        if (!surveys.resume(a.survey_id)) return fail(`No survey ${a.survey_id}.`);
        return { content: [text(`Resumed. ${summary(surveys.get(a.survey_id)!)}`)] };
      },
    },
  };
}
