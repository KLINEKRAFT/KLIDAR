import { fromUrl } from 'geotiff';
import type { Grid } from '../scan/grid';
import { fromUtm, toUtm, utmZone } from '../geo/utm';
import type { TileRef } from './tiles';
import { ElevationError } from './errors';

export { ElevationError } from './errors';

/** UTM window: upper-left corner, size in 1 m cells. */
export interface UtmWindow { x0: number; y0: number; w: number; h: number; zone: number }

/** Largest scan side in metres (keeps grids within phone memory). */
export const MAX_SIDE_M = 2048;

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

/** The UTM window for a lng/lat view, clipped to MAX_SIDE_M around its centre. */
export function windowForView(bounds: [number, number, number, number]): UtmWindow {
  const [w, s, e, n] = bounds;
  const zone = utmZone((w + e) / 2);
  const corners = [toUtm(w, s, zone), toUtm(w, n, zone), toUtm(e, s, zone), toUtm(e, n, zone)];
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (x1 - x0 > MAX_SIDE_M) { x0 = cx - MAX_SIDE_M / 2; x1 = cx + MAX_SIDE_M / 2; }
  if (y1 - y0 > MAX_SIDE_M) { y0 = cy - MAX_SIDE_M / 2; y1 = cy + MAX_SIDE_M / 2; }
  const W = Math.min(MAX_SIDE_M, Math.ceil(x1 - x0)), H = Math.min(MAX_SIDE_M, Math.ceil(y1 - y0));
  return { x0: Math.floor(cx - W / 2), y0: Math.ceil(cy + H / 2), w: W, h: H, zone };
}

const zoneOf = (keys: Record<string, number> | null): number | null => {
  const code = keys?.ProjectedCSTypeGeoKey;
  if (!code) return null;
  if (code >= 26901 && code <= 26923) return code - 26900; // NAD83 UTM
  if (code >= 6330 && code <= 6348) return code - 6329; // NAD83(2011) UTM 1N..19N
  if (code >= 32601 && code <= 32660) return code - 32600; // WGS84 UTM
  return null;
};

/**
 * Read a 1 m window from one or more tiles. Tiles are used in the order given
 * (newest first), so the newest survey wins where they overlap. Cells no tile
 * covers stay NaN. Tiles in another UTM zone are skipped.
 */
export async function readWindow(tiles: TileRef[], win: UtmWindow, open: Opener = fromUrl as unknown as Opener): Promise<Grid> {
  const data = new Float32Array(win.w * win.h).fill(NaN);
  let left = data.length;
  for (const t of tiles) {
    if (!left) break;
    let img;
    try {
      img = await (await open(t.url)).getImage();
    } catch {
      throw new ElevationError('read-failed', 'Could not open elevation file');
    }
    const z = zoneOf(img.getGeoKeys());
    if (z !== null && z !== win.zone) continue;
    const [ox, oy] = img.getOrigin();
    const [rx, ry] = img.getResolution();
    const c0 = Math.max(0, Math.floor((win.x0 - ox) / rx));
    const r0 = Math.max(0, Math.floor((oy - win.y0) / -ry));
    const c1 = Math.min(img.getWidth(), Math.ceil((win.x0 + win.w - ox) / rx));
    const r1 = Math.min(img.getHeight(), Math.ceil((oy - (win.y0 - win.h)) / -ry));
    if (c1 <= c0 || r1 <= r0) continue;
    let band: ArrayLike<number>;
    try {
      band = ((await img.readRasters({ window: [c0, r0, c1, r1] })) as ArrayLike<number>[])[0];
    } catch {
      throw new ElevationError('read-failed', 'Could not read elevation file');
    }
    const nd = img.getGDALNoData();
    const bw = c1 - c0;
    for (let r = r0; r < r1; r++) {
      const gy = Math.round(win.y0 - (oy + r * ry)); // grid row of this tile row
      if (gy < 0 || gy >= win.h) continue;
      for (let c = c0; c < c1; c++) {
        const gx = Math.round(ox + c * rx - win.x0);
        if (gx < 0 || gx >= win.w) continue;
        const gi = gy * win.w + gx;
        if (!Number.isNaN(data[gi])) continue;
        const v = band[(r - r0) * bw + (c - c0)];
        if (Number.isNaN(v) || v < -1e30 || (nd !== null && v === nd)) continue;
        data[gi] = v;
        left--;
      }
    }
  }
  return { w: win.w, h: win.h, cell: 1, x0: win.x0, y0: win.y0, zone: win.zone, data };
}

/** The lng/lat box of a UTM window (for asking which tiles cover it). */
export function windowBounds(win: UtmWindow): [number, number, number, number] {
  const corners = [
    fromUtm(win.x0, win.y0, win.zone), fromUtm(win.x0 + win.w, win.y0, win.zone),
    fromUtm(win.x0, win.y0 - win.h, win.zone), fromUtm(win.x0 + win.w, win.y0 - win.h, win.zone),
  ];
  const lngs = corners.map((c) => c[0]), lats = corners.map((c) => c[1]);
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}

/** Share of a window that must hold real elevation before it is worth scanning. */
export const MIN_COVERAGE = 0.2;

/** Throw no-tiles when the window is almost all no-data. */
export function assertCoverage(g: Grid): void {
  let ok = 0;
  for (const v of g.data) if (!Number.isNaN(v)) ok++;
  if (ok / g.data.length < MIN_COVERAGE) throw new ElevationError('no-tiles', 'No 1 m lidar here yet');
}
