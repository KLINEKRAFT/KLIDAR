// One tile, scanned exactly as the hunt worker does, plus a small hillshade for the overview map.
import { scanTile, defaultTileDeps, type TileDeps } from '../src/hunt/scanTile.js';
import { fillNoData, type Grid } from '../src/scan/grid.js';
import type { HuntTile } from '../src/hunt/tiles.js';
import type { UtmWindow } from '../src/elevation/window.js';
import type { TileOutcome } from './jobs.js';
import { overviewGray } from './views.js';

export async function runTile(tile: HuntTile, opts: { minScore: number; overviewFactor: number }, deps: TileDeps = defaultTileDeps): Promise<TileOutcome> {
  let grid: Grid | null = null;
  let win: UtmWindow | null = null;
  const capture: TileDeps = {
    ...deps,
    readWindow: async (t, w) => { win = w; grid = await deps.readWindow(t, w); return grid; },
  };
  const r = await scanTile(tile, opts.minScore, capture);
  if ('error' in r) return r;
  if (!grid || !win) return r;
  const g: Grid = grid, w: UtmWindow = win;
  const ov = overviewGray(fillNoData(g), opts.overviewFactor);
  return { ...r, overview: { ...ov, factor: opts.overviewFactor, win: w } };
}
