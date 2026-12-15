import { fetchFlowlines } from '../../src/scan/nhd';
import { fetchWaterbodies } from '../../src/scan/ponds';
import { fetchWells } from '../../src/scan/wells';
import { fetchRoads } from '../../src/scan/roads';
import { defaultTileDeps } from '../../src/hunt/scanTile';

// Made-up ground inside Oklahoma, so the wells lookup asks its service.
const BOX: [number, number, number, number] = [-97.5, 35.5, -97.48, 35.52];
const down = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
const gateway = (async () => new Response('', { status: 504 })) as unknown as typeof fetch;
const refused = (async () => new Response(JSON.stringify({ error: { code: 500, message: 'Error performing query operation' } }), { status: 200 })) as unknown as typeof fetch;
const empty = (async () => new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), { status: 200 })) as unknown as typeof fetch;

const lookups = {
  streams: (f: typeof fetch, m: () => void) => fetchFlowlines(BOX, f, m),
  ponds: (f: typeof fetch, m: () => void) => fetchWaterbodies(BOX, f, m),
  wells: (f: typeof fetch, m: () => void) => fetchWells(BOX, f, m),
  roads: (f: typeof fetch, m: () => void) => fetchRoads(BOX, f, m),
};

describe.each(Object.entries(lookups))('%s lookup', (_name, run) => {
  test('still answers an empty list when its service is down, and says so', async () => {
    const onMiss = vi.fn();
    expect(await run(down, onMiss)).toEqual([]);
    expect(onMiss).toHaveBeenCalled();
  });

  test('says so when its service answers with an error status', async () => {
    const onMiss = vi.fn();
    expect(await run(gateway, onMiss)).toEqual([]);
    expect(onMiss).toHaveBeenCalled();
  });

  test('says so when its service answers 200 with an error instead of features', async () => {
    const onMiss = vi.fn();
    expect(await run(refused, onMiss)).toEqual([]);
    expect(onMiss).toHaveBeenCalled();
  });

  test('an empty answer is "none here", not a miss', async () => {
    const onMiss = vi.fn();
    expect(await run(empty, onMiss)).toEqual([]);
    expect(onMiss).not.toHaveBeenCalled();
  });
});

describe('the hunt worker lookups', () => {
  afterEach(() => vi.unstubAllGlobals());

  test.each(['flowlines', 'ponds', 'wells', 'roads'] as const)('%s rejects when its service is down, so the tile records a skipped check', async (k) => {
    vi.stubGlobal('fetch', gateway);
    await expect(defaultTileDeps[k]!(BOX)).rejects.toThrow();
  });

  test('an empty answer resolves to none', async () => {
    vi.stubGlobal('fetch', empty);
    await expect(defaultTileDeps.ponds!(BOX)).resolves.toEqual([]);
  });
});
