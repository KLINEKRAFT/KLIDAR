// KLIDAR's local MCP connector for Claude Desktop: runs long area scans on this Mac and reports back with images.
// It reads public USGS lidar and writes only to the reports folder. It never touches KLIDAR's database.
import { homedir, cpus } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { JobManager } from './jobs.js';
import { workerPool } from './pool.js';
import { createTools } from './tools.js';
import { createReportTools, type ReportDeps } from './report/tools.js';
import { reportRoutes } from './report/routes.js';
import { DecisionStore } from './decisions.js';
import { lidarViews, lidarSurface } from './lidarViews.js';
import { openFile } from './openFile.js';
import { lidarPoints } from './lidarPoints.js';
import { SurveyManager } from './surveys.js';
import { createSurveyTools } from './surveyTools.js';
import { createLibraryTools } from './libraryTools.js';
import { writeIndex } from './indexHtml.js';
import type { LiveTarget } from './live/snapshot.js';
import { createLiveController } from './live/controller.js';
import { defaultStatePath } from './live/state.js';
import { livePage } from './live/page.js';
import { createLiveTools } from './live/tools.js';
import { createShutdown } from './shutdown.js';

declare const __KLIDAR_VERSION__: string;

const dir = process.env.KLIDAR_REPORTS_DIR || join(homedir(), 'Documents', 'KLIDAR Reports');
const size = Math.max(1, Number(process.env.KLIDAR_CONCURRENCY) || Math.min(4, cpus().length - 1));
const pool = workerPool(new URL('./scan-worker.mjs', import.meta.url), size);
const jobs = new JobManager(dir, pool, { concurrency: size });
const surveys = new SurveyManager(dir, jobs);
// The live view server starts on the first open_live_view, or at start when a page may be waiting for it
// (see live/controller.ts). Its address (which carries the token) is kept in ~/.klidar and never logged.
// One store for Keep / Not sure / Reject, shared by the served report, the lists and the review file.
const decisions = new DecisionStore(jobs);
const reportDeps: ReportDeps = { views: lidarViews, surface: lidarSurface, points: lidarPoints, open: openFile, decisions };
// The same page server serves the report: its routes come after the server's Host and token checks.
const live = createLiveController({
  jobs, surveys, page: livePage, statePath: defaultStatePath(), onStart: () => reindex(),
  routes: [reportRoutes({ jobs, surveys, decisions, deps: reportDeps })],
});
const liveUrl = (t: LiveTarget) => live.url(t);
const reportUrl = (id: string) => live.server()?.reportUrl(id) ?? null;
const tools = {
  ...createTools(jobs, reportDeps),
  ...createReportTools({ jobs, surveys, ...reportDeps, decisions, ensureServer: live.ensureServer }),
  ...createSurveyTools(surveys, jobs, { decisions }),
  ...createLibraryTools(jobs, surveys, { open: openFile, liveUrl, reportUrl, decisions }),
  ...createLiveTools({ jobs, surveys, ensureServer: live.ensureServer, open: openFile }),
};
// The index page follows the folder: rewritten when a scan stops and once at start.
function reindex() { try { writeIndex(jobs, surveys, liveUrl, reportUrl); } catch (e) { console.error(`klidar: index not written: ${e instanceof Error ? e.message : e}`); } }
jobs.onStop(reindex);

const server = new McpServer({ name: 'klidar', version: typeof __KLIDAR_VERSION__ === 'string' ? __KLIDAR_VERSION__ : 'dev' });
for (const [name, t] of Object.entries(tools)) {
  server.registerTool(name, { title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations }, (args: unknown) => t.handler(args));
}

// Area scans kept beside their surveys by older builds move into the survey folders, by rename only.
// It runs before anything is resumed, so nothing being moved is running.
const migrated = surveys.migrate();
if (migrated.moved) console.error(`klidar: moved ${migrated.moved} area scans into their surveys`);
for (const s of migrated.skipped) console.error(`klidar: left ${s.job} where it is: ${s.reason}`);
const resumed = [...jobs.resumeInterrupted(), ...surveys.resumeInterrupted()];
reindex();
// stdout carries the protocol, so notes go to stderr (Claude Desktop keeps them in its MCP log).
console.error(`klidar: reports in ${dir}, ${size} scan workers${resumed.length ? `, resumed ${resumed.join(', ')}` : ''}`);
// A page left open across a restart reconnects only if the server is already listening.
void live.autoStart(resumed);
const transport = new StdioServerTransport();
// Closing the live view first ends its event streams, then the scan workers stop and the process exits.
// The SDK's transport does not notice stdin closing, so that and the usual signals ask too; it runs once.
// Without this an orphaned connector would keep answering the saved live view port.
const shutdown = createShutdown({ steps: [() => live.close(), () => pool.close()], exit: (code) => process.exit(code) });
const stop = () => { void shutdown(); };
transport.onclose = stop;
process.stdin.on('end', stop);
process.stdin.on('close', stop);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
await server.connect(transport);
