// The open_live_view tool: opens the live survey map in the browser on this Mac.
import { z } from 'zod';
import type { JobManager } from '../jobs.js';
import type { SurveyManager } from '../surveys.js';
import type { Tool, ToolResult } from '../tools.js';
import type { LiveServer } from './server.js';
import { resolveTarget } from './snapshot.js';

export interface LiveToolDeps {
  jobs: JobManager;
  surveys: SurveyManager;
  /** Start the live view server on the first call and hand back the same one afterwards. */
  ensureServer: () => Promise<LiveServer>;
  /** Open an address in the default browser on this Mac. */
  open: (url: string) => Promise<void>;
}

const text = (t: string) => ({ type: 'text' as const, text: t });
const ok = (t: string): ToolResult => ({ content: [text(t)] });
const fail = (t: string): ToolResult => ({ content: [text(t)], isError: true });

export function createLiveTools(deps: LiveToolDeps): Record<string, Tool> {
  const { jobs, surveys } = deps;
  return {
    open_live_view: {
      title: 'Open the live survey map',
      description: 'Open a live map of a running scan or survey in the browser on this Mac. Tiles fill in as they are read, with the possibilities found so far, and the page has Pause and Resume. With no id it shows the running survey, else the running scan, else the latest one. The page is only reachable from this Mac, at a private address that is kept across Claude Desktop restarts so an open page reconnects, and it holds no coordinates. Nothing is sent anywhere.',
      inputSchema: {
        survey_id: z.string().optional().describe('A survey id; leave out to show the running or latest one'),
        job_id: z.string().optional().describe('A scan job id'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
      async handler(a: { survey_id?: string; job_id?: string }) {
        if (a.survey_id && a.job_id) return fail('Give either a survey_id or a job_id, not both.');
        const id = a.survey_id ?? a.job_id;
        const t = resolveTarget(id, jobs, surveys);
        if (!t) return ok(id ? `No survey or scan ${id}.` : 'There is no scan or survey to show yet.');
        const name = (t.kind === 'survey' ? surveys.get(t.id)?.name : jobs.get(t.id)?.name) ?? t.id;
        let url: string;
        try { url = (await deps.ensureServer()).url(t); } catch { return fail('The live view could not be started on this Mac. Try again in a moment.'); }
        try { await deps.open(url); } catch { return ok(`The live view is at ${url}; open it in a browser on this Mac.`); }
        return ok(`Opened the live view of ${name}. It updates by itself and is only reachable from this Mac: ${url}`);
      },
    },
  };
}
