// Which USGS 3DEP point clouds (Entwine Point Tiles) cover a point.
// The public index is about 9 MB, too big for the phone, so it is read here once per
// server instance. The point itself is never sent anywhere; responses are not cached.

const INDEX_URL = 'https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson';
const BUCKET = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/';

export interface Dataset { name: string; base: string; points: number; year: number }
interface IndexFeature { properties?: { name?: unknown; count?: unknown; url?: unknown }; geometry?: { type?: string; coordinates?: unknown } }

/** The collection year: the last 4-digit year in the dataset name, or 0. */
export function yearOf(name: string): number {
  const m = name.match(/(?:19|20)\d\d/g);
  return m ? Number(m[m.length - 1]) : 0;
}

function inRing(x: number, y: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function covers(g: IndexFeature['geometry'], lng: number, lat: number): boolean {
  if (!g || !Array.isArray(g.coordinates)) return false;
  const polys = (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]) as number[][][][];
  return polys.some(p => Array.isArray(p?.[0]) && inRing(lng, lat, p[0]) && !p.slice(1).some(h => inRing(lng, lat, h)));
}

/** Datasets whose footprint holds the point, newest first, from the USGS bucket only. */
export function coveringDatasets(index: unknown, lat: number, lng: number): Dataset[] {
  const out: Dataset[] = [];
  for (const f of ((index as { features?: IndexFeature[] })?.features ?? [])) {
    const p = f.properties ?? {};
    if (typeof p.name !== 'string' || typeof p.url !== 'string' || !p.url.startsWith(BUCKET) || !p.url.endsWith('/ept.json')) continue;
    if (!covers(f.geometry, lng, lat)) continue;
    out.push({ name: p.name, base: p.url.slice(0, -'/ept.json'.length), points: typeof p.count === 'number' ? p.count : 0, year: yearOf(p.name) });
  }
  return out.sort((a, b) => b.year - a.year || b.points - a.points);
}

function parsePoint(params: URLSearchParams): { lat: number; lng: number } | null {
  const raw = [params.get('lat'), params.get('lng')];
  if (raw.some(v => v === null || v.trim() === '')) return null;
  const [lat, lng] = raw.map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

const reply = (body: string, status: number, type = 'text/plain') =>
  new Response(body, { status, headers: { 'content-type': type, 'cache-control': 'private, no-store' } });

export function makeHandler(fetcher: typeof fetch = fetch) {
  let index: Promise<unknown> | null = null;
  const load = () => (index ??= fetcher(INDEX_URL).then(r => {
    if (!r.ok) throw new Error(`index ${r.status}`);
    return r.json();
  }).catch(e => { index = null; throw e; }));

  return async (req: Request): Promise<Response> => {
    const pt = parsePoint(new URL(req.url).searchParams);
    if (!pt) return reply('bad point', 400);
    try {
      const datasets = coveringDatasets(await load(), pt.lat, pt.lng).slice(0, 5);
      return reply(JSON.stringify({ datasets }), 200, 'application/json');
    } catch {
      return reply('unavailable', 502);
    }
  };
}

const handle = makeHandler();
// Vercel calls a default export that is a function as an old-style Node handler. The web form,
// which gets a real Request for every method, is a default export with a fetch method.
export default { fetch: (req: Request): Promise<Response> => handle(req) };
