import { burnStreams, fetchFlowlines, NHD_FLOWLINE_URL } from '../../src/scan/nhd';
import { runPipeline } from '../../src/scan/pipeline';
import { CHANNEL_M2 } from '../../src/scan/context';
import { dome, flat } from './synth';
import { fromUtm } from '../../src/geo/utm';

test('flowlines come back as lng/lat lines, from both NHD flowline layers', async () => {
  const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-96, 36.1], [-95.99, 36.11]] }, properties: {} },
      { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [[[-96, 36], [-95.9, 36]], [[-95.9, 36], [-95.8, 36.1]]] }, properties: {} },
    ],
  }), { status: url.includes('/3/') ? 200 : 200 }));
  const r = await fetchFlowlines([-96, 36, -95.98, 36.02], fetcher as never);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[0][0]).toContain(NHD_FLOWLINE_URL);
  expect(r).toHaveLength(6);
  expect(r[0]).toEqual([[-96, 36.1], [-95.99, 36.11]]);
});

test('a failed flowline lookup returns no lines instead of throwing', async () => {
  expect(await fetchFlowlines([-96, 36, -95.98, 36.02], (async () => { throw new TypeError('offline'); }) as never)).toEqual([]);
  expect(await fetchFlowlines([-96, 36, -95.98, 36.02], (async () => new Response('{"error":{}}')) as never)).toEqual([]);
});

test('burning a stream marks the cells under it as a channel', () => {
  const g = flat(50, 50);
  const flow = new Float32Array(g.w * g.h);
  // A line across the middle row, in UTM.
  burnStreams(flow, g, [[[0, 25], [50, 25]].map(([x, y]) => [g.x0 + x, g.y0 - y] as [number, number])]);
  expect(flow[24 * 50 + 10] >= CHANNEL_M2 || flow[25 * 50 + 10] >= CHANNEL_M2).toBe(true);
  expect(flow[5 * 50 + 10]).toBe(0);
});

test('an NHD stream through a rise adds the drainage penalty', () => {
  const g = dome(flat(200, 200), 100, 100, 15, 1.5);
  g.x0 = 500000; g.y0 = 4000000;
  const [clean] = runPipeline(g);
  expect(clean.components!.penalties.map((p) => p.label)).not.toContain('Pond dam');
  const line = [[g.x0 + 60, g.y0 - 100], [g.x0 + 140, g.y0 - 100]].map(([x, y]) => fromUtm(x, y, g.zone) as [number, number]);
  const [wet] = runPipeline(g, { streams: [line] });
  expect(wet.components!.penalties.map((p) => p.label)).toContain('Pond dam');
  expect(wet.score).toBeLessThan(clean.score);
});
