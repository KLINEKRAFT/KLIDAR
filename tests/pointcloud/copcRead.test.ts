import { readCopc, CopcError, type ByteSource } from '../../src/pointcloud/copc';
import { readCopcPointsInBox, type CopcLaz } from '../../src/pointcloud/copcRead';
import type { Crs } from '../../src/pointcloud/crs';
import { buildCopc, RECORD, type FakeNode } from './fakeCopc';

const LAT = 36.15, LNG = -95.99;
// a flat fake grid: the spot sits at file (1000, 2000); one degree is 1e5 file units
const OX = 1000, OY = 2000;
const crsOf = (unitM = 1): Crs => ({
  unitM,
  toLngLat: (x, y) => [LNG + (x - OX) / 1e5, LAT + (y - OY) / 1e5],
  fromLngLat: (lng, lat) => [OX + (lng - LNG) * 1e5, OY + (lat - LAT) * 1e5],
});

/** A decoder that hands back the raw records the chunk holds, as laz-perf would after decompressing. */
function fakeLaz(): CopcLaz {
  const heap = new Uint8Array(1 << 20);
  const sizes = new Map<number, number>();
  let next = 8;
  return {
    HEAPU8: heap,
    _malloc: (n: number) => { const p = next; sizes.set(p, n); next += n + 8; return p; },
    _free: () => {},
    ChunkDecoder: class {
      at = 0; len = 0; start = 0;
      open(_format: number, length: number, p: number) { this.len = length; this.start = p; this.at = 0; }
      getPoint(dest: number) { heap.copyWithin(dest, this.start + this.at * this.len, this.start + (this.at + 1) * this.len); this.at++; }
      delete() {}
    },
  };
}

const build = (nodes: FakeNode[], o: { unitM?: number; scale?: number; offset?: [number, number, number] } = {}) =>
  buildCopc({ nodes, center: [OX, OY, 0], halfSize: 100000, scale: o.scale ?? 0.01, offset: o.offset ?? [0, 0, 0] });

test('returns points inside the box in metres around the spot, ignoring points outside it', async () => {
  const { src } = build([{ key: '0-0-0-0', points: [[OX, OY, 200, 2], [OX + 10, OY - 20, 201, 5], [OX + 400, OY, 250, 2], [OX, OY - 300, 250, 2]] }]);
  const file = await readCopc(src);
  const p = await readCopcPointsInBox(src, file, crsOf(), LAT, LNG, fakeLaz());
  expect(p.n).toBe(2);
  const pts = Array.from({ length: p.n }, (_, i) => [Math.round(p.x[i]), Math.round(p.y[i]), p.z[i], p.cls[i]]).sort((a, b) => a[0] - b[0]);
  expect(pts).toEqual([[0, 0, 200, 2], [10, -20, 201, 5]]);
  expect(p.zMin).toBeGreaterThan(199);
  expect(p.dataset).toBe('');
  expect(p.year).toBe(0);
});

test('a US-foot file comes out in metres, heights too', async () => {
  const FT = 0.3048006096012192;
  // 100 ft east of the spot and 10 ft up
  const { src } = build([{ key: '0-0-0-0', points: [[OX, OY, 100, 2], [OX + 100, OY, 110, 2], [OX + 400, OY, 110, 2]] }]);
  const file = await readCopc(src);
  const p = await readCopcPointsInBox(src, file, crsOf(FT), LAT, LNG, fakeLaz());
  // 150 m box is 492 ft wide, so 400 ft east is outside the 246 ft half side
  expect(p.n).toBe(2);
  const east = [...p.x].sort((a, b) => a - b);
  expect(east[0]).toBeCloseTo(0, 3);
  expect(east[1]).toBeCloseTo(100 * FT, 2);
  const zs = [...p.z].sort((a, b) => a - b);
  expect(zs[0]).toBeCloseTo(100 * FT, 2);
  expect(zs[1]).toBeCloseTo(110 * FT, 2);
});

test('thins to the cap, and density counts the points before thinning', async () => {
  const pts: [number, number, number, number][] = Array.from({ length: 100 }, (_, i) => [OX + (i % 10), OY + Math.floor(i / 10), 200, 2]);
  const { src } = build([{ key: '0-0-0-0', points: pts }]);
  const file = await readCopc(src);
  const p = await readCopcPointsInBox(src, file, crsOf(), LAT, LNG, fakeLaz(), { cap: 10, sizeM: 150 });
  expect(p.n).toBeLessThanOrEqual(10);
  expect(p.n).toBeGreaterThan(4);
  expect(p.stats!.densityPerM2).toBeCloseTo(100 / (150 * 150), 6);
});

test('reports groundShare from class 2', async () => {
  const pts: [number, number, number, number][] = [[OX, OY, 1, 2], [OX + 1, OY, 1, 2], [OX + 2, OY, 5, 5], [OX + 3, OY, 5, 1]];
  const { src } = build([{ key: '0-0-0-0', points: pts }]);
  const file = await readCopc(src);
  const p = await readCopcPointsInBox(src, file, crsOf(), LAT, LNG, fakeLaz());
  expect(p.stats!.groundShare).toBeCloseTo(0.5, 6);
});

/** A source whose reads at the given offsets fail the first `times` tries. */
function flaky(src: ByteSource, offsets: Set<number>, times: number): { src: ByteSource; tries: Map<number, number> } {
  const tries = new Map<number, number>();
  return {
    tries,
    src: {
      size: src.size,
      read: async (s, e) => {
        if (offsets.has(s)) {
          const n = (tries.get(s) ?? 0) + 1;
          tries.set(s, n);
          if (n <= times) throw new Error('io');
        }
        return src.read(s, e);
      },
    },
  };
}

const two = (): FakeNode[] => [
  { key: '0-0-0-0', points: [[OX, OY, 200, 2]] },
  { key: '1-1-1-0', points: [[OX + 5, OY + 5, 201, 2], [OX + 6, OY + 6, 202, 2]] },
];

test('a node that cannot be read is retried once, then left out', async () => {
  const { src } = build(two());
  const file = await readCopc(src);
  const { collectCopcNodes } = await import('../../src/pointcloud/copc');
  const nodes = await collectCopcNodes(src, file, { minX: OX - 80, minY: OY - 80, maxX: OX + 80, maxY: OY + 80 });
  const tile = nodes.find(n => n.key === '1-1-1-0')!;

  const once = flaky(src, new Set([tile.offset]), 1);
  const a = await readCopcPointsInBox(once.src, file, crsOf(), LAT, LNG, fakeLaz(), { retryMs: 0 });
  expect(a.n).toBe(3);
  expect(once.tries.get(tile.offset)).toBe(2);

  const always = flaky(src, new Set([tile.offset]), 99);
  const b = await readCopcPointsInBox(always.src, file, crsOf(), LAT, LNG, fakeLaz(), { retryMs: 0 });
  expect(b.n).toBe(1);
  expect(always.tries.get(tile.offset)).toBe(2);
});

test('all nodes failing throws', async () => {
  const { src } = build(two());
  const file = await readCopc(src);
  const dead = { size: src.size, read: async (s: number, e: number) => { if (s >= file.rootHierarchy.offset + file.rootHierarchy.size) throw new Error('io'); return src.read(s, e); } };
  const err = await readCopcPointsInBox(dead, file, crsOf(), LAT, LNG, fakeLaz(), { retryMs: 0 }).catch(e => e);
  expect(err).toBeInstanceOf(CopcError);
  expect(err.code).toBe('unreadable');
});

test('a node that is shorter than its size says is left out, not decoded', async () => {
  const { src } = build(two());
  const file = await readCopc(src);
  const short = { size: src.size, read: async (s: number, e: number) => { const b = await src.read(s, e); return s >= file.rootHierarchy.offset + file.rootHierarchy.size && e - s === 2 * RECORD ? b.slice(0, RECORD) : b; } };
  const p = await readCopcPointsInBox(short, file, crsOf(), LAT, LNG, fakeLaz(), { retryMs: 0 });
  expect(p.n).toBe(1);
});

test('no node in the box gives an empty set', async () => {
  const { src } = build([{ key: '0-0-0-0', points: [[OX + 5000, OY, 200, 2]] }]);
  const file = await readCopc(src);
  const p = await readCopcPointsInBox(src, file, crsOf(), LAT, LNG, fakeLaz());
  expect(p.n).toBe(0);
  expect(p.stats).toEqual({ densityPerM2: 0, groundShare: 0 });
});

test('a spot far outside the file gives an empty set without reading points', async () => {
  const { src } = build(two());
  const file = await readCopc(src);
  const p = await readCopcPointsInBox(src, file, crsOf(), LAT + 5, LNG, fakeLaz());
  expect(p.n).toBe(0);
});

test('progress counts nodes', async () => {
  const { src } = build(two());
  const file = await readCopc(src);
  const seen: [number, number][] = [];
  await readCopcPointsInBox(src, file, crsOf(), LAT, LNG, fakeLaz(), { onProgress: (d, t) => seen.push([d, t]) });
  expect(seen).toEqual([[1, 2], [2, 2]]);
});
