import { exportImageTileUrl, createTileHealth, canadaTileUrl } from '../../src/map/terrain';
import { createStore, initialState } from '../../src/state/store';

test('hillshade tile url', () => {
  const u = decodeURIComponent(exportImageTileUrl('hillshade'));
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
  expect(decodeURIComponent(exportImageTileUrl('relief'))).toContain('Hillshade Multidirectional');
  expect(decodeURIComponent(exportImageTileUrl('slope'))).toContain('"rasterFunction":"Slope Degrees"');
});

test('tile urls go straight to the public service, never through a proxy', () => {
  expect(exportImageTileUrl('slope')).not.toContain('/api/');
  expect(exportImageTileUrl('slope').startsWith('https://elevation.nationalmap.gov/')).toBe(true);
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
  expect(exportImageTileUrl('hillshade', { px: 512 })).toContain('size=512,512');
  expect(exportImageTileUrl('hillshade', { px: 256 })).toContain('size=256,256');
  expect(canadaTileUrl('hillshade', 512)).toContain('WIDTH=512&HEIGHT=512');
});

test('base hillshade is a cached tile service, so the map is never empty while lidar loads', async () => {
  const { BASE_TILES } = await import('../../src/map/terrain');
  expect(BASE_TILES).toContain('{z}/{y}/{x}');
  expect(BASE_TILES.startsWith('https://')).toBe(true);
  expect(BASE_TILES).not.toContain('/api/');
});
