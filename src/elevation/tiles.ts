import { ElevationError } from './errors.js';
import { CANADA_MIN_LAT } from '../geo/canada.js';

export interface TileRef { url: string; project: string; published: string }

const API = 'https://tnmaccess.nationalmap.gov/api/v1/products';
const DATASET = 'Digital Elevation Model (DEM) 1 meter';

/**
 * Ask the USGS TNM Access API which 1 m DEM GeoTIFFs cover a lng/lat box.
 * File names differ from survey to survey, so the API is the only reliable
 * lookup. Newest publication first.
 */
export async function findTiles(bbox: [number, number, number, number], fetchFn: typeof fetch = fetch): Promise<TileRef[]> {
  // Route by country: anywhere Canada could be, ask NRCan as well. US surveys come first on the border.
  if (bbox[3] < CANADA_MIN_LAT) return findUsTiles(bbox, fetchFn);
  const [us, ca] = await Promise.all([findUsTiles(bbox, fetchFn).catch((e: unknown) => e as ElevationError), findCanadaTiles(bbox, fetchFn)]);
  if (Array.isArray(us)) return [...us, ...ca];
  if (ca.length) return ca;
  throw us;
}

/** NRCan's STAC API, which lists the HRDEM 1 m mosaic COGs. */
export const HRDEM_STAC = 'https://datacube.services.geo.ca/stac/api/search';

/** Canadian 1 m DTMs (HRDEM mosaic, EPSG:3979) over a box, newest first. Never throws; none on failure. */
export async function findCanadaTiles(bbox: [number, number, number, number], fetchFn: typeof fetch = fetch): Promise<TileRef[]> {
  const q = new URLSearchParams({ collections: 'hrdem-mosaic-1m', bbox: bbox.join(','), limit: '20' });
  try {
    const res = await fetchFn(`${HRDEM_STAC}?${q}`);
    if (!res.ok) return [];
    const body = (await res.json()) as { features?: { properties?: { datetime?: string }; assets?: { dtm?: { href?: string } } }[] };
    return (body.features ?? [])
      .filter((f) => f.assets?.dtm?.href?.endsWith('.tif'))
      .map((f) => ({ url: f.assets!.dtm!.href!, project: 'NRCan HRDEM', published: (f.properties?.datetime ?? '').slice(0, 10) }))
      .sort((a, b) => b.published.localeCompare(a.published));
  } catch {
    return [];
  }
}

async function findUsTiles(bbox: [number, number, number, number], fetchFn: typeof fetch): Promise<TileRef[]> {
  const q = new URLSearchParams({ datasets: DATASET, bbox: bbox.join(','), prodFormats: 'GeoTIFF', max: '50' });
  // The index sometimes runs past its own 30 s gateway limit, and the request then dies or
  // answers 502 to 504. The same question usually gets an answer the second time, so ask twice.
  // A request this app gave up on itself (its time limit) is not asked again.
  let res: Response | null = null;
  for (let tries = 0; tries < 2 && !res; tries++) {
    try {
      const r = await fetchFn(`${API}?${q}`);
      if (r.status < 502 || r.status > 504 || tries === 1) res = r;
    } catch (e) {
      const gaveUp = /^(Abort|Timeout)Error$/.test((e as { name?: string })?.name ?? '');
      if (gaveUp || tries === 1) throw new ElevationError('offline', 'Elevation service not responding');
    }
  }
  if (!res) throw new ElevationError('offline', 'Elevation service not responding');
  if (!res.ok) throw new ElevationError('unavailable', `Elevation service answered ${res.status}`);
  let body: { items?: { downloadURL?: string; publicationDate?: string }[] };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    throw new ElevationError('unavailable', 'Elevation service sent an answer that could not be read');
  }
  // The index has answered 200 with an error message and no items list. That is the service
  // failing, not an area without lidar, so it must not be reported as "no lidar here".
  if (!Array.isArray(body?.items)) throw new ElevationError('unavailable', 'Elevation service sent an error instead of an answer');
  const tiles = body.items
    .filter((i) => i.downloadURL?.toLowerCase().endsWith('.tif'))
    .map((i) => ({
      url: i.downloadURL!,
      project: /\/Projects\/([^/]+)\//.exec(i.downloadURL!)?.[1] ?? 'unknown',
      published: i.publicationDate ?? '',
    }))
    .sort((a, b) => b.published.localeCompare(a.published) || b.project.localeCompare(a.project));
  if (!tiles.length) throw new ElevationError('no-tiles', 'No 1 m lidar here yet');
  return tiles;
}
