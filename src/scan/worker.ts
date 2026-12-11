/// <reference lib="webworker" />
import { findTiles } from '../elevation/tiles';
import { assertCoverage, readWindow, windowBounds, windowForView } from '../elevation/read';
import { toUtm } from '../geo/utm';
import { runPipeline } from './pipeline';
import { candidateDetail } from './detail';
import type { Grid } from './grid';
import type { WorkerIn, WorkerOut } from './client';

const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** The last scan's cleaned grid, kept so candidate detail can draw from it. */
let last: Grid | null = null;

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  if (msg.type === 'detail') {
    if (!last) { post({ type: 'detail', reqId: msg.reqId, detail: null }); return; }
    const g = last;
    const [x, y] = toUtm(msg.lng, msg.lat, g.zone);
    const outline = msg.outline.map(([lng, lat]) => toUtm(lng, lat, g.zone) as [number, number]);
    const detail = candidateDetail(g, { x, y, outline, diameterM: msg.diameterM });
    post({ type: 'detail', reqId: msg.reqId, detail }, detail ? detail.tiles.map((t) => t.pixels.buffer) : []);
    return;
  }
  const { bounds, known, minScore } = msg;
  try {
    last = null;
    post({ type: 'step', step: 'fetch', pct: 0 });
    const win = windowForView(bounds);
    // Ask only for the tiles under the window actually scanned (the centre 2 km at most).
    const tiles = await findTiles(windowBounds(win));
    const grid = await readWindow(tiles, win);
    assertCoverage(grid);
    const knownPts = known.map((k) => {
      const [x, y] = toUtm(k.lng, k.lat, win.zone);
      return { id: k.id, x, y, radiusM: k.radiusM };
    });
    const candidates = runPipeline(grid, { known: knownPts, minScore, onGrid: (g) => { last = g; }, onStep: (step, pct) => post({ type: 'step', step, pct }) });
    post({ type: 'done', candidates, zone: win.zone, sources: [...new Set(tiles.map((t) => t.project))] });
  } catch (err) {
    const code = (err as { code?: string }).code ?? 'read-failed';
    post({ type: 'error', code, message: (err as Error).message });
  }
};
