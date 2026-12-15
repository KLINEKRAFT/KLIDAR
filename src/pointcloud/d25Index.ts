// Which tiles of the USGS 2025 lidar project (OK_ArkansasCacheLCimarron_D25) exist, and where they are served.
// Shared by the phone and the tile relay function, so it holds no browser or proj4 code.
import { COVERAGE } from './d25Coverage.js';

/** Side of a tile, US survey feet. */
export const TILE_FT = 2000;
export const BLOCKS = [1, 2, 3, 4, 5, 6] as const;
/** A tile's south-west corner in feet, in its block's state plane system (a multiple of TILE_FT). */
export interface D25Tile { block: number; x: number; y: number }

const PROJECT = 'https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/LPC/Projects/OK_ArkansasCacheLCimarron_D25';

/** Blocks 1 to 4 are in NAD83(2011) Oklahoma North (ftUS), 5 and 6 in Oklahoma South (ftUS). */
export const blockCrs = (block: number): 'north' | 'south' => (block <= 4 ? 'north' : 'south');

const isBlock = (b: number) => (BLOCKS as readonly number[]).includes(b);

/** True only for a tile that USGS publishes. */
export function hasTile(t: D25Tile): boolean {
  if (!isBlock(t.block) || !Number.isInteger(t.x) || !Number.isInteger(t.y)) return false;
  if (t.x % TILE_FT || t.y % TILE_FT) return false;
  const runs = COVERAGE[t.block]?.[t.y / TILE_FT];
  if (!runs) return false;
  const col = t.x / TILE_FT;
  for (let i = 0; i < runs.length; i += 2) if (col >= runs[i] && col < runs[i] + runs[i + 1]) return true;
  return false;
}

/** Tiles in one block, or in all of them. */
export function tileCount(block?: number): number {
  let n = 0;
  for (const b of block === undefined ? BLOCKS : [block]) {
    for (const runs of Object.values(COVERAGE[b] ?? {})) for (let i = 1; i < runs.length; i += 2) n += runs[i];
  }
  return n;
}

export function tileUrl(t: D25Tile): string {
  return `${PROJECT}/OK_ARCacheLCimarron_${t.block}_D25/LAZ/USGS_LPC_OK_ArkansasCacheLCimarron_D25_${t.x}_${t.y}.laz`;
}
