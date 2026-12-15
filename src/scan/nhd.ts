import type { Grid } from './grid.js';
import { toUtm } from '../geo/utm.js';
import { CHANNEL_M2 } from './context.js';

/** NHDPlus HR map service: layer 3 is network flowlines, 4 non-network. */
export const NHD_FLOWLINE_URL = 'https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer';
const LAYERS = [3, 4];

type LngLat = [number, number];
type Geom = { type: 'LineString'; coordinates: LngLat[] } | { type: 'MultiLineString'; coordinates: LngLat[][] };

/** How long a scan waits for NHD; the service has been seen to take over 100 s. */
export const NHD_TIMEOUT_MS = 12000;

/**
 * NHD flowlines (lng/lat lines) inside a bbox, for the scan's drainage check.
 * Never throws: a failed lookup gives no lines and the scan relies on D8 flow alone. onMiss is
 * called when the service fails or refuses, so a caller can tell "no streams" from "not asked".
 */
export async function fetchFlowlines(bounds: [number, number, number, number], fetcher: typeof fetch = fetch, onMiss: () => void = () => {}): Promise<LngLat[][]> {
  const one = async (layer: number): Promise<LngLat[][]> => {
    const q = new URLSearchParams({
      geometry: bounds.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
      spatialRel: 'esriSpatialRelIntersects', outFields: 'OBJECTID', returnGeometry: 'true', f: 'geojson',
    });
    try {
      const res = await fetcher(`${NHD_FLOWLINE_URL}/${layer}/query?${q}`);
      if (!res.ok) { onMiss(); return []; }
      const fc = (await res.json()) as { features?: { geometry?: Geom }[]; error?: unknown };
      if (fc.error) { onMiss(); return []; }
      const out: LngLat[][] = [];
      for (const f of fc.features ?? []) {
        const g = f.geometry;
        if (g?.type === 'LineString') out.push(g.coordinates);
        else if (g?.type === 'MultiLineString') out.push(...g.coordinates);
      }
      return out;
    } catch {
      onMiss();
      return [];
    }
  };
  return (await Promise.all(LAYERS.map(one))).flat();
}

/** Mark the cells under each line (UTM metres) as a channel in a flow grid. */
export function burnStreams(flow: Float32Array, g: Grid, lines: [number, number][][]): void {
  const mark = (x: number, y: number) => {
    const c = Math.floor((x - g.x0) / g.cell), r = Math.floor((g.y0 - y) / g.cell);
    if (c < 0 || r < 0 || c >= g.w || r >= g.h) return;
    const i = r * g.w + c;
    if (flow[i] < CHANNEL_M2) flow[i] = CHANNEL_M2;
  };
  for (const line of lines) {
    for (let k = 1; k < line.length; k++) {
      const [x0, y0] = line[k - 1], [x1, y1] = line[k];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (g.cell / 2)));
      for (let s = 0; s <= n; s++) mark(x0 + ((x1 - x0) * s) / n, y0 + ((y1 - y0) * s) / n);
    }
  }
}

/** Lng/lat lines to UTM in the grid's zone. */
export const linesToUtm = (lines: LngLat[][], zone: number): [number, number][][] =>
  lines.map((l) => l.map(([lng, lat]) => toUtm(lng, lat, zone) as [number, number]));
