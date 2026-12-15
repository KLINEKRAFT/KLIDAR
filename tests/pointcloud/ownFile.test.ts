import { bytesSource, buildCopc } from './fakeCopc';
import { getOwnFile, inspectOwnFile, setOwnFile } from '../../src/pointcloud/ownFile';

const UTM15 = 'PROJCS["WGS 84 / UTM zone 15N",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",-93],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["metre",1]]';
const GEOG = 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]';

const good = (wkt: string | null = UTM15) => buildCopc({
  nodes: [{ key: '0-0-0-0', points: [[230000, 4000000, 200, 2], [230500, 4000300, 210, 2], [230200, 4000100, 205, 5]] }],
  center: [230250, 4000150, 200], halfSize: 1000, wkt,
});

test('a good file gives its name, lng/lat bounds, point count and WKT', async () => {
  const r = await inspectOwnFile(good().src, 'site.copc.laz');
  expect('data' in r).toBe(true);
  if (!('data' in r)) return;
  expect(r.data.name).toBe('site.copc.laz');
  expect(r.data.points).toBe(3);
  expect(r.data.wkt).toBe(UTM15);
  const [w, s, e, n] = r.data.bounds;
  expect(w).toBeLessThan(e);
  expect(s).toBeLessThan(n);
  expect(w).toBeGreaterThan(-96.1);
  expect(e).toBeLessThan(-95.9);
  expect(s).toBeGreaterThan(36.0);
  expect(n).toBeLessThan(36.2);
});

test('plain bytes give not-copc', async () => {
  const junk = new Uint8Array(900).map((_, i) => (i * 31) & 255);
  expect(await inspectOwnFile(bytesSource(junk), 'x.laz')).toEqual({ error: 'not-copc' });
});

test('a LAS 1.4 file without the copc record gives not-copc', async () => {
  const f = buildCopc({ nodes: [{ key: '0-0-0-0', points: [[1, 1, 1, 2]] }], noCopcVlr: true, wkt: UTM15 });
  expect(await inspectOwnFile(f.src, 'x.laz')).toEqual({ error: 'not-copc' });
});

test('a file with no WKT, or a geographic one, gives unknown-crs', async () => {
  expect(await inspectOwnFile(good(null).src, 'x.copc.laz')).toEqual({ error: 'unknown-crs' });
  expect(await inspectOwnFile(good(GEOG).src, 'x.copc.laz')).toEqual({ error: 'unknown-crs' });
  expect(await inspectOwnFile(good('not a projection').src, 'x.copc.laz')).toEqual({ error: 'unknown-crs' });
});

test('a truncated file gives unreadable', async () => {
  const { bytes } = good();
  expect(await inspectOwnFile(bytesSource(bytes.slice(0, 300)), 'x.copc.laz')).toEqual({ error: 'unreadable' });
});

test('a source that throws gives unreadable and never throws', async () => {
  const src = { size: 5000, read: async () => { throw new Error('gone'); } };
  expect(await inspectOwnFile(src, 'x.copc.laz')).toEqual({ error: 'unreadable' });
});

test('setOwnFile and getOwnFile hold the file', () => {
  expect(getOwnFile()).toBeNull();
  const f = new File([new Uint8Array(4)], 'a.copc.laz');
  setOwnFile(f);
  expect(getOwnFile()).toBe(f);
  setOwnFile(null);
  expect(getOwnFile()).toBeNull();
});
