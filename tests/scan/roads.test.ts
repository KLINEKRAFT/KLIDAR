import { fetchRoads, ROADS_URL } from '../../src/scan/roads';

const fc = (features: unknown[]) => new Response(JSON.stringify({ type: 'FeatureCollection', features }), { status: 200 });
const BOX: [number, number, number, number] = [-94.59, 35.3, -94.57, 35.32];

describe('mapped roads for the roadside check', () => {
  it('asks the Census road layers for the box and returns named lines', async () => {
    const urls: string[] = [];
    const fetcher = (async (u: string) => {
      urls.push(String(u));
      return /\/8\/query/.test(String(u))
        ? fc([
          { properties: { NAME: 'Co Rd E1175' }, geometry: { type: 'LineString', coordinates: [[-94.58, 35.311], [-94.57, 35.311]] } },
          { properties: { NAME: null }, geometry: { type: 'MultiLineString', coordinates: [[[-94.58, 35.31], [-94.58, 35.32]], [[-94.575, 35.31], [-94.575, 35.32]]] } },
        ])
        : fc([]);
    }) as unknown as typeof fetch;
    const roads = await fetchRoads(BOX, fetcher);
    expect(urls).toHaveLength(3);
    for (const u of urls) { expect(u.startsWith(ROADS_URL)).toBe(true); expect(u).toContain('geometry=-94.59%2C35.3%2C-94.57%2C35.32'); }
    expect(roads).toEqual([
      { name: 'Co Rd E1175', line: [[-94.58, 35.311], [-94.57, 35.311]] },
      { name: '', line: [[-94.58, 35.31], [-94.58, 35.32]] },
      { name: '', line: [[-94.575, 35.31], [-94.575, 35.32]] },
    ]);
  });

  it('never throws: a failed lookup gives no roads', async () => {
    expect(await fetchRoads(BOX, (async () => { throw new Error('down'); }) as unknown as typeof fetch)).toEqual([]);
    expect(await fetchRoads(BOX, (async () => new Response('nope', { status: 503 })) as unknown as typeof fetch)).toEqual([]);
    expect(await fetchRoads(BOX, (async () => new Response('{"error":{"code":400}}', { status: 200 })) as unknown as typeof fetch)).toEqual([]);
  });
});
