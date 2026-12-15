// Mapped roads for the roadside check: a small rise beside a road is often fill or spoil.
import { toUtm } from '../geo/utm.js';

/** US Census TIGERweb roads. Layers: 2 primary, 6 secondary, 8 local roads (the scales shown close in). */
export const ROADS_URL = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer';
const LAYERS = [2, 6, 8];
/** How long a scan waits for the roads; without them the roadside check is skipped. */
export const ROADS_TIMEOUT_MS = 10000;

type LngLat = [number, number];
type Geom = { type: 'LineString'; coordinates: LngLat[] } | { type: 'MultiLineString'; coordinates: LngLat[][] };
/** A road as a lng/lat line, with its name when the map has one. */
export interface Road { name: string; line: LngLat[] }
/** The same road in UTM metres. */
export interface RoadUtm { name: string; line: [number, number][] }

/** Roads crossing a lng/lat box. Never throws: a failed lookup gives none and calls onMiss. */
export async function fetchRoads(bounds: [number, number, number, number], fetcher: typeof fetch = fetch, onMiss: () => void = () => {}): Promise<Road[]> {
  const one = async (layer: number): Promise<Road[]> => {
    const q = new URLSearchParams({
      geometry: bounds.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
      spatialRel: 'esriSpatialRelIntersects', outFields: 'NAME', returnGeometry: 'true', f: 'geojson',
    });
    try {
      const res = await fetcher(`${ROADS_URL}/${layer}/query?${q}`);
      if (!res.ok) { onMiss(); return []; }
      const fc = (await res.json()) as { features?: { properties?: { NAME?: unknown }; geometry?: Geom }[]; error?: unknown };
      if (fc.error) { onMiss(); return []; }
      const out: Road[] = [];
      for (const f of fc.features ?? []) {
        const name = typeof f.properties?.NAME === 'string' ? f.properties.NAME : '';
        const g = f.geometry;
        if (g?.type === 'LineString') out.push({ name, line: g.coordinates });
        else if (g?.type === 'MultiLineString') for (const line of g.coordinates) out.push({ name, line });
      }
      return out;
    } catch {
      onMiss();
      return [];
    }
  };
  return (await Promise.all(LAYERS.map(one))).flat();
}

export const roadsToUtm = (roads: Road[], zone: number): RoadUtm[] =>
  roads.map((r) => ({ name: r.name, line: r.line.map(([lng, lat]) => toUtm(lng, lat, zone) as [number, number]) }));

/** Distance in metres from a point to the nearest part of a line. */
export function distanceToLine(x: number, y: number, line: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}
