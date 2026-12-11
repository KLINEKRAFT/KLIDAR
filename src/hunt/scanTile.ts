// One hunt tile through the same scan the phone runs (src/scan/pipeline.ts), for the server worker.
import { findTiles as usgsTiles, type TileRef } from '../elevation/tiles.js';
import { assertCoverage, readWindow as readCog, windowBounds, windowForView, type UtmWindow } from '../elevation/read.js';
import { fetchFlowlines } from '../scan/nhd.js';
import { runPipeline } from '../scan/pipeline.js';
import { toCandidates } from '../scan/candidates.js';
import type { Grid } from '../scan/grid.js';
import type { ScoreComponents } from '../scan/score.js';
import { inCore, type HuntTile } from './tiles.js';

/** The stream service can take half a minute; without it the scan falls back on its own drainage model. */
export const NHD_TIMEOUT_MS = 12000;

/** A candidate as the worker submits it (the hunt_candidates columns). */
export interface HuntCandidateRow {
  lat: number;
  lng: number;
  outline: [number, number][];
  score: number;
  height_m: number;
  diameter_m: number;
  evidence: string[];
  alt: string;
  components?: ScoreComponents;
}

export interface TileDeps {
  findTiles(b: [number, number, number, number]): Promise<TileRef[]>;
  readWindow(tiles: TileRef[], win: UtmWindow): Promise<Grid>;
  flowlines(b: [number, number, number, number]): Promise<[number, number][][]>;
}

export const defaultTileDeps: TileDeps = {
  findTiles: (b) => usgsTiles(b),
  readWindow: (t, w) => readCog(t, w),
  flowlines: (b) => fetchFlowlines(b, (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(NHD_TIMEOUT_MS) })),
};

export type TileResult = { candidates: HuntCandidateRow[]; sources: string[] } | { error: string };

/** Scan a tile's window and keep the candidates centred in its core. Never throws. */
export async function scanTile(tile: Pick<HuntTile, 'bbox' | 'core'>, minScore: number, deps: TileDeps = defaultTileDeps): Promise<TileResult> {
  try {
    const win = windowForView(tile.bbox);
    const box = windowBounds(win);
    const tiles = await deps.findTiles(box);
    const [grid, streams] = await Promise.all([deps.readWindow(tiles, win), deps.flowlines(box).catch(() => [])]);
    assertCoverage(grid);
    // Known sites are matched on the phone when the queue is shown, so none are sent here.
    const found = toCandidates(runPipeline(grid, { minScore, streams }), win.zone);
    const candidates = found.filter((c) => inCore(c.lng, c.lat, tile.core)).map((c) => ({
      lat: c.lat, lng: c.lng, outline: c.outline, score: c.score, height_m: c.riseM, diameter_m: c.diameterM,
      evidence: c.evidence, alt: c.alt, components: c.components,
    }));
    return { candidates, sources: [...new Set(tiles.map((t) => t.project))] };
  } catch (e) {
    const code = (e as { code?: string }).code;
    return { error: code === 'no-tiles' || code === 'offline' ? code : 'read-failed' };
  }
}
