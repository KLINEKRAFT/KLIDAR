// Native Land Digital territories at one point, for the Territories layer.
// The key stays on the server (NATIVE_LAND_KEY). Called only while the layer is on.
// Nothing is stored or cached, per Native Land's Data Sovereignty Treaty terms.

const UPSTREAM = 'https://native-land.ca/api/index.php';

export interface TerritoryProps { name: string; color: string | null; url: string | null }
export interface TerritoryCollection {
  type: 'FeatureCollection';
  features: { type: 'Feature'; properties: TerritoryProps; geometry: { type: string; coordinates: unknown } }[];
}

/** A valid lat/lng from the query, rounded to 3 decimals (about 100 m), or null. */
export function parsePoint(params: URLSearchParams): { lat: number; lng: number } | null {
  const raw = [params.get('lat'), params.get('lng')];
  if (raw.some(v => v === null || v.trim() === '')) return null;
  const [lat, lng] = raw.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { lat: r(lat), lng: r(lng) };
}

const str = (v: unknown) => (typeof v === 'string' ? v : null);

/** Keep only the name, colour and Native Land link of each territory. */
export function toCollection(body: unknown): TerritoryCollection {
  const list = Array.isArray(body) ? body : ((body as { features?: unknown[] } | null)?.features ?? []);
  const features: TerritoryCollection['features'] = [];
  for (const f of list as { properties?: Record<string, unknown>; geometry?: { type?: unknown; coordinates?: unknown } }[]) {
    const p = f?.properties ?? {};
    const name = str(p.Name) ?? str(p.name);
    if (!name || typeof f.geometry?.type !== 'string') continue;
    const color = str(p.color);
    const url = str(p.description);
    features.push({
      type: 'Feature',
      properties: {
        name,
        color: color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : null,
        url: url && /^https:\/\/native-land\.ca\//.test(url) ? url : null,
      },
      geometry: { type: f.geometry.type, coordinates: f.geometry.coordinates },
    });
  }
  return { type: 'FeatureCollection', features };
}

const reply = (body: string, status: number, type = 'text/plain') =>
  new Response(body, { status, headers: { 'content-type': type, 'cache-control': 'private, no-store' } });

export function makeHandler(key: string | undefined, fetcher: typeof fetch = fetch) {
  return async (req: Request): Promise<Response> => {
    const point = parsePoint(new URL(req.url).searchParams);
    if (!point) return reply('bad point', 400);
    if (!key) return reply('no-key', 503);
    const q = new URLSearchParams({ maps: 'territories', position: `${point.lat},${point.lng}`, key });
    try {
      const res = await fetcher(`${UPSTREAM}?${q}`, { cache: 'no-store' });
      if (!res.ok) return reply('unavailable', 502);
      return reply(JSON.stringify(toCollection(await res.json())), 200, 'application/json');
    } catch {
      return reply('unavailable', 502);
    }
  };
}

// Vercel calls a default export that is a function as an old-style Node handler. The web form,
// which gets a real Request for every method, is a default export with a fetch method.
export default { fetch: (req: Request): Promise<Response> => makeHandler(process.env.NATIVE_LAND_KEY)(req) };
