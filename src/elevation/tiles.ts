import { ElevationError } from './errors';

export interface TileRef { url: string; project: string; published: string }

const API = 'https://tnmaccess.nationalmap.gov/api/v1/products';
const DATASET = 'Digital Elevation Model (DEM) 1 meter';

/**
 * Ask the USGS TNM Access API which 1 m DEM GeoTIFFs cover a lng/lat box.
 * File names differ from survey to survey, so the API is the only reliable
 * lookup. Newest publication first.
 */
export async function findTiles(bbox: [number, number, number, number], fetchFn: typeof fetch = fetch): Promise<TileRef[]> {
  const q = new URLSearchParams({ datasets: DATASET, bbox: bbox.join(','), prodFormats: 'GeoTIFF', max: '50' });
  let res: Response;
  try {
    res = await fetchFn(`${API}?${q}`);
  } catch {
    throw new ElevationError('offline', 'Elevation service not responding');
  }
  if (!res.ok) throw new ElevationError('offline', `Elevation service answered ${res.status}`);
  const body = (await res.json()) as { items?: { downloadURL?: string; publicationDate?: string }[] };
  const tiles = (body.items ?? [])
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
