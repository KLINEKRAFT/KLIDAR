import { makeHandler, parsePoint, toCollection } from '../../api/territories';

const req = (q: string) => new Request('https://k.test/api/territories?' + q);
const UPSTREAM = [
  {
    type: 'Feature',
    properties: { Name: 'Osage', Slug: 'osage', color: '#A0522D', description: 'https://native-land.ca/maps/territories/osage/', ID: 1 },
    geometry: { type: 'Polygon', coordinates: [[[-97, 35], [-95, 35], [-95, 37], [-97, 37], [-97, 35]]] },
  },
];

test('parsePoint accepts a valid point and rounds it to about 100 m', () => {
  expect(parsePoint(new URLSearchParams('lat=36.15432&lng=-95.99271'))).toEqual({ lat: 36.154, lng: -95.993 });
});

test.each(['', 'lat=91&lng=0', 'lat=0&lng=181', 'lat=x&lng=1', 'lat=1'])('parsePoint rejects %s', q => {
  expect(parsePoint(new URLSearchParams(q))).toBeNull();
});

test('toCollection keeps only name, colour and link', () => {
  const fc = toCollection(UPSTREAM);
  expect(fc.type).toBe('FeatureCollection');
  expect(fc.features[0].properties).toEqual({ name: 'Osage', color: '#A0522D', url: 'https://native-land.ca/maps/territories/osage/' });
  expect(fc.features[0].geometry.type).toBe('Polygon');
  expect(toCollection({ error: 'x' }).features).toEqual([]);
});

test('toCollection drops a link that is not on native-land.ca and a colour that is not hex', () => {
  const fc = toCollection([{ ...UPSTREAM[0], properties: { Name: 'X', color: 'red;x', description: 'javascript:alert(1)' } }]);
  expect(fc.features[0].properties).toEqual({ name: 'X', color: null, url: null });
});

test('the handler asks Native Land for territories at the rounded point with the key', async () => {
  const fetcher = vi.fn(async (_u: string) => new Response(JSON.stringify(UPSTREAM)));
  const res = await makeHandler('k123', fetcher as never)(req('lat=36.15432&lng=-95.99271'));
  expect(res.status).toBe(200);
  const url = new URL(fetcher.mock.calls[0][0]);
  expect(url.origin + url.pathname).toBe('https://native-land.ca/api/index.php');
  expect(url.searchParams.get('maps')).toBe('territories');
  expect(url.searchParams.get('position')).toBe('36.154,-95.993');
  expect(url.searchParams.get('key')).toBe('k123');
  expect((await res.json()).features[0].properties.name).toBe('Osage');
});

test('nothing is cached: responses say no-store', async () => {
  const res = await makeHandler('k', (async () => new Response('[]')) as never)(req('lat=1&lng=1'));
  expect(res.headers.get('cache-control')).toBe('private, no-store');
});

test('without a key the handler says so and never calls out', async () => {
  const fetcher = vi.fn();
  const res = await makeHandler(undefined, fetcher as never)(req('lat=1&lng=1'));
  expect(res.status).toBe(503);
  expect(await res.text()).toBe('no-key');
  expect(fetcher).not.toHaveBeenCalled();
});

test('a bad point is a 400 and an upstream failure a 502; the key never leaks', async () => {
  expect((await makeHandler('k', vi.fn() as never)(req('lat=x'))).status).toBe(400);
  const down = makeHandler('secret-key', (async () => new Response('nope secret-key', { status: 500 })) as never);
  const res = await down(req('lat=1&lng=1'));
  expect(res.status).toBe(502);
  expect(await res.text()).not.toContain('secret-key');
  const thrown = makeHandler('k', (async () => { throw new TypeError('x'); }) as never);
  expect((await thrown(req('lat=1&lng=1'))).status).toBe(502);
});
