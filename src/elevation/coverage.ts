import type { Result } from '../data/knownSites';

/** A 1 m tile footprint, lng/lat. */
export interface Box { w: number; s: number; e: number; n: number }
export interface Nearest { lat: number; lng: number; km: number; dir: string }
export interface Coverage { boxes: Box[]; nearest: Nearest | null }

const API = 'https://tnmaccess.nationalmap.gov/api/v1/products';
const DATASET = 'Digital Elevation Model (DEM) 1 meter';
/** Search half-widths in degrees, widened until tiles turn up. */
const STEPS = [0.25, 1, 3];
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Closest tile footprint to a point, with its distance and compass direction. */
export function nearestBox(p: { lat: number; lng: number }, boxes: Box[]): Nearest | null {
  let best: Nearest | null = null;
  const k = Math.cos((p.lat * Math.PI) / 180);
  for (const b of boxes) {
    const lng = (b.w + b.e) / 2, lat = (b.s + b.n) / 2;
    const dx = (lng - p.lng) * 111.32 * k, dy = (lat - p.lat) * 111.32;
    const km = Math.hypot(dx, dy);
    if (!best || km < best.km) {
      const deg = (Math.atan2(dx, dy) * 180) / Math.PI;
      best = { lat, lng, km: Math.round(km), dir: DIRS[Math.round(((deg + 360) % 360) / 45) % 8] };
    }
  }
  return best;
}

/** 1 m tile footprints around a point from the TNM Access API, widening the search until some appear. */
export async function coverageNear(p: { lat: number; lng: number }, fetchFn: typeof fetch = fetch): Promise<Result<Coverage>> {
  for (const d of STEPS) {
    const bbox = [p.lng - d, p.lat - d, p.lng + d, p.lat + d].map((v) => v.toFixed(4)).join(',');
    const q = new URLSearchParams({ datasets: DATASET, bbox, prodFormats: 'GeoTIFF', max: '200' });
    let res: Response;
    try { res = await fetchFn(`${API}?${q}`); } catch { return { error: 'offline' }; }
    // The service answered, but with an error or something unreadable: that is not the phone being offline.
    if (!res.ok) return { error: 'unavailable' };
    let body: { items?: { boundingBox?: { minX: number; maxX: number; minY: number; maxY: number } }[] };
    try { body = (await res.json()) as typeof body; } catch { return { error: 'unavailable' }; }
    const boxes = (body.items ?? []).flatMap((i) => (i.boundingBox ? [{ w: i.boundingBox.minX, s: i.boundingBox.minY, e: i.boundingBox.maxX, n: i.boundingBox.maxY }] : []));
    if (boxes.length) return { data: { boxes, nearest: nearestBox(p, boxes) } };
  }
  return { data: { boxes: [], nearest: null } };
}
