import { fromUrl } from 'geotiff';
import type { Grid } from '../scan/grid.js';
import { type UtmWindow } from './window.js';
export { windowForView, windowBounds, MAX_SIDE_M, type UtmWindow } from './window.js';
import type { TileRef } from './tiles.js';
import { ElevationError } from './errors.js';
import proj4 from 'proj4';
import { CANADA_EPSG, CANADA_LCC } from '../geo/canada.js';

export { ElevationError } from './errors.js';

/** Minimal slice of the geotiff.js API we use, so tests can pass a fake. */
interface TiffLike {
  getImage(): Promise<{
    getOrigin(): number[];
    getResolution(): number[];
    getWidth(): number;
    getHeight(): number;
    getGDALNoData(): number | null;
    getGeoKeys(): Record<string, number> | null;
    readRasters(o: { window: number[] }): Promise<ArrayLike<number>[] | unknown>;
  }>;
}
export type Opener = (url: string) => Promise<TiffLike>;

const zoneOf = (keys: Record<string, number> | null): number | null => {
  const code = keys?.ProjectedCSTypeGeoKey;
  if (!code) return null;
  if (code >= 26901 && code <= 26923) return code - 26900; // NAD83 UTM
  if (code >= 6330 && code <= 6348) return code - 6329; // NAD83(2011) UTM 1N..19N
  if (code >= 32601 && code <= 32660) return code - 32600; // WGS84 UTM
  return null;
};

/**
 * Lowest elevation taken as real ground, metres. North America's lowest land is about -86 m, so anything
 * below this is a fill value: -999999 in some USGS files, whose no-data tag does not always say so.
 * Such cells stay empty and an older survey under them fills them in.
 */
export const MIN_ELEVATION_M = -500;
const isNoData = (v: number, nd: number | null) => Number.isNaN(v) || v < MIN_ELEVATION_M || (nd !== null && v === nd);

/** Wait before the one retry of a failed tile, ms. */
const RETRY_MS = 400;

/**
 * Read a 1 m window from one or more tiles. Tiles are used in the order given
 * (newest first), so the newest survey wins where they overlap. Cells no tile
 * covers stay NaN. Tiles in another UTM zone or in Canada's Lambert grid are resampled.
 *
 * A tile that cannot be opened or read is tried once more and then skipped, so one
 * bad file does not cost the whole window when an older survey covers the same
 * ground. When a skipped tile leaves any of the window empty the read fails, so the
 * caller tries again: a window where one of two files never arrived would otherwise
 * be half filled in by fillNoData and scanned as smeared stripes.
 */
export async function readWindow(tiles: TileRef[], win: UtmWindow, open: Opener = fromUrl as unknown as Opener, opts: { retryMs?: number } = {}): Promise<Grid> {
  const data = new Float32Array(win.w * win.h).fill(NaN);
  let left = data.length;
  let failed = 0;
  for (const t of tiles) {
    if (!left) break;
    try {
      left -= await fillFrom(t, win, data, open);
    } catch {
      await new Promise((r) => setTimeout(r, opts.retryMs ?? RETRY_MS));
      try {
        left -= await fillFrom(t, win, data, open);
      } catch {
        failed++;
      }
    }
  }
  if (failed && left) throw new ElevationError('read-failed', 'Could not read every elevation file for this window');
  return { w: win.w, h: win.h, cell: 1, x0: win.x0, y0: win.y0, zone: win.zone, data };
}

/** Fill the window's empty cells from one tile. Returns cells filled; throws when the tile cannot be opened or read. */
async function fillFrom(t: TileRef, win: UtmWindow, data: Float32Array, open: Opener): Promise<number> {
  const img = await (await open(t.url)).getImage();
  if (img.getGeoKeys()?.ProjectedCSTypeGeoKey === CANADA_EPSG) return resample(img, win, data, CANADA_LCC);
  const z = zoneOf(img.getGeoKeys());
  // A survey is published in one zone even where it reaches into the next (96 W runs through the
  // Tulsa and Osage area), so a tile from the neighbouring zone is resampled, not skipped.
  if (z !== null && z !== win.zone) return resample(img, win, data, utmDef(z));
  const [ox, oy] = img.getOrigin();
  const [rx, ry] = img.getResolution();
  const c0 = Math.max(0, Math.floor((win.x0 - ox) / rx));
  const r0 = Math.max(0, Math.floor((oy - win.y0) / -ry));
  const c1 = Math.min(img.getWidth(), Math.ceil((win.x0 + win.w - ox) / rx));
  const r1 = Math.min(img.getHeight(), Math.ceil((oy - (win.y0 - win.h)) / -ry));
  if (c1 <= c0 || r1 <= r0) return 0;
  const band = ((await img.readRasters({ window: [c0, r0, c1, r1] })) as ArrayLike<number>[])[0];
  const nd = img.getGDALNoData();
  const bw = c1 - c0;
  let filled = 0;
  for (let r = r0; r < r1; r++) {
    const gy = Math.round(win.y0 - (oy + r * ry)); // grid row of this tile row
    if (gy < 0 || gy >= win.h) continue;
    for (let c = c0; c < c1; c++) {
      const gx = Math.round(ox + c * rx - win.x0);
      if (gx < 0 || gx >= win.w) continue;
      const gi = gy * win.w + gx;
      if (!Number.isNaN(data[gi])) continue;
      const v = band[(r - r0) * bw + (c - c0)];
      if (isNoData(v, nd)) continue;
      data[gi] = v;
      filled++;
    }
  }
  return filled;
}

/** Share of a window that must hold real elevation before it is worth scanning. */
export const MIN_COVERAGE = 0.2;

/** Throw no-tiles when the window is almost all no-data. */
export function assertCoverage(g: Grid): void {
  let ok = 0;
  for (const v of g.data) if (!Number.isNaN(v)) ok++;
  if (ok / g.data.length < MIN_COVERAGE) throw new ElevationError('no-tiles', 'No 1 m lidar here yet');
}

type Image = Awaited<ReturnType<TiffLike['getImage']>>;

/** Lattice spacing, in cells, for projecting window cells into a tile's CRS; interpolated between. */
const LATTICE = 16;

const utmDef = (zone: number) => `+proj=utm +zone=${zone} +datum=NAD83 +units=m +no_defs`;

/**
 * Fill the window's empty cells from a tile in another projection (Canada Atlas
 * Lambert, EPSG:3979, or a neighbouring UTM zone), given as a proj4 definition:
 * each UTM cell centre is projected into the tile and sampled bilinearly.
 * Projections run on a coarse lattice; over 2 km the error of interpolating
 * between lattice points is far below a millimetre. Returns cells filled.
 */
async function resample(img: Image, win: UtmWindow, data: Float32Array, tileCrs: string): Promise<number> {
  const toLcc = proj4(utmDef(win.zone), tileCrs);
  const nx = Math.ceil(win.w / LATTICE) + 1, ny = Math.ceil(win.h / LATTICE) + 1;
  const lx = new Float64Array(nx * ny), ly = new Float64Array(nx * ny);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    // The lattice runs past the window's edge at full spacing: the interpolation below assumes even spacing,
    // so clamping the last point to the edge would shift cells in the last partial step by metres.
    const [x, y] = toLcc.forward([win.x0 + i * LATTICE, win.y0 - j * LATTICE]);
    lx[j * nx + i] = x; ly[j * nx + i] = y;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const [ox, oy] = img.getOrigin();
  const [rx, ry] = img.getResolution();
  const c0 = Math.max(0, Math.floor((minX - ox) / rx) - 2);
  const c1 = Math.min(img.getWidth(), Math.ceil((maxX - ox) / rx) + 2);
  const r0 = Math.max(0, Math.floor((oy - maxY) / -ry) - 2);
  const r1 = Math.min(img.getHeight(), Math.ceil((oy - minY) / -ry) + 2);
  if (c1 <= c0 || r1 <= r0) return 0;
  const band = ((await img.readRasters({ window: [c0, r0, c1, r1] })) as ArrayLike<number>[])[0];
  const nd = img.getGDALNoData();
  const bw = c1 - c0, bh = r1 - r0;
  const val = (c: number, r: number): number => {
    if (c < 0 || r < 0 || c >= bw || r >= bh) return NaN;
    const v = band[r * bw + c];
    return isNoData(v, nd) ? NaN : v;
  };
  let filled = 0;
  for (let gy = 0; gy < win.h; gy++) {
    const fy = (gy + 0.5) / LATTICE, j = Math.min(ny - 2, Math.floor(fy)), ty = fy - j;
    for (let gx = 0; gx < win.w; gx++) {
      const gi = gy * win.w + gx;
      if (!Number.isNaN(data[gi])) continue;
      const fx = (gx + 0.5) / LATTICE, i = Math.min(nx - 2, Math.floor(fx)), tx = fx - i;
      const k = j * nx + i;
      const X = (lx[k] * (1 - tx) + lx[k + 1] * tx) * (1 - ty) + (lx[k + nx] * (1 - tx) + lx[k + nx + 1] * tx) * ty;
      const Y = (ly[k] * (1 - tx) + ly[k + 1] * tx) * (1 - ty) + (ly[k + nx] * (1 - tx) + ly[k + nx + 1] * tx) * ty;
      // Fractional pixel position, measured between pixel centres.
      const pc = (X - ox) / rx - 0.5 - c0, pr = (Y - oy) / ry - 0.5 - r0;
      const ci = Math.floor(pc), ri = Math.floor(pr), ax = pc - ci, ay = pr - ri;
      const a = val(ci, ri), b = val(ci + 1, ri), c = val(ci, ri + 1), d = val(ci + 1, ri + 1);
      let v = (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
      if (Number.isNaN(v)) v = val(Math.round(pc), Math.round(pr)); // edge of the data: nearest
      if (Number.isNaN(v)) continue;
      data[gi] = v;
      filled++;
    }
  }
  return filled;
}
