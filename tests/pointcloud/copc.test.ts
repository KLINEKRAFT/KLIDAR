import { Blob as NodeBlob } from 'node:buffer';
import { CopcError, collectCopcNodes, fileSource, readCopc } from '../../src/pointcloud/copc';
import { buildCopc, bytesSource, RECORD } from './fakeCopc';

const WKT = 'PROJCS["WGS 84 / UTM zone 15N",GEOGCS["WGS 84"],UNIT["metre",1]]';
const P = (n: number): [number, number, number, number][] => Array.from({ length: n }, (_, i) => [i, i, 1, 2]);

test('reads the header fields, the COPC cube and the WKT', async () => {
  const { src } = buildCopc({
    nodes: [{ key: '0-0-0-0', points: P(3) }], wkt: WKT, scale: 0.01, offset: [500000, 4000000, 0], center: [500100, 4000100, 50], halfSize: 256,
  });
  const f = await readCopc(src);
  expect(f.format).toBe(7);
  expect(f.recordLength).toBe(RECORD);
  expect(f.scale).toEqual([0.01, 0.01, 0.01]);
  expect(f.offset).toEqual([500000, 4000000, 0]);
  expect(f.pointCount).toBe(3);
  expect(f.center).toEqual([500100, 4000100, 50]);
  expect(f.halfSize).toBe(256);
  expect(f.wkt).toBe(WKT);
  expect(f.min[0]).toBe(0);
  expect(f.max[0]).toBe(2);
});

test('a file with no projection record has a null wkt', async () => {
  const { src } = buildCopc({ nodes: [{ key: '0-0-0-0', points: P(1) }] });
  expect((await readCopc(src)).wkt).toBeNull();
});

test('a file without the copc VLR is not-copc', async () => {
  const { src } = buildCopc({ nodes: [{ key: '0-0-0-0', points: P(1) }], noCopcVlr: true, wkt: WKT });
  await expect(readCopc(src)).rejects.toMatchObject({ name: 'CopcError', code: 'not-copc' });
});

test('bytes that are not LAS are not-copc', async () => {
  const junk = new Uint8Array(600).map((_, i) => (i * 37) & 255);
  const err = await readCopc(bytesSource(junk)).catch(e => e);
  expect(err).toBeInstanceOf(CopcError);
  expect(err.code).toBe('not-copc');
  await expect(readCopc(bytesSource(new Uint8Array(0)))).rejects.toMatchObject({ code: 'not-copc' });
});

test('a LAS file older than 1.4 is not-copc', async () => {
  const { bytes } = buildCopc({ nodes: [{ key: '0-0-0-0', points: P(1) }] });
  const old = bytes.slice();
  old[25] = 2;
  await expect(readCopc(bytesSource(old))).rejects.toMatchObject({ code: 'not-copc' });
});

test('a truncated file is unreadable', async () => {
  const { bytes } = buildCopc({ nodes: [{ key: '0-0-0-0', points: P(5) }], wkt: WKT });
  await expect(readCopc(bytesSource(bytes.slice(0, 200)))).rejects.toMatchObject({ code: 'unreadable' });
  await expect(readCopc(bytesSource(bytes.slice(0, 420)))).rejects.toMatchObject({ code: 'unreadable' });
});

test('a source that fails to read is unreadable', async () => {
  const src = { size: 1000, read: async () => { throw new Error('gone'); } };
  await expect(readCopc(src)).rejects.toMatchObject({ code: 'unreadable' });
});

const quad = () => buildCopc({
  nodes: [
    { key: '0-0-0-0', points: P(2) },
    { key: '1-0-0-0', points: P(3) },
    { key: '1-1-0-0', points: P(4) },
    { key: '1-0-1-0', points: P(5) },
    { key: '1-1-1-0', points: P(6) },
  ],
  center: [1000, 1000, 0], halfSize: 100, wkt: WKT,
});

test('collects only the nodes that touch the box', async () => {
  const { src, bytes } = quad();
  const f = await readCopc(src);
  // the cube spans 900..1100; depth-1 tile (1,0) is x 1000..1100, y 900..1000
  const nodes = await collectCopcNodes(src, f, { minX: 1040, minY: 920, maxX: 1060, maxY: 940 });
  expect(nodes.map(n => n.key).sort()).toEqual(['0-0-0-0', '1-1-0-0']);
  const tile = nodes.find(n => n.key === '1-1-0-0')!;
  expect(tile.count).toBe(4);
  expect(tile.size).toBe(4 * RECORD);
  expect(tile.offset + tile.size).toBeLessThanOrEqual(bytes.length);
});

test('a box over the corner touches all four tiles', async () => {
  const { src } = quad();
  const f = await readCopc(src);
  const nodes = await collectCopcNodes(src, f, { minX: 990, minY: 990, maxX: 1010, maxY: 1010 });
  expect(nodes).toHaveLength(5);
});

test('a box outside the cube touches nothing', async () => {
  const { src } = quad();
  const f = await readCopc(src);
  expect(await collectCopcNodes(src, f, { minX: 5000, minY: 5000, maxX: 5100, maxY: 5100 })).toEqual([]);
});

test('follows a child hierarchy page', async () => {
  const { src } = buildCopc({
    nodes: [{ key: '0-0-0-0', points: P(2) }, { key: '1-0-0-0', points: P(3) }, { key: '2-0-0-0', points: P(7) }],
    center: [1000, 1000, 0], halfSize: 100,
    childPage: { key: '1-0-0-0', nodes: ['1-0-0-0', '2-0-0-0'] },
  });
  const f = await readCopc(src);
  const nodes = await collectCopcNodes(src, f, { minX: 905, minY: 905, maxX: 910, maxY: 910 });
  expect(nodes.map(n => `${n.key}:${n.count}`).sort()).toEqual(['0-0-0-0:2', '1-0-0-0:3', '2-0-0-0:7']);
});

test('skips nodes with zero points', async () => {
  const { src } = buildCopc({
    nodes: [{ key: '0-0-0-0', points: [] }, { key: '1-0-0-0', points: P(3) }],
    center: [1000, 1000, 0], halfSize: 100,
  });
  const f = await readCopc(src);
  const nodes = await collectCopcNodes(src, f, { minX: 905, minY: 905, maxX: 910, maxY: 910 });
  expect(nodes.map(n => n.key)).toEqual(['1-0-0-0']);
});

test('a hierarchy page that cannot be read is unreadable', async () => {
  const { bytes } = quad();
  const f = await readCopc(bytesSource(bytes));
  const broken = { size: bytes.length, read: async () => { throw new Error('io'); } };
  await expect(collectCopcNodes(broken, f, { minX: 900, minY: 900, maxX: 1100, maxY: 1100 })).rejects.toMatchObject({ code: 'unreadable' });
});

test('fileSource reads byte ranges from a Blob', async () => {
  // jsdom's Blob has no arrayBuffer(); the browser and the worker do, and so does Node's.
  const blob = new NodeBlob([new Uint8Array([1, 2, 3, 4, 5, 6])]) as unknown as Blob;
  const s = fileSource(blob);
  expect(s.size).toBe(6);
  expect([...(await s.read(2, 5))]).toEqual([3, 4, 5]);
});
