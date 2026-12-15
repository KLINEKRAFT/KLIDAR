// KLIDAR's local MCP connector for Claude Desktop: runs long area scans on this Mac and reports back with images.
// It reads public USGS lidar and writes only to the reports folder. It never touches KLIDAR's database.
import { homedir, cpus } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { JobManager } from './jobs.js';
import { workerPool } from './pool.js';
import { createTools } from './tools.js';
import { lidarViews, lidarRelief } from './lidarViews.js';
import { openFile } from './openFile.js';
import { lidarPoints } from './lidarPoints.js';
import { SurveyManager } from './surveys.js';
import { createSurveyTools } from './surveyTools.js';
import { createLibraryTools } from './libraryTools.js';
import { writeIndex } from './indexHtml.js';
import type { LiveTarget } from './live/snapshot.js';
import { LiveHub } from './live/hub.js';
import { startLiveServer, type LiveServer } from './live/server.js';
import { livePage } from './live/page.js';
import { createLiveTools } from './live/tools.js';

declare const __KLIDAR_VERSION__: string;

const dir = process.env.KLIDAR_REPORTS_DIR || join(homedir(), 'Documents', 'KLIDAR Reports');
const size = Math.max(1, Number(process.env.KLIDAR_CONCURRENCY) || Math.min(4, cpus().length - 1));
const pool = workerPool(new URL('./scan-worker.mjs', import.meta.url), size);
const jobs = new JobManager(dir, pool, { concurrency: size });
const surveys = new SurveyManager(dir, jobs);
// The live view server starts on the first open_live_view, never at connector start, and its address
// (which carries the token) is never logged.
let liveServer: LiveServer | null = null;
let liveStarting: Promise<LiveServer> | null = null;
const liveUrl = (t: LiveTarget) => (liveServer ? liveServer.url(t) : null);
const ensureServer = (): Promise<LiveServer> => {
  liveStarting ??= startLiveServer({ jobs, surveys, hub: new LiveHub(jobs, surveys), page: livePage }).then(
    (s) => { liveServer = s; reindex(); return s; },
    (e) => { liveStarting = null; throw e; },
  );
  return liveStarting;
};
const tools = {
  ...createTools(jobs, { views: lidarViews, relief: lidarRelief, points: lidarPoints, open: openFile }),
  ...createSurveyTools(surveys, jobs),
  ...createLibraryTools(jobs, surveys, { open: openFile, liveUrl }),
  ...createLiveTools({ jobs, surveys, ensureServer, open: openFile }),
};
// The index page follows the folder: rewritten when a scan stops and once at start.
function reindex() { try { writeIndex(jobs, surveys, liveUrl); } catch (e) { console.error(`klidar: index not written: ${e instanceof Error ? e.message : e}`); } }
jobs.onStop(reindex);

const server = new McpServer({ name: 'klidar', version: typeof __KLIDAR_VERSION__ === 'string' ? __KLIDAR_VERSION__ : 'dev' });
for (const [name, t] of Object.entries(tools)) {
  server.registerTool(name, { title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations }, (args: unknown) => t.handler(args));
}

const resumed = [...jobs.resumeInterrupted(), ...surveys.resumeInterrupted()];
reindex();
// stdout carries the protocol, so notes go to stderr (Claude Desktop keeps them in its MCP log).
console.error(`klidar: reports in ${dir}, ${size} scan workers${resumed.length ? `, resumed ${resumed.join(', ')}` : ''}`);
const transport = new StdioServerTransport();
// Closing the live view first ends its event streams; the exit then takes the listener down with the process.
transport.onclose = () => { void (liveServer?.close() ?? Promise.resolve()).catch(() => {}).then(() => pool.close()).then(() => process.exit(0)); };
await server.connect(transport);
