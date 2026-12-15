import { contextTileUrl, mountContextLayers, naipYear, registerNaipYear, NAIP_PICKS } from '../../src/map/contextLayers';
import { createStore, initialState, type AppState } from '../../src/state/store';

test('each context layer has a tile URL with the map bbox', () => {
  expect(contextTileUrl('water', 1940)).toMatch(/hydro\.nationalmap\.gov\/arcgis\/rest\/services\/NHDPlus_HR\/MapServer\/export\?.*transparent=true/);
  expect(contextTileUrl('aerial', 1940)).toMatch(/apps\.geo\.fpac\.usda\.gov\/.*conus_naip\/ImageServer\/exportImage/);
  expect(contextTileUrl('soils', 1940)).toMatch(/SDM\.wms\?.*LAYERS=mapunitpoly/);
  for (const k of ['water', 'aerial', 'soils', 'topo'] as const) expect(contextTileUrl(k, 1940)).toContain('{bbox-epsg-3857}');
  const topo = decodeURIComponent(contextTileUrl('topo', 1940));
  expect(topo).toContain('USA_Historical_Topographic_Maps');
  expect(topo).toContain('DateCurrent <= 1940');
});

function fakeMap() {
  const sources: Record<string, { tiles: string[] }> = {};
  const layers: string[] = [];
  const out = {
    sources, layers,
    addedPaint: {} as Record<string, unknown>,
    paintCalls: [] as [string, string, unknown][],
    handlers: {} as Record<string, () => void>,
    isStyleLoaded: () => true, once: () => {}, on: (ev: string, fn: () => void) => { out.handlers[ev] = fn; },
    getSource: (id: string) => sources[id],
    addSource: (id: string, s: { tiles: string[] }) => { sources[id] = s; },
    removeSource: (id: string) => { delete sources[id]; },
    addLayer: (l: { id: string; paint?: unknown }) => { layers.push(l.id); out.addedPaint[l.id] = l.paint; },
    removeLayer: (id: string) => { layers.splice(layers.indexOf(id), 1); },
    getLayer: (id: string) => (layers.includes(id) ? { id } : undefined),
    getCenter: () => ({ lng: -95.98, lat: 36.14 }),
    setPaintProperty: (layer: string, prop: string, v: unknown) => { out.paintCalls.push([layer, prop, v]); },
  };
  return out;
}

test('toggling a context layer adds and removes it; a new topo year swaps its tiles', () => {
  const store = createStore<AppState>(initialState());
  const map = fakeMap();
  mountContextLayers(map as never, store, async () => null);
  expect(map.layers).toEqual([]);
  store.set({ context: { ...store.get().context, water: true } });
  expect(map.layers).toContain('ctx-water');
  store.set({ context: { ...store.get().context, water: false, topo: true } });
  expect(map.layers).not.toContain('ctx-water');
  expect(decodeURIComponent(map.sources['ctx-topo'].tiles[0])).toContain('<= 1940');
  vi.useFakeTimers();
  try {
    // KL-032: dragging the year slider swaps the tiles once it settles, not on every step.
    const added = vi.spyOn(map, 'addSource');
    for (const y of [1930, 1920, 1910, 1900]) store.set({ topoYear: y });
    expect(added).not.toHaveBeenCalled();
    expect(decodeURIComponent(map.sources['ctx-topo'].tiles[0])).toContain('<= 1940');
    vi.advanceTimersByTime(250);
    expect(added).toHaveBeenCalledTimes(1);
    expect(decodeURIComponent(map.sources['ctx-topo'].tiles[0])).toContain('<= 1900');
    expect(map.layers.filter((l) => l === 'ctx-topo')).toHaveLength(1);
    // Turning the layer off while a swap is waiting still takes effect at once.
    store.set({ topoYear: 1890 });
    store.set({ context: { ...store.get().context, topo: false } });
    expect(map.layers).not.toContain('ctx-topo');
    vi.advanceTimersByTime(250);
    expect(map.layers).not.toContain('ctx-topo');
  } finally { vi.useRealTimers(); }
});

test('turning on aerial looks up the photo year at the map centre', async () => {
  const store = createStore<AppState>(initialState());
  const year = vi.fn(async () => 2025);
  mountContextLayers(fakeMap() as never, store, year);
  store.set({ context: { ...store.get().context, aerial: true } });
  await vi.waitFor(() => expect(store.get().aerialYear).toBe(2025));
  expect(year).toHaveBeenCalledWith(36.14, -95.98);
});

test('the NAIP year comes from the newest primary image at the point', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ features: [{ attributes: { year_ts: 2025 } }] })));
  expect(await naipYear(36.14, -95.98, fetcher as never)).toBe(2025);
  expect(await naipYear(36.14, -95.98, (async () => { throw new TypeError('x'); }) as never)).toBeNull();
});

test('a toggle applies while tiles are still loading (style ready, sources busy)', () => {
  const store = createStore<AppState>(initialState());
  const map = { ...fakeMap(), isStyleLoaded: () => false, style: { _loaded: true } };
  mountContextLayers(map as never, store, async () => null);
  store.set({ context: { ...store.get().context, soils: true } });
  expect(map.layers).toContain('ctx-soils');
});

test('the aerial layer is drawn at the chosen opacity and a new value only changes the paint', () => {
  const store = createStore<AppState>({ ...initialState(), aerialOpacity: 85 });
  const map = fakeMap();
  mountContextLayers(map as never, store, async () => null);
  store.set({ context: { ...store.get().context, aerial: true } });
  expect(map.addedPaint['ctx-aerial']).toEqual({ 'raster-opacity': 0.85 });
  const added = vi.spyOn(map, 'addSource');
  store.set({ aerialOpacity: 30 });
  expect(map.paintCalls).toContainEqual(['ctx-aerial', 'raster-opacity', 0.3]);
  expect(added).not.toHaveBeenCalled();
  expect(map.layers.filter((l) => l === 'ctx-aerial')).toHaveLength(1);
});

const aerialOn = (store: ReturnType<typeof createStore<AppState>>) => store.set({ context: { ...store.get().context, aerial: true } });
const tile = (map: ReturnType<typeof fakeMap>) => map.sources['ctx-aerial']?.tiles[0] ?? '';

test('NAIP 2023 is offered as a pick at 0.3 m', () => {
  expect(NAIP_PICKS).toContainEqual({ year: 2023, gsd: 0.3 });
});

test('a picked NAIP year draws from a Planetary Computer mosaic by tile, not by bbox', () => {
  const url = contextTileUrl('aerial', 1940, 'pc1.abc');
  expect(url).toMatch(/^https:\/\/planetarycomputer\.microsoft\.com\/api\/data\/v1\/mosaic\/pc1\.abc\/tiles\/WebMercatorQuad\/\{z\}\/\{x\}\/\{y\}\?/);
  expect(decodeURIComponent(url)).toContain('asset_bidx=image|1,2,3');
  expect(url).not.toContain('{bbox-epsg-3857}');
  expect(contextTileUrl('aerial', 1940, null)).toMatch(/apps\.geo\.fpac\.usda\.gov/);
});

test('registering a NAIP year posts a search for that year and returns the mosaic id', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ searchid: 'pc1.abc' })));
  expect(await registerNaipYear(2023, fetcher as never)).toBe('pc1.abc');
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe('https://planetarycomputer.microsoft.com/api/data/v1/mosaic/register');
  expect(init.method).toBe('POST');
  expect(JSON.parse(init.body as string)).toEqual({ collections: ['naip'], datetime: '2023-01-01T00:00:00Z/2023-12-31T23:59:59Z' });
});

test('registering a NAIP year never throws: a refusal, a bad body or no network is null', async () => {
  expect(await registerNaipYear(2023, (async () => new Response('no', { status: 424 })) as never)).toBeNull();
  expect(await registerNaipYear(2023, (async () => new Response(JSON.stringify({}))) as never)).toBeNull();
  expect(await registerNaipYear(2023, (async () => new Response('not json')) as never)).toBeNull();
  expect(await registerNaipYear(2023, (async () => { throw new TypeError('x'); }) as never)).toBeNull();
});

test('a picked year keeps the newest-year photos until its mosaic id arrives, then replaces them', async () => {
  const store = createStore<AppState>(initialState());
  const map = fakeMap();
  const register = vi.fn(async () => 'pc1.abc');
  mountContextLayers(map as never, store, async () => 2025, register);
  aerialOn(store);
  expect(tile(map)).toMatch(/fpac/);
  store.set({ aerialPick: 2023 });
  expect(register).toHaveBeenCalledWith(2023);
  expect(tile(map)).toMatch(/fpac/);
  await vi.waitFor(() => expect(tile(map)).toContain('/mosaic/pc1.abc/'));
  expect(map.layers.filter((l) => l === 'ctx-aerial')).toHaveLength(1);
  store.set({ aerialPick: null });
  await vi.waitFor(() => expect(tile(map)).toMatch(/fpac/));
});

test('with a year already picked, turning aerial on draws the mosaic and skips the newest-year lookup', async () => {
  const store = createStore<AppState>({ ...initialState(), aerialPick: 2023 });
  const map = fakeMap();
  const year = vi.fn(async () => 2025);
  mountContextLayers(map as never, store, year, async () => 'pc1.abc');
  expect(map.layers).toEqual([]);
  aerialOn(store);
  await vi.waitFor(() => expect(tile(map)).toContain('/mosaic/pc1.abc/'));
  expect(year).not.toHaveBeenCalled();
});

test('a failed registration keeps the newest-year photos, says so, and is not retried in a loop', async () => {
  const store = createStore<AppState>(initialState());
  const map = fakeMap();
  const register = vi.fn(async () => null);
  mountContextLayers(map as never, store, async () => 2025, register);
  aerialOn(store);
  store.set({ aerialPick: 2023 });
  await vi.waitFor(() => expect(store.get().aerialPickStatus).toBe('unavailable'));
  store.set({ aerialOpacity: 40 });
  store.set({ aerialOpacity: 50 });
  await Promise.resolve();
  expect(register).toHaveBeenCalledTimes(1);
  expect(tile(map)).toMatch(/fpac/);
});

test('a mosaic id older than 12 hours is registered again when the map moves', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2026-12-15T00:00:00Z'));
    const store = createStore<AppState>({ ...initialState(), aerialPick: 2023 });
    const map = fakeMap();
    const register = vi.fn().mockResolvedValueOnce('pc1.old').mockResolvedValueOnce('pc1.new');
    mountContextLayers(map as never, store, async () => null, register);
    aerialOn(store);
    await vi.waitFor(() => expect(tile(map)).toContain('/mosaic/pc1.old/'));
    map.handlers.moveend?.();
    expect(register).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-12-15T13:00:00Z'));
    map.handlers.moveend?.();
    await vi.waitFor(() => expect(tile(map)).toContain('/mosaic/pc1.new/'));
    expect(register).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});
