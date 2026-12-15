import { contextTileUrl, mountContextLayers, naipYear } from '../../src/map/contextLayers';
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
    isStyleLoaded: () => true, once: () => {}, on: () => {},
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
