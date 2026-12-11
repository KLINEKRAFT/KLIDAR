import { exportImageTileUrl, createTileHealth, canadaTileUrl } from '../../src/map/terrain';
import { createStore, initialState } from '../../src/state/store';
import handler from '../../api/proxy';

test('hillshade tile url', () => {
  const u = decodeURIComponent(exportImageTileUrl('hillshade', { viaProxy: false }));
  expect(u).toContain('3DEPElevation/ImageServer/exportImage');
  expect(u).toContain('bbox={bbox-epsg-3857}');
  expect(u).toContain('bboxSR=3857');
  expect(u).toContain('imageSR=3857');
  expect(u).toContain('size=256,256');
  expect(u).toContain('format=png');
  expect(u).toContain('f=image');
  expect(u).toContain('"rasterFunction":"Hillshade Multidirectional"');
});

test('relief preview uses multidirectional hillshade, slope uses slope degrees', () => {
  expect(decodeURIComponent(exportImageTileUrl('relief', { viaProxy: false }))).toContain('Hillshade Multidirectional');
  expect(decodeURIComponent(exportImageTileUrl('slope', { viaProxy: false }))).toContain('"rasterFunction":"Slope Degrees"');
});

test('proxied url keeps the bbox placeholder unencoded', () => {
  const u = exportImageTileUrl('slope', { viaProxy: true });
  expect(u.startsWith('/api/proxy?u=')).toBe(true);
  expect(u).toContain('&bbox={bbox-epsg-3857}');
  expect(u.split('&bbox=')[0]).not.toContain('bbox%3D');
});

test('proxy appends bbox to the upstream query', async () => {
  const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('png', { status: 200 }));
  const tpl = exportImageTileUrl('slope', { viaProxy: true }).replace('{bbox-epsg-3857}', '1,2,3,4');
  await handler(new Request('https://k.test' + tpl));
  expect(new URL(f.mock.calls[0][0] as string).searchParams.get('bbox')).toBe('1,2,3,4');
  f.mockRestore();
});

test('three tile errors in a row mark terrain unavailable; a load clears it', () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  const h = createTileHealth(s);
  h.error(); h.error();
  expect(s.get().terrainStatus).toBe('ok');
  h.error();
  expect(s.get().terrainStatus).toBe('unavailable');
  h.load();
  expect(s.get().terrainStatus).toBe('ok');
});

test('a load between errors resets the count', () => {
  const s = createStore({ ...initialState(), terrainStatus: 'ok' as const });
  const h = createTileHealth(s);
  h.error(); h.error(); h.load(); h.error(); h.error();
  expect(s.get().terrainStatus).toBe('ok');
});

test('tile health never overrides no-coverage', () => {
  const s = createStore({ ...initialState(), terrainStatus: 'no-coverage' as const });
  const h = createTileHealth(s);
  h.error(); h.error(); h.error(); h.load();
  expect(s.get().terrainStatus).toBe('no-coverage');
});

test('Canada draws from the NRCan HRDEM WMS: DTM hillshade, or grey slope for the slope view', () => {
  const h = canadaTileUrl('hillshade');
  expect(h).toContain('datacube.services.geo.ca/wrapper/ogc/elevation-hrdem-mosaic');
  expect(h).toContain('LAYERS=dtm-hillshade');
  expect(h).toContain('BBOX={bbox-epsg-3857}');
  expect(h).toContain('TRANSPARENT=true');
  expect(canadaTileUrl('relief')).toContain('LAYERS=dtm-hillshade');
  const s = canadaTileUrl('slope');
  expect(s).toContain('LAYERS=dtm-slope');
  expect(s).toContain('STYLES=slope_grey');
});

test('retina screens get 512 px terrain tiles drawn into the same 256 px slots', async () => {
  const { tilePx } = await import('../../src/map/terrain');
  expect(tilePx(1)).toBe(256);
  expect(tilePx(2)).toBe(512);
  expect(tilePx(3)).toBe(512);
  expect(exportImageTileUrl('hillshade', { viaProxy: false, px: 512 })).toContain('size=512,512');
  expect(exportImageTileUrl('hillshade', { viaProxy: false, px: 256 })).toContain('size=256,256');
  expect(canadaTileUrl('hillshade', 512)).toContain('WIDTH=512&HEIGHT=512');
});
