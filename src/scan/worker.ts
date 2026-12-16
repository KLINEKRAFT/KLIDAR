/// <reference lib="webworker" />
import { findTiles } from '../elevation/tiles';
import { assertCoverage, readWindow, windowBounds, windowForView } from '../elevation/read';
import { toUtm } from '../geo/utm';
import { runPipeline } from './pipeline';
import { fetchFlowlines, NHD_TIMEOUT_MS } from './nhd';
import { fetchWells } from './wells';
import { fetchMines, MINES_TIMEOUT_MS } from './mines';
import { fetchWaterbodies } from './ponds';
import { fetchRoads, ROADS_TIMEOUT_MS } from './roads';
import { createWindowCache } from '../elevation/windowCache';
import { candidateDetail } from './detail';
import { covers, lineSection } from './profile';
import { fillNoData, type Grid } from './grid';
import { createRenderer } from './renderer';
import { toRgba } from './terrainViews';
import { ElevationError } from '../elevation/errors';
import { LOOKUP_TIMEOUT_MS, READ_TIMEOUT_MS, timedFetch, withDeadline } from '../elevation/deadline';
import type { WorkerIn, WorkerOut } from './client';

const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** The last scan's cleaned grid, kept so candidate detail can draw from it. */
let last: Grid | null = null;
/** The newest scan asked for. An older one that is still downloading stops when it sees it has been replaced. */
let currentScan = 0;

/**
 * A fetch that gives up after ms. The stream and well lookups only refine the score,
 * so a slow public server (the NHD service has taken over 100 s) must not hold up a scan.
 */
const timed = (ms: number): typeof fetch => (u, i) =>
  fetch(u, { ...i, signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined });

/** The last 1 m window read, shared by computed views, scans and profiles so a spot downloads once. */
const windows = createWindowCache(async (win) => {
  // Both steps are limited: a stalled request would otherwise leave a scan or a view waiting for ever.
  const tiles = await findTiles(windowBounds(win), timedFetch(LOOKUP_TIMEOUT_MS));
  const grid = await withDeadline(readWindow(tiles, win), READ_TIMEOUT_MS, () => new ElevationError('unavailable', 'Elevation download timed out'));
  return { grid, tiles };
});

/** Read and clean the 1 m window for a lng/lat box. */
const loadWindow = async (bounds: [number, number, number, number]): Promise<Grid> => {
  const { grid } = await windows.get(windowForView(bounds));
  assertCoverage(grid);
  return fillNoData(grid);
};

/** Computed terrain views; reads the window itself when the scan grid does not cover the view. */
const renderer = createRenderer({ load: loadWindow });
/** The newest render asked for; older ones still waiting on a download stop before computing. */
let latestRender = 0;

/** The window last read for a profile, reused while new lines stay inside it. */
let profileGrid: Grid | null = null;
const holds = (g: Grid | null, pts: [number, number][]): g is Grid =>
  !!g && pts.every(([lng, lat]) => { const [x, y] = toUtm(lng, lat, g.zone); return covers(g, x, y); });

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  if (msg.type === 'detail') {
    if (!last) { post({ type: 'detail', reqId: msg.reqId, detail: null }); return; }
    const g = last;
    const [x, y] = toUtm(msg.lng, msg.lat, g.zone);
    const outline = msg.outline.map(([lng, lat]) => toUtm(lng, lat, g.zone) as [number, number]);
    // A throw here would leave the candidate sheet waiting; answer with nothing instead.
    let detail: ReturnType<typeof candidateDetail>;
    try { detail = candidateDetail(g, { x, y, outline, diameterM: msg.diameterM }); } catch { detail = null; }
    post({ type: 'detail', reqId: msg.reqId, detail }, detail ? detail.tiles.map((t) => t.pixels.buffer) : []);
    return;
  }
  if (msg.type === 'profile') {
    try {
      const pts = [msg.a, msg.b];
      let g: Grid | null = holds(last, pts) ? last : holds(profileGrid, pts) ? profileGrid : null;
      if (!g) {
        // A box around the line with some margin; lines are capped well inside one window.
        const pad = 0.0005;
        g = profileGrid = await loadWindow([Math.min(msg.a[0], msg.b[0]) - pad, Math.min(msg.a[1], msg.b[1]) - pad, Math.max(msg.a[0], msg.b[0]) + pad, Math.max(msg.a[1], msg.b[1]) + pad]);
      }
      const section = lineSection(g, toUtm(msg.a[0], msg.a[1], g.zone), toUtm(msg.b[0], msg.b[1], g.zone));
      post({ type: 'profile', reqId: msg.reqId, section });
    } catch (err) {
      post({ type: 'profile', reqId: msg.reqId, error: (err as { code?: string }).code ?? 'read-failed' });
    }
    return;
  }
  if (msg.type === 'render') {
    // Panning asks for a view per stop; only the newest is worth computing. Yield once so requests
    // already queued behind this one can announce themselves, then drop this one if it has been
    // replaced; a render that is already downloading stops through `stale`.
    latestRender = msg.reqId;
    await new Promise((r) => setTimeout(r, 0));
    if (latestRender !== msg.reqId) { post({ type: 'render', reqId: msg.reqId, error: 'superseded' }); return; }
    try {
      const r = await renderer.render(msg.bounds, msg.params, { detail: msg.detail, stale: () => latestRender !== msg.reqId });
      const rgba = toRgba(r.gray);
      post({ type: 'render', reqId: msg.reqId, data: { rgba, w: r.w, h: r.h, corners: r.corners } }, [rgba.buffer]);
    } catch (err) {
      post({ type: 'render', reqId: msg.reqId, error: (err as { code?: string }).code ?? 'read-failed' });
    }
    return;
  }
  const { scanId, bounds, known, minScore } = msg;
  currentScan = scanId;
  try {
    last = null;
    renderer.setScanGrid(null);
    post({ type: 'step', scanId, step: 'fetch', pct: 0 });
    const win = windowForView(bounds);
    // The window actually scanned (the centre 2 km at most); reused when the computed view already read it.
    // NHD flowlines join the D8 flow for the drainage check; a failed lookup gives none.
    // State well records (Oklahoma only) mark rises on mapped oil and gas wells as likely pads.
    // NHD pond and reservoir outlines back up the lidar's own pond check; a slow lookup gives none.
    // Mapped roads (US Census) mark small rises beside a road as likely fill or spoil; a failed lookup gives none.
    // USGS mapped mine ground (tailings, dumps, strip mines) marks rises on it as likely mine waste; a failed lookup gives none.
    const box = windowBounds(win);
    const [{ grid, tiles }, streams, wells, ponds, roads, mines] = await Promise.all([
      windows.get(win), fetchFlowlines(box, timed(NHD_TIMEOUT_MS)), fetchWells(box, timed(8000)), fetchWaterbodies(box, timed(NHD_TIMEOUT_MS)), fetchRoads(box, timed(ROADS_TIMEOUT_MS)), fetchMines(box, timed(MINES_TIMEOUT_MS)),
    ]);
    if (currentScan !== scanId) return;
    assertCoverage(grid);
    const knownPts = known.map((k) => {
      const [x, y] = toUtm(k.lng, k.lat, win.zone);
      return { id: k.id, x, y, radiusM: k.radiusM };
    });
    const candidates = runPipeline(grid, { known: knownPts, minScore, streams, wells, ponds, roads, mines, onGrid: (g) => { last = g; renderer.setScanGrid(g); }, onStep: (step, pct) => post({ type: 'step', scanId, step, pct }) });
    post({ type: 'done', scanId, candidates, zone: win.zone, sources: [...new Set(tiles.map((t) => t.project))] });
  } catch (err) {
    if (currentScan !== scanId) return;
    const code = (err as { code?: string }).code ?? 'read-failed';
    post({ type: 'error', scanId, code, message: (err as Error).message });
  }
};
