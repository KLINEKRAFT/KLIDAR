// Tools that keep the reports folder in order: an index page, archive, restore, delete, and a
// location-free review file. Folders are only ever moved through the job and survey managers,
// which keep track of where each one lies.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { JobManager } from './jobs.js';
import type { SurveyManager } from './surveys.js';
import type { Tool, ToolResult } from './tools.js';
import { writeIndex, type LiveUrl, type ReportUrl } from './indexHtml.js';
import { jobReview, surveyReview } from './review.js';
import type { DecisionStore } from './decisions.js';

export interface LibraryDeps {
  /** Open a file on this Mac in its default app. */
  open(path: string): Promise<void>;
  /** The live view address of a scan or survey, or null while the live view is not running; the index links it. */
  liveUrl?: LiveUrl;
  /** The served report's address of a scan, or null while the page server is not running; the index links it. */
  reportUrl?: ReportUrl;
  /** Saved decisions, carried into the review file. */
  decisions?: DecisionStore;
}

const text = (t: string) => ({ type: 'text' as const, text: t });
const fail = (t: string): ToolResult => ({ content: [text(t)], isError: true });
const ok = (t: string): ToolResult => ({ content: [text(t)] });
const DAY_MS = 86400000;

type Target = { job: string } | { survey: string } | { error: string };

export function createLibraryTools(jobs: JobManager, surveys: SurveyManager, deps: LibraryDeps): Record<string, Tool> {
  const which = { job_id: z.string().optional().describe('A scan job id'), survey_id: z.string().optional().describe('A survey id') };
  /** Exactly one of a scan or a survey; an area scan is handled through its survey. */
  const pick = (a: { job_id?: string; survey_id?: string }, also = ''): string | null =>
    a.job_id && a.survey_id ? 'Give either a job_id or a survey_id, not both.' : !a.job_id && !a.survey_id ? `Give a job_id${also ? `, a survey_id or ${also}` : ' or a survey_id'}.` : null;
  const target = (a: { job_id?: string; survey_id?: string }, verb: string, also = ''): Target => {
    const bad = pick(a, also);
    if (bad) return { error: bad };
    if (a.survey_id) return surveys.get(a.survey_id) ? { survey: a.survey_id } : { error: `No survey ${a.survey_id}.` };
    if (!jobs.get(a.job_id!)) return { error: `No scan job ${a.job_id}.` };
    const owner = surveys.owner(a.job_id!);
    if (owner) return { error: `That scan is one area of survey ${owner.id}. ${verb} the survey instead, with survey_id.` };
    return { job: a.job_id! };
  };
  const index = () => { try { writeIndex(jobs, surveys, deps.liveUrl, deps.reportUrl); } catch { /* the page is rebuilt next time */ } };

  return {
    archive_scans: {
      title: 'Archive scans',
      description: 'Move finished scans out of sight into the Archive folder inside the reports folder. Give one job_id, one survey_id (its area scans go with it), or older_than_days to archive everything started more than that many days ago. Archived scans keep their reports and can be brought back with unarchive_scans. Nothing is deleted.',
      inputSchema: { ...which, older_than_days: z.number().min(0).optional().describe('Archive every stopped scan and survey started more than this many days ago') },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async handler(a) {
        if (a.older_than_days !== undefined) {
          if (a.job_id || a.survey_id) return fail('Give older_than_days on its own, without a job_id or survey_id.');
          const cut = Date.now() - a.older_than_days * DAY_MS;
          let n = 0; const left: string[] = [];
          for (const s of surveys.list()) {
            if (Date.parse(s.created) >= cut) continue;
            const r = surveys.archive(s.id);
            if ('error' in r) left.push(`${s.id}: ${r.error}`); else n++;
          }
          for (const j of jobs.list()) {
            if (Date.parse(j.created) >= cut || surveys.owner(j.id)) continue;
            const r = jobs.archive(j.id);
            if ('error' in r) left.push(`${j.id}: ${r.error}`); else n++;
          }
          index();
          return ok([`Archived ${n} scan${n === 1 ? '' : 's'} and surveys started more than ${a.older_than_days} days ago.`, ...(left.length ? ['Left alone:', ...left] : [])].join('\n'));
        }
        const t = target(a, 'Archive', 'older_than_days');
        if ('error' in t) return fail(t.error);
        if ('job' in t ? jobs.get(t.job)!.archived : surveys.get(t.survey)!.archived) return ok(`${'job' in t ? t.job : t.survey} is already archived. Nothing was changed.`);
        const r = 'job' in t ? jobs.archive(t.job) : surveys.archive(t.survey);
        if ('error' in r) return fail(r.error);
        index();
        return ok(`Archived ${'job' in t ? t.job : t.survey}. It is now in the Archive folder; unarchive_scans brings it back.`);
      },
    },

    unarchive_scans: {
      title: 'Bring archived scans back',
      description: 'Move an archived scan (job_id) or survey (survey_id) back out of the Archive folder so it shows in the lists again.',
      inputSchema: which,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async handler(a) {
        const t = target(a, 'Bring back');
        if ('error' in t) return fail(t.error);
        if (!('job' in t ? jobs.get(t.job)!.archived : surveys.get(t.survey)!.archived)) return ok(`${'job' in t ? t.job : t.survey} is not archived. Nothing was changed.`);
        const r = 'job' in t ? jobs.unarchive(t.job) : surveys.unarchive(t.survey);
        if ('error' in r) return fail(r.error);
        index();
        return ok(`Brought ${'job' in t ? t.job : t.survey} back from the archive.`);
      },
    },

    delete_scans: {
      title: 'Delete scans for good',
      description: 'Delete one scan (job_id) or one survey with its area scans (survey_id) from this Mac, including reports and pictures. This cannot be undone. Without confirm it only says what would be deleted; ask the user before calling it with confirm true.',
      inputSchema: { ...which, confirm: z.boolean().optional().describe('true to delete; leave out to see what would go') },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      async handler(a) {
        const t = target(a, 'Delete');
        if ('error' in t) return fail(t.error);
        const id = 'job' in t ? t.job : t.survey;
        const n = 'job' in t ? 1 : surveys.get(t.survey)!.areas.filter((x) => x.jobId).length;
        const what = 'job' in t ? `scan ${id} and its folder` : `survey ${id}, its ${n} area scan${n === 1 ? '' : 's'} and their folders`;
        if (!a.confirm) return ok(`This would delete ${what} for good, reports and pictures included. Nothing has been deleted. Ask the user, then call again with confirm true. To keep it but tidy it away, use archive_scans.`);
        const r = 'job' in t ? jobs.remove(t.job) : surveys.remove(t.survey);
        if ('error' in r) return fail(r.error);
        index();
        return ok(`Deleted ${what}.`);
      },
    },

    open_index: {
      title: 'Open the reports index',
      description: 'Rewrite index.html at the top of the reports folder and open it in the default browser: every survey and scan on this Mac with its date, state, counts and a link to its report. A local page with no coordinates that loads nothing from the internet.',
      inputSchema: {},
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async handler() {
        let file: string;
        try { file = writeIndex(jobs, surveys, deps.liveUrl, deps.reportUrl); } catch (e) { return fail(`The index could not be written: ${e instanceof Error ? e.message : 'unknown error'}`); }
        try { await deps.open(file); } catch { return ok(`The index is at ${file}, but it could not be opened from here; open it from Finder.`); }
        return ok(`Opened ${file}.`);
      },
    },

    review_export: {
      title: 'Write a review file with no locations',
      description: 'Write review.json (or review-named.json when include_names is true) for a scan (job_id) or survey (survey_id): engine, timings, tile counts, missed look-alike checks, and each possibility\'s rank, score, size, look-alike, score parts, evidence, and the decision saved in the report with its reject reason. It leaves out coordinates, outlines, area boxes, lidar project names and road and well names, and replaces area names with "Area 1", "Area 2" unless include_names is true. A reject reason typed as free text, and any note, are kept only when include_names is true. The file is only written to this Mac; nothing is sent anywhere.',
      inputSchema: { ...which, include_names: z.boolean().optional().describe('true to keep the scan and area names; they can give a place away') },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      async handler(a) {
        const bad = pick(a);
        if (bad) return fail(bad);
        // The file with names is kept apart, so it never replaces the one that is safe to share.
        const leaf = a.include_names ? 'review-named.json' : 'review.json';
        let file: string, body: unknown, n: number;
        if (a.survey_id) {
          const s = surveys.get(a.survey_id);
          if (!s) return fail(`No survey ${a.survey_id}.`);
          body = surveyReview(s, jobs, surveys, !!a.include_names, deps.decisions ? (id) => deps.decisions!.all(id) : undefined);
          file = join(surveys.folder(s.id), leaf);
          n = surveys.counts(s.id).candidates;
        } else {
          const j = jobs.get(a.job_id!);
          if (!j) return fail(`No scan job ${a.job_id}.`);
          const c = jobs.candidates(j.id);
          body = jobReview(j, c, a.include_names ? j.name : 'Scan', { includeNames: !!a.include_names, ...(deps.decisions ? { decisions: deps.decisions.all(j.id) } : {}) });
          file = join(jobs.folder(j.id), leaf);
          n = c.length;
        }
        try { writeFileSync(file, JSON.stringify(body, null, 2)); } catch (e) { return fail(`The review file could not be written: ${e instanceof Error ? e.message : 'unknown error'}`); }
        return ok([
          `Review file written to ${file}: ${n} possibilities, with scores, sizes, evidence and timings.`,
          `Privacy: it holds no coordinates, outlines, lidar project names or road and well names${a.include_names ? ', but it does keep the scan and area names, which can give a place away' : ', and area names are replaced by numbers'}. It stays on this Mac and is not sent anywhere; share it only if the user chooses to. Treat it as private all the same.`,
        ].join('\n'));
      },
    },
  };
}
