// Place search: counties, cities and towns, Census places and ZIP codes from the
// Census Bureau's TIGERweb, with OpenStreetMap's Nominatim as a fallback for
// everything else (Canada, small communities, landmarks). Only the typed place
// name is sent; coordinates and sections are handled on the phone and never reach here.
import type { Result } from '../data/knownSites';

export const TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const TIMEOUT_MS = 10000;
const HOME_STATE = '40'; // Oklahoma first when no state is given.

export type Bounds = [number, number, number, number];
export interface Place { label: string; kind: string; lat: number; lng: number; bounds?: Bounds }
export interface PlaceQuery { name: string; state?: string; county: boolean; zip?: string }

// FIPS code, postal abbreviation, name.
const STATES: [string, string, string][] = [
  ['01', 'AL', 'Alabama'], ['02', 'AK', 'Alaska'], ['04', 'AZ', 'Arizona'], ['05', 'AR', 'Arkansas'], ['06', 'CA', 'California'],
  ['08', 'CO', 'Colorado'], ['09', 'CT', 'Connecticut'], ['10', 'DE', 'Delaware'], ['11', 'DC', 'District of Columbia'], ['12', 'FL', 'Florida'],
  ['13', 'GA', 'Georgia'], ['15', 'HI', 'Hawaii'], ['16', 'ID', 'Idaho'], ['17', 'IL', 'Illinois'], ['18', 'IN', 'Indiana'],
  ['19', 'IA', 'Iowa'], ['20', 'KS', 'Kansas'], ['21', 'KY', 'Kentucky'], ['22', 'LA', 'Louisiana'], ['23', 'ME', 'Maine'],
  ['24', 'MD', 'Maryland'], ['25', 'MA', 'Massachusetts'], ['26', 'MI', 'Michigan'], ['27', 'MN', 'Minnesota'], ['28', 'MS', 'Mississippi'],
  ['29', 'MO', 'Missouri'], ['30', 'MT', 'Montana'], ['31', 'NE', 'Nebraska'], ['32', 'NV', 'Nevada'], ['33', 'NH', 'New Hampshire'],
  ['34', 'NJ', 'New Jersey'], ['35', 'NM', 'New Mexico'], ['36', 'NY', 'New York'], ['37', 'NC', 'North Carolina'], ['38', 'ND', 'North Dakota'],
  ['39', 'OH', 'Ohio'], ['40', 'OK', 'Oklahoma'], ['41', 'OR', 'Oregon'], ['42', 'PA', 'Pennsylvania'], ['44', 'RI', 'Rhode Island'],
  ['45', 'SC', 'South Carolina'], ['46', 'SD', 'South Dakota'], ['47', 'TN', 'Tennessee'], ['48', 'TX', 'Texas'], ['49', 'UT', 'Utah'],
  ['50', 'VT', 'Vermont'], ['51', 'VA', 'Virginia'], ['53', 'WA', 'Washington'], ['54', 'WV', 'West Virginia'], ['55', 'WI', 'Wisconsin'],
  ['56', 'WY', 'Wyoming'], ['72', 'PR', 'Puerto Rico'],
];
const ABBR = new Map(STATES.map(([f, a]) => [f, a]));

/** Read a typed place: an optional trailing state, a county keyword, or a ZIP code. */
export function parsePlaceQuery(text: string): PlaceQuery | null {
  const t = text.trim().replace(/\s+/g, ' ');
  if (!t) return null;
  const zip = t.match(/^(\d{5})(-\d{4})?$/);
  if (zip) return { name: '', county: false, zip: zip[1] };
  let rest = t, state: string | undefined;
  // A trailing state: after a comma (name or code), as a full name, or as an uppercase code ("Spiro OK").
  for (const [fips, abbr, name] of STATES) {
    const comma = rest.match(new RegExp(`^(.+?),\\s*(?:${name}|${abbr}\\.?)$`, 'i'));
    const full = rest.match(new RegExp(`^(.+?)\\s+${name}$`, 'i'));
    const code = rest.match(new RegExp(`^(.+?)\\s+${abbr}$`));
    const m = comma ?? full ?? code;
    if (m) { rest = m[1]; state = fips; break; }
  }
  let county = false;
  const c = rest.match(/^(.+?)\s+(county|co\.?|parish)$/i);
  if (c) { rest = c[1]; county = true; }
  const name = rest.toUpperCase().replace(/[^A-Z0-9]+/g, '%').replace(/^%+|%+$/g, '');
  return name ? { name, state, county } : null;
}

type Fetch = (u: string, init?: RequestInit) => Promise<Response>;
async function getJson(fetcher: Fetch, url: string): Promise<unknown> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetcher(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } finally { clearTimeout(t); }
}

interface TigerFeature { attributes: Record<string, string | number | null>; geometry?: { rings?: number[][][] } }
const extent = (g?: TigerFeature['geometry']): Bounds | undefined => {
  const pts = g?.rings?.flat();
  if (!pts?.length) return undefined;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const tigerUrl = (layer: number, where: string, fields: string) =>
  `${TIGER}/${layer}/query?${new URLSearchParams({ where, outFields: fields, returnGeometry: 'true', outSR: '4326', maxAllowableOffset: '0.01', geometryPrecision: '3', resultRecordCount: '10', f: 'json' })}`;

const KIND: Record<string, string> = { city: 'City', town: 'Town', village: 'Village', CDP: 'Community', borough: 'Borough' };
interface Ranked extends Place { state?: string; area: number }

async function census(q: PlaceQuery, fetcher: Fetch): Promise<Ranked[]> {
  const where = (extra = '') => `UPPER(BASENAME) LIKE '${q.name}'${q.state ? ` AND STATE='${q.state}'` : ''}${extra}`;
  const read = async (layer: number, fields: string, w: string, kind: (a: TigerFeature['attributes']) => string, label: (a: TigerFeature['attributes']) => string) => {
    const j = await getJson(fetcher, tigerUrl(layer, w, fields)) as { features?: TigerFeature[]; error?: unknown };
    if (j.error || !Array.isArray(j.features)) throw new Error('census');
    return j.features.map((f): Ranked => ({
      label: label(f.attributes), kind: kind(f.attributes), state: String(f.attributes.STATE ?? ''),
      lat: Number(f.attributes.INTPTLAT), lng: Number(f.attributes.INTPTLON), bounds: extent(f.geometry), area: Number(f.attributes.AREALAND ?? 0),
    }));
  };
  const st = (a: TigerFeature['attributes']) => ABBR.get(String(a.STATE)) ?? '';
  if (q.zip) return read(2, 'ZCTA5,INTPTLAT,INTPTLON', `ZCTA5='${q.zip}'`, () => 'ZIP code', (a) => `ZIP ${a.ZCTA5}`);
  const fields = 'NAME,BASENAME,STATE,INTPTLAT,INTPTLON,AREALAND';
  const placeKind = (a: TigerFeature['attributes']) => KIND[String(a.NAME).slice(String(a.BASENAME).length).trim()] ?? 'Place';
  const jobs = [read(82, fields, where(), () => 'County', (a) => `${a.NAME}, ${st(a)}`)];
  if (!q.county) {
    jobs.push(read(28, fields, where(), placeKind, (a) => `${a.BASENAME}, ${st(a)}`));
    jobs.push(read(30, fields, where(), placeKind, (a) => `${a.BASENAME}, ${st(a)}`));
  }
  const got = await Promise.allSettled(jobs);
  if (got.every((g) => g.status === 'rejected')) throw new Error('census');
  return got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
}

interface OsmRow { display_name: string; addresstype?: string; lat: string; lon: string; boundingbox?: string[] }
const OSM_KIND: Record<string, string> = { city: 'City', town: 'Town', village: 'Village', hamlet: 'Community', county: 'County', postcode: 'ZIP code', state: 'State' };
async function osm(text: string, fetcher: Fetch): Promise<Place[]> {
  const url = `${NOMINATIM}?${new URLSearchParams({ q: text, format: 'jsonv2', countrycodes: 'us,ca', limit: '6', addressdetails: '0' })}`;
  const rows = await getJson(fetcher, url) as OsmRow[];
  if (!Array.isArray(rows)) throw new Error('osm');
  return rows.map((r) => {
    const parts = r.display_name.split(', ').filter((p) => p !== 'United States' && p !== 'Canada' && !/^\d{5}$|^[A-Z]\d[A-Z] ?\d[A-Z]\d$/.test(p));
    const b = r.boundingbox?.map(Number);
    return {
      label: parts.slice(0, 3).join(', '), kind: OSM_KIND[r.addresstype ?? ''] ?? 'Place', lat: Number(r.lat), lng: Number(r.lon),
      bounds: b && b.length === 4 && b.every(Number.isFinite) ? [b[2], b[0], b[3], b[1]] as Bounds : undefined,
    };
  });
}

const group = (kind: string) => (kind === 'County' ? 'county' : kind === 'ZIP code' ? 'zip' : ['City', 'Town', 'Village', 'Community', 'Borough'].includes(kind) ? 'place' : kind);
const inside = (p: Place, b?: Bounds) => !!b && p.lng >= b[0] - 0.01 && p.lng <= b[2] + 0.01 && p.lat >= b[1] - 0.01 && p.lat <= b[3] + 0.01;
/** The same place from OpenStreetMap: same kind of place, inside the Census one (or right next to its centre). */
const repeats = (census: Place, o: Place) => group(census.kind) === group(o.kind)
  && (inside(o, census.bounds) || (Math.abs(census.lat - o.lat) < 0.02 && Math.abs(census.lng - o.lng) < 0.025));

/** Search counties, towns, ZIP codes and other places. Never throws. */
export async function searchPlaces(text: string, deps: { fetch?: Fetch } = {}): Promise<Result<Place[]>> {
  const q = parsePlaceQuery(text);
  if (!q) return { data: [] };
  const fetcher = deps.fetch ?? ((u: string, i?: RequestInit) => fetch(u, i));
  const [c, o] = await Promise.allSettled([census(q, fetcher), q.zip ? Promise.resolve([]) : osm(text, fetcher)]);
  if (c.status === 'rejected' && o.status === 'rejected') return { error: 'offline' };
  const official = (c.status === 'fulfilled' ? c.value : [])
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .sort((a, b) => Number(b.state === (q.state ?? HOME_STATE)) - Number(a.state === (q.state ?? HOME_STATE))
      || Number(a.kind === 'County') - Number(b.kind === 'County') || b.area - a.area);
  const extra = (o.status === 'fulfilled' ? o.value : []).filter((p) => Number.isFinite(p.lat) && !official.some((x) => repeats(x, p)));
  return { data: [...official.map(({ state: _s, area: _a, ...p }) => p), ...extra].slice(0, 8) };
}
