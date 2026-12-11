import { mercator, groundBox, nodeBox, collectNodes, readHeader, readRecord, keepEvery, type Ept } from '../../src/pointcloud/ept';

test('mercator matches EPSG:3857', () => {
  expect(mercator(-180, 0)[0]).toBeCloseTo(-20037508.34, 1);
  expect(mercator(0, 0)[1]).toBeCloseTo(0, 6);
  const [x, y] = mercator(-95.99, 36.15);
  expect(x).toBeCloseTo(-10685557.92, 1);
  expect(y).toBeCloseTo(4321280.82, 1);
});

test('groundBox is a box of the given ground size, widened for mercator scale', () => {
  const b = groundBox(-95.99, 36.15, 150);
  const k = 1 / Math.cos((36.15 * Math.PI) / 180);
  expect(b.maxX - b.minX).toBeCloseTo(150 * k, 3);
  expect(b.maxY - b.minY).toBeCloseTo(150 * k, 3);
  expect(b.scale).toBeCloseTo(1 / k, 6);
});

const ept: Ept = { bounds: [0, 0, 0, 800, 800, 800], points: 1, dataType: 'laszip', hierarchyType: 'json' };

test('nodeBox splits the cube by depth', () => {
  expect(nodeBox(ept, '1-1-0-0')).toEqual({ minX: 400, minY: 0, maxX: 800, maxY: 400 });
  expect(nodeBox(ept, '2-3-3-1')).toEqual({ minX: 600, minY: 600, maxX: 800, maxY: 800 });
});

test('collectNodes walks only nodes that overlap the box, loading sub-hierarchies', async () => {
  const files: Record<string, Record<string, number>> = {
    '0-0-0-0': { '0-0-0-0': 100, '1-0-0-0': 50, '1-1-1-0': 50, '2-0-0-0': -1 },
    '2-0-0-0': { '2-0-0-0': 30, '3-0-0-0': 10, '3-1-1-0': 0 },
  };
  const get = vi.fn(async (k: string) => files[k]);
  const box = { minX: 10, minY: 10, maxX: 90, maxY: 90, scale: 1 };
  const keys = (await collectNodes(ept, get, box)).map(n => n.key);
  expect(keys).toEqual(['0-0-0-0', '1-0-0-0', '2-0-0-0', '3-0-0-0']);
  expect(get).toHaveBeenCalledWith('2-0-0-0');
});

function lasHeader(fmt: number, len: number): ArrayBuffer {
  const b = new ArrayBuffer(227); const v = new DataView(b);
  v.setUint8(104, fmt | 0x80); v.setUint16(105, len, true);
  [0.01, 0.01, 0.001, 100, 200, 0].forEach((x, i) => v.setFloat64(131 + 8 * i, x, true));
  return b;
}

test('readHeader reads format, record length, scale and offset', () => {
  expect(readHeader(new DataView(lasHeader(1, 28)))).toEqual({ format: 1, length: 28, scale: [0.01, 0.01, 0.001], offset: [100, 200, 0] });
});

test('readRecord reads x, y, z, intensity and class for old and new point formats', () => {
  const h = readHeader(new DataView(lasHeader(1, 28)));
  const r = new DataView(new ArrayBuffer(30));
  r.setInt32(0, 150, true); r.setInt32(4, -50, true); r.setInt32(8, 21500, true); r.setUint16(12, 900, true); r.setUint8(15, 0b11100010);
  expect(readRecord(r, h)).toEqual({ x: 101.5, y: 199.5, z: 21.5, intensity: 900, cls: 2 });
  const h6 = { ...h, format: 6 };
  r.setUint8(16, 18);
  expect(readRecord(r, h6).cls).toBe(18);
});

test('keepEvery thins evenly to stay under the cap', () => {
  expect(keepEvery(100, 1000)).toBe(1);
  expect(keepEvery(2500, 1000)).toBe(3);
});
