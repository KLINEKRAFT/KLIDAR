/// <reference lib="webworker" />
import { findTiles } from '../elevation/tiles';
import { assertCoverage, readWindow, windowBounds, windowForView } from '../elevation/read';
import { toUtm } from '../geo/utm';
import { runPipeline } from './pipeline';
import type { WorkerIn, WorkerOut } from './client';

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const { bounds, known } = e.data;
  try {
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
    const candidates = runPipeline(grid, { known: knownPts, onStep: (step, pct) => post({ type: 'step', step, pct }) });
    post({ type: 'done', candidates, zone: win.zone });
  } catch (err) {
    const code = (err as { code?: string }).code ?? 'read-failed';
    post({ type: 'error', code, message: (err as Error).message });
  }
};
