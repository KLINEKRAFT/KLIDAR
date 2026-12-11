// Allow-listed GET proxy for public map and elevation services.
// Used only where a service refuses direct browser access (see docs/endpoint-tests.md).

export const ALLOWED_HOSTS = [
  'elevation.nationalmap.gov',
  'hydro.nationalmap.gov',
  'basemap.nationalmap.gov',
  'ngmdb.usgs.gov',
  'prd-tnm.s3.amazonaws.com',
  's3-us-west-2.amazonaws.com',
  'canelevation-dem.s3.ca-central-1.amazonaws.com',
  'gis.apfo.usda.gov',
  'apps.geo.fpac.usda.gov',
  'sdmdataaccess.nrcs.usda.gov',
  'datacube.services.geo.ca',
];

export type TargetCheck = { ok: true; url: URL } | { ok: false; reason: string };

export function checkTarget(raw: string): TargetCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'not a url' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'https only' };
  if (url.username || url.password) return { ok: false, reason: 'credentials not allowed' };
  if (url.port) return { ok: false, reason: 'custom port not allowed' };
  if (!ALLOWED_HOSTS.includes(url.hostname)) return { ok: false, reason: 'host not allowed' };
  return { ok: true, url };
}

const PASS_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];

export default async function handler(req: Request): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const check = checkTarget(params.get('u') ?? '');
  if (!check.ok) return new Response(check.reason, { status: 400 });

  const target = check.url;
  const bbox = params.get('bbox');
  if (bbox !== null) target.searchParams.set('bbox', bbox);

  const headers: Record<string, string> = {};
  const range = req.headers.get('range');
  if (range) headers.range = range;

  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), { headers });
  } catch {
    return new Response('upstream unreachable', { status: 502 });
  }

  const out = new Headers();
  for (const h of PASS_HEADERS) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set(
    'cache-control',
    upstream.ok ? 'public, s-maxage=86400, stale-while-revalidate=604800' : 'no-store',
  );
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export const GET = handler;
