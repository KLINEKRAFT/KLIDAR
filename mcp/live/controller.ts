// When the live view server runs. It starts on the first open_live_view, or at connector start only when
// the live view has been used before (a sound saved address) and a scan or survey picked up where it left
// off, so a page left open across a Claude Desktop restart finds it again at the same address.
// The address carries the token and is never logged.
import type { JobManager } from '../jobs.js';
import type { SurveyManager } from '../surveys.js';
import { LiveHub } from './hub.js';
import { startLiveServer, type LiveServer, type LiveServerDeps } from './server.js';
import type { LiveTarget } from './snapshot.js';
import { loadLiveState, saveLiveState } from './state.js';

export interface LiveControllerDeps {
  jobs: JobManager;
  surveys: SurveyManager;
  page: LiveServerDeps['page'];
  /** Extra page routes (the report), passed to the server. */
  routes?: LiveServerDeps['routes'];
  /** Where the port and token are kept between starts. */
  statePath: string;
  /** Called once the server is up (to rewrite the index with its link). */
  onStart?: () => void;
  /** For tests; the real server otherwise. */
  start?: (deps: LiveServerDeps) => Promise<LiveServer>;
  now?: () => number;
}

export interface LiveController {
  /** Start the server on the first call and hand back the same one afterwards; a failed start is tried again next time. */
  ensureServer(): Promise<LiveServer>;
  /** The running server, or null. */
  server(): LiveServer | null;
  url(t: LiveTarget): string | null;
  /** At connector start: start only if the live view was used before and something resumed. Never throws. */
  autoStart(resumed: string[]): Promise<boolean>;
  /** End the event streams and stop listening, waiting for a start in progress. */
  close(): Promise<void>;
}

export function createLiveController(deps: LiveControllerDeps): LiveController {
  const { jobs, surveys, page, statePath } = deps;
  const start = deps.start ?? startLiveServer;
  const now = deps.now ?? Date.now;
  let hub: LiveHub | null = null;
  let running: LiveServer | null = null;
  let starting: Promise<LiveServer> | null = null;

  const launch = async (): Promise<LiveServer> => {
    const { state, loaded } = loadLiveState(statePath, now());
    hub ??= new LiveHub(jobs, surveys);
    const s = await start({ jobs, surveys, hub, page, token: state.token, ...(state.port ? { port: state.port } : {}), ...(deps.routes ? { routes: deps.routes } : {}) });
    if (s.token !== state.token) {
      // The saved port was not available, so the server made a new token: a new date with it.
      saveLiveState(statePath, { port: s.port, token: s.token, created: new Date(now()).toISOString() });
    } else if (!loaded || s.port !== state.port) {
      // Keep the token's own date, so it is replaced 30 days after it was made, not after the last start.
      saveLiveState(statePath, { port: s.port, token: s.token, created: state.created });
    }
    return s;
  };

  const ensureServer = (): Promise<LiveServer> => {
    starting ??= launch().then(
      (s) => {
        running = s;
        try { deps.onStart?.(); } catch { /* the index is best effort */ }
        return s;
      },
      (e) => { starting = null; throw e; },
    );
    return starting;
  };

  return {
    ensureServer,
    server: () => running,
    url: (t) => (running ? running.url(t) : null),
    async autoStart(resumed) {
      if (resumed.length === 0) return false;
      if (!loadLiveState(statePath, now()).loaded) return false;
      try {
        await ensureServer();
        return true;
      } catch (e) {
        // The message only: never the address.
        console.error(`klidar: live view not started: ${e instanceof Error ? e.message : 'unknown error'}`);
        return false;
      }
    },
    async close() {
      const pending = starting;
      if (!pending) return;
      const s = await pending.catch(() => null);
      if (!s) return;
      running = null;
      starting = null;
      await s.close().catch(() => {});
    },
  };
}
