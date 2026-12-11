import { territoriesAt } from '../../src/geo/territories';

const FC = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'Osage', color: '#A0522D', url: null }, geometry: { type: 'Point', coordinates: [0, 0] } }] };

test('territoriesAt calls the app server function with the point', async () => {
  const fetcher = vi.fn(async (_u: string) => new Response(JSON.stringify(FC)));
  const r = await territoriesAt(36.15, -95.99, fetcher as never);
  expect(fetcher.mock.calls[0][0]).toBe('/api/territories?lat=36.15&lng=-95.99');
  await territoriesAt(36.149979268, -95.990000001, fetcher as never);
  expect(fetcher.mock.calls[1][0]).toBe('/api/territories?lat=36.15&lng=-95.99');
  expect('data' in r && r.data.features[0].properties.name).toBe('Osage');
});

test('territoriesAt reports a missing key, an outage and no connection without throwing', async () => {
  expect(await territoriesAt(1, 1, (async () => new Response('no-key', { status: 503 })) as never)).toEqual({ error: 'no-key' });
  expect(await territoriesAt(1, 1, (async () => new Response('x', { status: 502 })) as never)).toEqual({ error: 'unavailable' });
  expect(await territoriesAt(1, 1, (async () => { throw new TypeError('x'); }) as never)).toEqual({ error: 'offline' });
});
