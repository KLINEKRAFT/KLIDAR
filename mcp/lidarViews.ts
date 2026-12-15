// Read the lidar again around one candidate, for its three panels and its 3D surface.
import { findTiles, type TileRef } from '../src/elevation/tiles.js';
import { ElevationError, readWindow, windowBounds, windowForView, type UtmWindow } from '../src/elevation/read.js';
import { LOOKUP_TIMEOUT_MS, READ_TIMEOUT_MS, timedFetch, withDeadline } from '../src/elevation/deadline.js';
import { fillNoData, type Grid } from '../src/scan/grid.js';
import { toUtm } from '../src/geo/utm.js';
import type { JobCandidate } from './jobs.js';
import { candidatePanels, panelSet, VIEW_HALF_M, type PanelSet } from './views.js';
import type { Raster } from './png.js';
import type { HeightPatch } from './report/data.js';

type Box = [number, number, number, number];
/** Side of the square the index is asked about, degrees: about 5 km, well inside one 10 km lidar file. */
const LOOKUP_CELL = 0.05;

/**
 * A lookup that asks the index about the whole cell a window sits in and keeps the answer, so
 * candidates near each other share one question. The index is the slow, unreliable step.
 */
export function sharedLookup(find: (b: Box) => Promise<TileRef[]>): (b: Box) => Promise<TileRef[]> {
  const kept = new Map<string, Promise<TileRef[]>>();
  const snap = (v: number, up: boolean) => Math.round((up ? Math.ceil(v / LOOKUP_CELL - 1e-9) : Math.floor(v / LOOKUP_CELL + 1e-9)) * LOOKUP_CELL * 1e6) / 1e6;
  return (b) => {
    const cell: Box = [snap(b[0], false), snap(b[1], false), snap(b[2], true), snap(b[3], true)];
    const key = cell.join(',');
    let p = kept.get(key);
    if (!p) {
      p = find(cell);
      kept.set(key, p);
      p.catch(() => kept.delete(key));
    }
    return p;
  };
}
const lookup = sharedLookup((b) => findTiles(b, timedFetch(LOOKUP_TIMEOUT_MS)));

type Spot = Pick<JobCandidate, 'lat' | 'lng' | 'diameter_m'>;
interface Around { g: Grid; cx: number; cy: number; zone: number }

/** The UTM window read around a pick; pure, so it is known before any lidar arrives. */
function viewWindow(c: Spot): UtmWindow {
  const half = Math.max(VIEW_HALF_M, c.diameter_m * 2);
  const dLat = half / 111000, dLng = half / (111000 * Math.cos((c.lat * Math.PI) / 180));
  return windowForView([c.lng - dLng, c.lat - dLat, c.lng + dLng, c.lat + dLat]);
}

// The panels and the surface are asked for one after the other for the same candidate, so the
// last few reads are kept and the lidar is fetched once.
const recent = new Map<string, Promise<Around>>();
const KEEP = 8;

function around(c: Spot): Promise<Around> {
  const key = `${c.lat},${c.lng},${c.diameter_m}`;
  const had = recent.get(key);
  if (had) return had;
  const p = (async () => {
    const win = viewWindow(c);
    const read = readWindow(await lookup(windowBounds(win)), win);
    const g = fillNoData(await withDeadline(read, READ_TIMEOUT_MS, () => new ElevationError('unavailable', 'Elevation download timed out')));
    const [x, y] = toUtm(c.lng, c.lat, win.zone);
    return { g, cx: (x - g.x0) / g.cell - 0.5, cy: (g.y0 - y) / g.cell - 0.5, zone: win.zone };
  })();
  recent.set(key, p);
  p.catch(() => recent.delete(key));
  if (recent.size > KEEP) recent.delete(recent.keys().next().value!);
  return p;
}

export async function lidarViews(c: Spot): Promise<Raster | null> {
  try {
    const { g, cx, cy } = await around(c);
    return candidatePanels(g, cx, cy, c.diameter_m, g.w > 200 ? 1 : 2);
  } catch {
    return null;
  }
}

/** The pick's diameter over the window's width. */
export const ringFracOf = (diameterM: number, g: Pick<Grid, 'w' | 'cell'>): number => diameterM / (g.w * g.cell);

/** The ground window a set of panels covers: north-west corner in UTM metres, cell size, size in cells. */
export interface PickWindow { zone: number; x0: number; y0: number; cell: number; w: number; h: number; ringFrac: number }

/**
 * The ground window a pick's panels cover, worked out without reading the lidar: readWindow returns a
 * grid of 1 m cells on exactly this window, so an aerial photo asked for it lines up with the panels.
 */
export function pickWindow(c: Spot): PickWindow {
  const w = viewWindow(c);
  return { zone: w.zone, x0: w.x0, y0: w.y0, cell: 1, w: w.w, h: w.h, ringFrac: ringFracOf(c.diameter_m, { w: w.w, cell: 1 }) };
}

/** Clean panels (no ring) for one pick, with the window they cover; null on any failure. */
export async function lidarPanels(c: Spot): Promise<{ panels: PanelSet; win: PickWindow } | null> {
  try {
    const { g, zone } = await around(c);
    return {
      panels: panelSet(g),
      win: { zone, x0: g.x0, y0: g.y0, cell: g.cell, w: g.w, h: g.h, ringFrac: ringFracOf(c.diameter_m, g) },
    };
  } catch {
    return null;
  }
}

/** Most cells a side the 3D surface carries; a larger window is sampled down by whole cells. */
export const SURFACE_MAX_CELLS = 256;

/**
 * The whole grid as a height patch: every cell when the grid fits in SURFACE_MAX_CELLS a side, otherwise the
 * mean of each k by k block (k the smallest whole number that fits), so a small rise is not lost between samples.
 */
export function heightPatch(g: Grid, max = SURFACE_MAX_CELLS): HeightPatch {
  const k = Math.max(1, Math.ceil(Math.max(g.w, g.h) / max));
  const w = Math.floor(g.w / k), h = Math.floor(g.h / k);
  const m = new Float64Array(w * h);
  let lo = Infinity, hi = -Infinity;
  for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) {
    let s = 0, n = 0;
    for (let y = r * k; y < (r + 1) * k; y++) for (let x = q * k; x < (q + 1) * k; x++) {
      const v = g.data[y * g.w + x];
      if (Number.isFinite(v)) { s += v; n++; }
    }
    const v = n ? s / n : NaN;
    m[r * w + q] = v;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!Number.isFinite(lo)) lo = hi = 0;
  const z = new Uint16Array(w * h);
  for (let i = 0; i < z.length; i++) z[i] = Number.isFinite(m[i]) ? Math.max(0, Math.min(65535, Math.round((m[i] - lo) * 100))) : 0;
  return { w, h, cellM: k * g.cell, riseM: Math.round((hi - lo) * 100) / 100, z: Buffer.from(z.buffer).toString('base64') };
}

export async function lidarSurface(c: Spot): Promise<HeightPatch | null> {
  try {
    return heightPatch((await around(c)).g);
  } catch {
    return null;
  }
}
