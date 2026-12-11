import { parsePlaceQuery, searchPlaces, TIGER } from '../../src/geo/places';

const ring = (w: number, s: number, e: number, n: number) => ({ rings: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const feat = (a: Record<string, string | number>, g = ring(-95, 35, -94.4, 35.4)) => ({ attributes: a, geometry: g });
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } });

/** Census layers answer by layer id; OpenStreetMap by host. */
function fakeFetch(by: { counties?: unknown[]; cities?: unknown[]; cdps?: unknown[]; zips?: unknown[]; osm?: unknown[] }, fail: string[] = []) {
  return vi.fn(async (u: string) => {
    const url = String(u);
    for (const f of fail) if (url.includes(f)) throw new TypeError('offline');
    if (url.startsWith(TIGER)) {
      const layer = url.slice(TIGER.length).split('/')[1];
      const rows = ({ '82': by.counties, '28': by.cities, '30': by.cdps, '2': by.zips } as Record<string, unknown[] | undefined>)[layer] ?? [];
      return json({ features: rows });
    }
    if (url.includes('nominatim.openstreetmap.org')) return json(by.osm ?? []);
    throw new Error(`unexpected ${url}`);
  });
}

test('queries are read for a state, a county keyword or a ZIP code', () => {
  expect(parsePlaceQuery('Spiro, OK')).toMatchObject({ name: 'SPIRO', state: '40', county: false });
  expect(parsePlaceQuery('le flore county oklahoma')).toMatchObject({ name: 'LE%FLORE', state: '40', county: true });
  expect(parsePlaceQuery('Muskogee Co.')).toMatchObject({ name: 'MUSKOGEE', county: true, state: undefined });
  expect(parsePlaceQuery('74953')).toMatchObject({ zip: '74953' });
  expect(parsePlaceQuery('74953-1234')).toMatchObject({ zip: '74953' });
  expect(parsePlaceQuery("Coeur d'Alene, Idaho")).toMatchObject({ name: 'COEUR%D%ALENE', state: '16' });
  expect(parsePlaceQuery('New Mexico')).toMatchObject({ name: 'NEW%MEXICO', state: undefined });
  expect(parsePlaceQuery('  ')).toBeNull();
});

test('nothing but letters, digits and wildcards reaches the Census query', () => {
  const q = parsePlaceQuery("x'; drop table--")!;
  expect(q.name).toMatch(/^[A-Z0-9%]+$/);
});

test('a county search spells-insensitively finds the county and its full extent', async () => {
  const fetch = fakeFetch({ counties: [feat({ NAME: 'LeFlore County', BASENAME: 'LeFlore', STATE: '40', INTPTLAT: '+34.90', INTPTLON: '-094.70' }, ring(-95.06, 34.51, -94.43, 35.32))] });
  const r = await searchPlaces('Le Flore County, OK', { fetch: fetch as never });
  expect('data' in r && r.data[0]).toMatchObject({ label: 'LeFlore County, OK', kind: 'County', lat: 34.9, lng: -94.7, bounds: [-95.06, 34.51, -94.43, 35.32] });
  const url = new URL(String(fetch.mock.calls.find((c) => String(c[0]).includes('/82/'))![0])).searchParams.get('where');
  expect(url).toBe("UPPER(BASENAME) LIKE 'LE%FLORE' AND STATE='40'");
  expect(fetch.mock.calls.some((c) => String(c[0]).includes('/28/'))).toBe(false);
});

test('a ZIP code goes to its ZIP area', async () => {
  const fetch = fakeFetch({ zips: [feat({ ZCTA5: '74953', INTPTLAT: '+35.06', INTPTLON: '-094.62' })] });
  const r = await searchPlaces('74953', { fetch: fetch as never });
  expect('data' in r && r.data[0]).toMatchObject({ label: 'ZIP 74953', kind: 'ZIP code', lat: 35.06 });
  expect(new URL(String(fetch.mock.calls[0][0])).searchParams.get('where')).toBe("ZCTA5='74953'");
});

test('towns, communities and counties come back together, Oklahoma first, and OpenStreetMap fills in without repeats', async () => {
  const fetch = fakeFetch({
    cities: [
      feat({ NAME: 'Spiro city', BASENAME: 'Spiro', STATE: '05', INTPTLAT: '+36.00', INTPTLON: '-093.00' }),
      feat({ NAME: 'Spiro town', BASENAME: 'Spiro', STATE: '40', INTPTLAT: '+35.2405', INTPTLON: '-094.6243' }),
    ],
    osm: [
      { display_name: 'Spiro, LeFlore County, Oklahoma, 74959, United States', addresstype: 'town', lat: '35.2412', lon: '-94.6250', boundingbox: ['35.23', '35.25', '-94.66', '-94.59'] },
      { display_name: 'Spiro Mounds Archaeological Center, LeFlore County, Oklahoma, United States', addresstype: 'tourism', lat: '35.3105', lon: '-94.5697', boundingbox: ['35.30', '35.32', '-94.58', '-94.56'] },
    ],
  });
  const r = await searchPlaces('Spiro', { fetch: fetch as never });
  if (!('data' in r)) throw new Error('no data');
  expect(r.data.map((p) => p.label)).toEqual(['Spiro, OK', 'Spiro, AR', 'Spiro Mounds Archaeological Center, LeFlore County, Oklahoma']);
  expect(r.data[0].kind).toBe('Town');
});

test('when one source is down the other still answers; when both are, it says offline', async () => {
  const some = await searchPlaces('Spiro', { fetch: fakeFetch({ osm: [{ display_name: 'Spiro, Oklahoma, United States', addresstype: 'town', lat: '35.24', lon: '-94.62', boundingbox: ['35.23', '35.25', '-94.66', '-94.59'] }] }, ['tigerweb']) as never });
  expect('data' in some && some.data).toHaveLength(1);
  const none = await searchPlaces('Spiro', { fetch: fakeFetch({}, ['tigerweb', 'nominatim']) as never });
  expect(none).toEqual({ error: 'offline' });
});

test('a town comes before the county of the same name, and OpenStreetMap copies of either are dropped', async () => {
  const fetch = fakeFetch({
    counties: [feat({ NAME: 'Tulsa County', BASENAME: 'Tulsa', STATE: '40', INTPTLAT: '+36.12', INTPTLON: '-095.94', AREALAND: 1500000000 }, ring(-96.3, 35.9, -95.7, 36.4))],
    cities: [feat({ NAME: 'Tulsa city', BASENAME: 'Tulsa', STATE: '40', INTPTLAT: '+36.13', INTPTLON: '-095.90', AREALAND: 500000000 }, ring(-96.1, 35.95, -95.75, 36.25))],
    osm: [
      { display_name: 'Tulsa, Tulsa County, Oklahoma, United States', addresstype: 'city', lat: '36.156', lon: '-95.992', boundingbox: ['35.9', '36.3', '-96.1', '-95.7'] },
      { display_name: 'Tulsa County, Oklahoma, United States', addresstype: 'county', lat: '36.15', lon: '-95.95', boundingbox: ['35.9', '36.4', '-96.3', '-95.7'] },
    ],
  });
  const r = await searchPlaces('Tulsa', { fetch: fetch as never });
  expect('data' in r && r.data.map((p) => p.label)).toEqual(['Tulsa, OK', 'Tulsa County, OK']);
});
