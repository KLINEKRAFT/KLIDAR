// The lidar points around one candidate, for the 3D view in the interactive report. The same
// USGS 3DEP point cloud and the same reader as the phone's 3D page.
import { coveringDatasets } from '../api/pointclouds.js';
import { readPointsInBox, type LazModule } from '../src/pointcloud/read.js';
import { classGroup, LAYER_ORDER, type ClassGroup } from '../src/pointcloud/colors.js';
import type { PointSet } from '../src/pointcloud/types.js';
import { terrainOf } from '../src/pointcloud/terrain.js';
import type { JobCandidate } from './jobs.js';
import { LOOKUP_TIMEOUT_MS, POINTS_TIMEOUT_MS, timedFetch } from '../src/elevation/deadline.js';

/** Class groups by the number stored for each point, in the order the layers stack. */
export const CLASS_GROUPS: readonly ClassGroup[] = LAYER_ORDER;

/** Points packed as base64 text: small enough to sit in the page, exact enough to look the same. */
export interface PointPatch {
  n: number;
  /** Half the width of the square of ground, metres. */
  halfM: number;
  /** Height range the colours run over, metres. */
  riseM: number;
  dataset: string;
  year: number;
  /** Int16 pairs: east and north of the spot, as a share of halfM (32767 is the edge). */
  xy: string;
  /** Uint16: centimetres above the low end of the height range. */
  z: string;
  /** Uint8: index into CLASS_GROUPS. */
  cls: string;
  /** Uint8: brightness of the return, 255 at the usual maximum. */
  int: string;
  /** Uint8: 1 where the point is ground, from the terrain worked out after reading. Absent in older saved points. */
  gnd?: string;
  /** Int8: centimetres above (or below) the ground within 15 m, held to plus or minus 1.27 m. */
  rel?: string;
  /** The ground's height range, metres above the low end, so the height ramp can leave the canopy out. */
  gLoM?: number;
  gHiM?: number;
  /** Share of 1 m cells where the lidar saw ground, 0 to 1. */
  seen?: number;
}

/**
 * Most points kept per candidate: enough to read the ground, light enough for ten on one page (about 1.3 MB of
 * page data each at the cap). The early thinning aims at four times this, as the stored tile counts reach well
 * past the box and thinned real reads two to three times over.
 */
export const REPORT_POINTS = 120_000;
/** Fewer points than this means the dataset footprint was loose; try the next one. */
const MIN_POINTS = 1000;
const INDEX_URL = 'https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson';

const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');

export function packPoints(p: PointSet): PointPatch {
  let half = 1;
  for (let i = 0; i < p.n; i++) half = Math.max(half, Math.abs(p.x[i]), Math.abs(p.y[i]));
  const xy = new Int16Array(p.n * 2), z = new Uint16Array(p.n), cls = new Uint8Array(p.n), int = new Uint8Array(p.n);
  for (let i = 0; i < p.n; i++) {
    xy[i * 2] = Math.round((p.x[i] / half) * 32767);
    xy[i * 2 + 1] = Math.round((p.y[i] / half) * 32767);
    z[i] = Math.max(0, Math.min(65535, Math.round((p.z[i] - p.zMin) * 100)));
    cls[i] = LAYER_ORDER.indexOf(classGroup(p.cls[i]));
    int[i] = Math.max(0, Math.min(255, Math.round((p.intensity[i] / (p.iMax || 1)) * 255)));
  }
  const t = p.terrain && p.terrain.ground.length === p.n ? p.terrain : null;
  const ground = t ? { gnd: b64(t.ground), rel: b64(Int8Array.from(t.relief, (r) => Math.max(-127, Math.min(127, Math.round(r * 100))))),
    gLoM: Math.round(Math.max(0, t.gMin - p.zMin) * 100) / 100, gHiM: Math.round(Math.max(0, t.gMax - p.zMin) * 100) / 100, seen: Math.round(t.groundSeen * 1000) / 1000 } : {};
  return {
    ...ground,
    n: p.n, halfM: Math.round(half * 100) / 100, riseM: Math.round(Math.max(0, p.zMax - p.zMin) * 100) / 100,
    dataset: p.dataset, year: p.year, xy: b64(xy), z: b64(z), cls: b64(cls), int: b64(int),
  };
}

// Both are loaded once for the life of the connector.
let index: Promise<unknown> | null = null;
let laz: Promise<LazModule> | null = null;

const loadIndex = () => (index ??= timedFetch(LOOKUP_TIMEOUT_MS)(INDEX_URL).then((r) => {
  if (!r.ok) throw new Error(`index ${r.status}`);
  return r.json();
}).catch((e) => { index = null; throw e; }));

// laz-perf finds its .wasm file beside its own code, so it is loaded from node_modules, not bundled.
const loadLaz = () => (laz ??= import('laz-perf').then((m) => {
  const create = (m as { createLazPerf?: () => Promise<unknown>; default?: { createLazPerf?: () => Promise<unknown> } });
  return (create.createLazPerf ?? create.default!.createLazPerf!)() as Promise<LazModule>;
}).catch((e) => { laz = null; throw e; }));

/** Why a pick has no points, for the connector's log; nothing about the place is written. */
const why = (t: string) => console.error(`klidar points: ${t}`);

export async function lidarPoints(c: Pick<JobCandidate, 'lat' | 'lng'>): Promise<PointPatch | null> {
  try {
    const [idx, lp] = await Promise.all([loadIndex(), loadLaz()]);
    const sets = coveringDatasets(idx, c.lat, c.lng).slice(0, 3);
    if (!sets.length) { why('no 3DEP point cloud covers this pick'); return null; }
    let fewest = Infinity, failed = 0;
    for (const d of sets) {
      const p = await readPointsInBox(d.base, c.lat, c.lng, lp, { cap: REPORT_POINTS, strideCap: REPORT_POINTS * 4, fetcher: timedFetch(POINTS_TIMEOUT_MS) }).catch(() => null);
      if (!p) { failed++; continue; }
      if (p.n < MIN_POINTS) { fewest = Math.min(fewest, p.n); continue; }
      p.dataset = d.name;
      p.year = d.year;
      p.terrain = terrainOf(p);
      return packPoints(p);
    }
    why(failed === sets.length ? `the point files could not be read (${failed} dataset${failed === 1 ? '' : 's'} tried)` : `too few points in the box (${fewest})`);
    return null;
  } catch (e) {
    why(`the point index or reader could not be loaded (${e instanceof Error ? e.message : 'failed'})`);
    return null;
  }
}
