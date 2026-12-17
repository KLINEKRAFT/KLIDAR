import type { CandidateKind } from '../scan/kinds.js';
// One hunt tile through the same scan the phone runs (src/scan/pipeline.ts), for the server worker.
import { findTiles as usgsTiles, type TileRef } from '../elevation/tiles.js';
import { assertCoverage, ElevationError, readWindow as readCog, windowBounds, windowForView, type UtmWindow } from '../elevation/read.js';
import { LOOKUP_TIMEOUT_MS, READ_TIMEOUT_MS, timedFetch, withDeadline } from '../elevation/deadline.js';
import { fetchFlowlines, NHD_TIMEOUT_MS } from '../scan/nhd.js';
import { fetchWells, type Well } from '../scan/wells.js';
import { fetchMines, MINES_TIMEOUT_MS, type Mine } from '../scan/mines.js';
import type { Setting } from '../scan/setting.js';
import { fetchWaterbodies } from '../scan/ponds.js';
import { fetchRoads, ROADS_TIMEOUT_MS, type Road } from '../scan/roads.js';
import { runPipeline } from '../scan/pipeline.js';
import { toCandidates } from '../scan/candidates.js';
import type { Grid } from '../scan/grid.js';
import type { ScoreComponents } from '../scan/score.js';
import { inCore, type HuntTile } from './tiles.js';

export { NHD_TIMEOUT_MS };
/** The state well records; without them the scan still judges pads by shape. */
export const WELLS_TIMEOUT_MS = 8000;
/** A 2 km tile can hold far more than the phone list of 20, and a busy field must not crowd out the rest. The hunt queue stores at most 50 per tile. */
export const TILE_MAX_CANDIDATES = 50;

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
  kind?: CandidateKind;
  /** Wells and mine ground around the rise (counts and gaps), for training and review. */
  setting?: Setting;
}

export interface TileDeps {
  findTiles(b: [number, number, number, number]): Promise<TileRef[]>;
  readWindow(tiles: TileRef[], win: UtmWindow): Promise<Grid>;
  flowlines(b: [number, number, number, number]): Promise<[number, number][][]>;
  wells?(b: [number, number, number, number]): Promise<Well[]>;
  /** USGS NHD pond and reservoir outlines (lng/lat rings). */
  ponds?(b: [number, number, number, number]): Promise<[number, number][][]>;
  /** Mapped roads (US Census), for the roadside check. */
  roads?(b: [number, number, number, number]): Promise<Road[]>;
  /** USGS mapped mine ground (tailings, dumps, strip mines), for the mine waste check. */
  mines?(b: [number, number, number, number]): Promise<Mine[]>;
}

/**
 * Every outside request has a time limit, as on the phone: the lidar index and the lidar files can accept a
 * request and never answer, which held connector scans at 0 tiles until Claude Desktop was restarted.
 */
export const defaultTileDeps: TileDeps = {
  findTiles: (b) => usgsTiles(b, timedFetch(LOOKUP_TIMEOUT_MS)),
  readWindow: (t, w) => withDeadline(readCog(t, w), READ_TIMEOUT_MS, () => new ElevationError('unavailable', 'Elevation download timed out')),
  flowlines: (b) => fetchFlowlines(b, (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(NHD_TIMEOUT_MS) })),
  wells: (b) => fetchWells(b, (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(WELLS_TIMEOUT_MS) })),
  ponds: (b) => fetchWaterbodies(b, (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(NHD_TIMEOUT_MS) })),
  roads: (b) => fetchRoads(b, (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(ROADS_TIMEOUT_MS) })),
  mines: (b) => fetchMines(b, (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(MINES_TIMEOUT_MS) })),
};

/** A look-alike check whose service could not be reached; the scan carries on without it. */
export type SkippedCheck = 'streams' | 'wells' | 'ponds' | 'roads' | 'mines';
export type TileResult = { candidates: HuntCandidateRow[]; sources: string[]; skipped?: SkippedCheck[] } | { error: string };

/** Scan a tile's window and keep the candidates centred in its core. Never throws. */
export async function scanTile(tile: Pick<HuntTile, 'bbox' | 'core'>, minScore: number, deps: TileDeps = defaultTileDeps): Promise<TileResult> {
  try {
    const win = windowForView(tile.bbox);
    const box = windowBounds(win);
    const tiles = await deps.findTiles(box);
    const skipped: SkippedCheck[] = [];
    const or = <T>(name: SkippedCheck, p: Promise<T[]> | undefined): Promise<T[]> => (p ?? Promise.resolve([])).catch(() => { skipped.push(name); return []; });
    const [grid, streams, wells, ponds, roads, mines] = await Promise.all([
      deps.readWindow(tiles, win), or('streams', deps.flowlines(box)), or('wells', deps.wells?.(box)), or('ponds', deps.ponds?.(box)), or('roads', deps.roads?.(box)), or('mines', deps.mines?.(box)),
    ]);
    assertCoverage(grid);
    // Known sites are matched on the phone when the queue is shown, so none are sent here.
    const found = toCandidates(runPipeline(grid, { minScore, streams, wells, ponds, roads, mines, maxCandidates: TILE_MAX_CANDIDATES }), win.zone);
    const candidates = found.filter((c) => inCore(c.lng, c.lat, tile.core)).map((c) => ({
      lat: c.lat, lng: c.lng, outline: c.outline, score: c.score, height_m: c.riseM, diameter_m: c.diameterM,
      evidence: c.evidence, alt: c.alt, components: c.components, kind: c.kind, ...(c.setting ? { setting: c.setting } : {}),
    }));
    return { candidates, sources: [...new Set(tiles.map((t) => t.project))], skipped };
  } catch (e) {
    const code = (e as { code?: string }).code;
    return { error: code === 'no-tiles' || code === 'offline' ? code : 'read-failed' };
  }
}
