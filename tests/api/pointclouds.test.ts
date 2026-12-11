import { coveringDatasets, makeHandler, yearOf } from '../../api/pointclouds';

const sq = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
const BASE = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/';
const INDEX = {
  type: 'FeatureCollection',
  features: [
    { properties: { name: 'OK_Old_2010', count: 10, url: `${BASE}OK_Old_2010/ept.json` }, geometry: { type: 'Polygon', coordinates: sq(-97, 35, -95, 37) } },
    { properties: { name: 'USGS_LPC_OK_New_B6_2016_LAS_2019', count: 20, url: `${BASE}USGS_LPC_OK_New_B6_2016_LAS_2019/ept.json` }, geometry: { type: 'MultiPolygon', coordinates: [sq(-96.5, 35.5, -95.5, 36.5)] } },
    { properties: { name: 'TX_Far_2018', count: 30, url: `${BASE}TX_Far_2018/ept.json` }, geometry: { type: 'Polygon', coordinates: sq(-100, 30, -99, 31) } },
    { properties: { name: 'Evil_2020', count: 5, url: 'https://evil.example/ept.json' }, geometry: { type: 'Polygon', coordinates: sq(-97, 35, -95, 37) } },
  ],
};

test('yearOf takes the collection year, the last 4-digit year in the name', () => {
  expect(yearOf('USGS_LPC_OK_New_B6_2016_LAS_2019')).toBe(2019);
  expect(yearOf('OK_Old_2010')).toBe(2010);
  expect(yearOf('NoYear')).toBe(0);
});

test('coveringDatasets lists the datasets around a point, newest first, from the USGS bucket only', () => {
  const out = coveringDatasets(INDEX, 36.15, -95.99);
  expect(out.map(d => d.name)).toEqual(['USGS_LPC_OK_New_B6_2016_LAS_2019', 'OK_Old_2010']);
  expect(out[0]).toEqual({ name: 'USGS_LPC_OK_New_B6_2016_LAS_2019', base: `${BASE}USGS_LPC_OK_New_B6_2016_LAS_2019`, points: 20, year: 2019 });
  expect(coveringDatasets(INDEX, 45, -75)).toEqual([]);
});

const req = (q: string) => new Request('https://k.test/api/pointclouds?' + q);

test('the handler loads the index once, answers with no-store and never sends the point upstream', async () => {
  const fetcher = vi.fn(async (_u: string) => new Response(JSON.stringify(INDEX)));
  const h = makeHandler(fetcher as never);
  const res = await h(req('lat=36.15&lng=-95.99'));
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect((await res.json()).datasets).toHaveLength(2);
  await h(req('lat=36.2&lng=-96'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).not.toContain('36.');
});

test('a bad point is 400 and an index failure is 502, retried next time', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new TypeError('x')).mockResolvedValueOnce(new Response(JSON.stringify(INDEX)));
  const h = makeHandler(fetcher as never);
  expect((await h(req('lat=x'))).status).toBe(400);
  expect((await h(req('lat=36&lng=-96'))).status).toBe(502);
  expect((await h(req('lat=36&lng=-96'))).status).toBe(200);
});
