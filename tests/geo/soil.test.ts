import { soilAt, SDA_URL } from '../../src/geo/soil';

test('soil at a point reads the map unit and its main component', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ Table: [['muname', 'drainagecl', 'taxorder'], ['Kamie-Urban land complex, 1 to 8 percent slopes', 'Well drained', 'Alfisols']] })));
  const r = await soilAt(36.14, -95.98, fetcher as never);
  expect(r).toEqual({ data: { name: 'Kamie-Urban land complex, 1 to 8 percent slopes', drainage: 'Well drained', order: 'Alfisols' } });
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(SDA_URL);
  expect(String(init.body)).toContain('POINT(-95.98 36.14)');
});

test('soil lookups report not-found and offline without throwing', async () => {
  expect(await soilAt(1, 2, (async () => new Response('{}')) as never)).toEqual({ error: 'not-found' });
  expect(await soilAt(1, 2, (async () => { throw new TypeError('x'); }) as never)).toEqual({ error: 'offline' });
});
