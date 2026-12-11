/// <reference lib="webworker" />
import { findTiles } from '../elevation/tiles';
import { assertCoverage, readWindow, windowBounds, windowForView } from '../elevation/read';
import { toUtm } from '../geo/utm';
import { runPipeline } from './pipeline';
import { fetchFlowlines } from './nhd';
import { candidateDetail } from './detail';
import { fillNoData, type Grid } from './grid';
import { createRenderer } from './renderer';
import { toRgba } from './terrainViews';
import type { WorkerIn, WorkerOut } from './client';

const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** The last scan's cleaned grid, kept so candidate detail can draw from it. */
let last: Grid | null = null;

/** Computed terrain views; reads the window itself when the scan grid does not cover the view. */
const renderer = createRenderer({
  load: async (bounds) => {
    const win = windowForView(bounds);
    const g = await readWindow(await findTiles(windowBounds(win)), win);
    assertCoverage(g);
    return fillNoData(g);
  },
});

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
  if (msg.type === 'render') {
    try {
      const r = await renderer.render(msg.bounds, msg.params);
      const rgba = toRgba(r.gray);
      post({ type: 'render', reqId: msg.reqId, data: { rgba, w: r.w, h: r.h, corners: r.corners } }, [rgba.buffer]);
    } catch (err) {
      post({ type: 'render', reqId: msg.reqId, error: (err as { code?: string }).code ?? 'read-failed' });
    }
    return;
  }
  const { bounds, known, minScore } = msg;
  try {
    last = null;
    renderer.setScanGrid(null);
    post({ type: 'step', step: 'fetch', pct: 0 });
    const win = windowForView(bounds);
    // Ask only for the tiles under the window actually scanned (the centre 2 km at most).
    const tiles = await findTiles(windowBounds(win));
    // NHD flowlines join the D8 flow for the drainage check; a failed lookup gives none.
    const [grid, streams] = await Promise.all([readWindow(tiles, win), fetchFlowlines(windowBounds(win))]);
    assertCoverage(grid);
    const knownPts = known.map((k) => {
      const [x, y] = toUtm(k.lng, k.lat, win.zone);
      return { id: k.id, x, y, radiusM: k.radiusM };
    });
    const candidates = runPipeline(grid, { known: knownPts, minScore, streams, onGrid: (g) => { last = g; renderer.setScanGrid(g); }, onStep: (step, pct) => post({ type: 'step', step, pct }) });
    post({ type: 'done', candidates, zone: win.zone, sources: [...new Set(tiles.map((t) => t.project))] });
  } catch (err) {
    const code = (err as { code?: string }).code ?? 'read-failed';
    post({ type: 'error', code, message: (err as Error).message });
  }
};
