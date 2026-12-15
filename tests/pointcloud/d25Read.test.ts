import { crsFromWkt } from '../../src/pointcloud/crs';
import { WKT_NORTH } from '../../src/pointcloud/d25';
import type { D25Tile } from '../../src/pointcloud/d25Index';
import { D25_DATASET, D25_YEAR, D25Error, readD25PointsInBox, readLasWkt } from '../../src/pointcloud/d25Read';
import { FetchError } from '../../src/pointcloud/read';
import { fakeLaz, makeTile, type FakePoint } from './fakeD25';

const LAT = 35.7484, LNG = -95.3694;
const [CX, CY] = crsFromWkt(WKT_NORTH, [2748000, 282000])!.fromLngLat(LNG, LAT);
const FT = 0.3048006096012192;
const T1: D25Tile = { block: 3, x: 2748000, y: 282000 };
const T2: D25Tile = { block: 3, x: 2750000, y: 282000 };
const at = (dx: number, dy: number, z = 1000, cls = 2): FakePoint => ({ x: CX + dx, y: CY + dy, z, cls });
const key = (t: D25Tile) => `${t.block}/${t.x}/${t.y}`;
const source = (tiles: Record<string, Uint8Array | Error | (() => Uint8Array)>) => async (t: D25Tile) => {
  const v = tiles[key(t)];
  if (v instanceof Error) throw v;
  return typeof v === 'function' ? v() : v;
};

describe('readLasWkt', () => {
  test('finds the projection text in a tile', () => {
    expect(readLasWkt(makeTile(WKT_NORTH, [at(0, 0)]))).toBe(WKT_NORTH);
  });
  test('is null for a tile without a projection record, a scrap of bytes, and a record that runs past the end', () => {
    expect(readLasWkt(makeTile(null, [at(0, 0)]))).toBeNull();
    expect(readLasWkt(new Uint8Array(10))).toBeNull();
    const cut = makeTile(WKT_NORTH, []);
    expect(readLasWkt(cut.slice(0, 375 + 54 + 20))).toBeNull();
  });
});

describe('readD25PointsInBox', () => {
  test('reads points in metres around the spot, from feet, and drops those outside the box', async () => {
    const tile = makeTile(WKT_NORTH, [at(10, 0, 1000), at(0, -20, 1001, 5), at(400, 0), at(0, -400)]);
    const p = await readD25PointsInBox([T1], LAT, LNG, fakeLaz(), { fetcher: source({ [key(T1)]: tile }) });
    expect(p.n).toBe(2);
    expect(Array.from(p.x)).toEqual([expect.closeTo(10 * FT, 2), expect.closeTo(0, 2)]);
    expect(Array.from(p.y)).toEqual([expect.closeTo(0, 2), expect.closeTo(-20 * FT, 2)]);
    expect(p.z[0]).toBeCloseTo(1000 * FT, 2);
    expect(p.z[1]).toBeCloseTo(1001 * FT, 2);
    expect(Array.from(p.cls)).toEqual([2, 5]);
    expect(p.dataset).toBe(D25_DATASET);
    expect(p.year).toBe(D25_YEAR);
    expect(p.boxM).toBe(150);
  });

  test('two tiles: points and stats cover both, each point once', async () => {
    const a = makeTile(WKT_NORTH, [at(10, 0), at(20, 0, 1000, 1)]);
    const b = makeTile(WKT_NORTH, [at(-10, 5, 1000, 2)]);
    const p = await readD25PointsInBox([T1, T2], LAT, LNG, fakeLaz(), { fetcher: source({ [key(T1)]: a, [key(T2)]: b }) });
    expect(p.n).toBe(3);
    expect(p.stats!.densityPerM2).toBeCloseTo(3 / (150 * 150), 8);
    expect(p.stats!.groundShare).toBeCloseTo(2 / 3, 8);
  });

  test('a cap thins the points but not the density or ground share', async () => {
    const pts: FakePoint[] = [];
    for (let i = 0; i < 1000; i++) pts.push(at((i % 40) * 6 - 120, Math.floor(i / 40) * 6 - 70, 1000, i % 4 === 0 ? 2 : 1));
    const p = await readD25PointsInBox([T1], LAT, LNG, fakeLaz(), { fetcher: source({ [key(T1)]: makeTile(WKT_NORTH, pts) }), cap: 100 });
    expect(p.n).toBe(100);
    expect(p.stats!.densityPerM2).toBeCloseTo(1000 / (150 * 150), 8);
    expect(p.stats!.groundShare).toBeCloseTo(0.25, 8);
  });

  test('a cap that does not divide the count evenly still keeps nearly all of it', async () => {
    const pts: FakePoint[] = [];
    for (let i = 0; i < 1000; i++) pts.push(at((i % 40) * 6 - 120, Math.floor(i / 40) * 6 - 70));
    const p = await readD25PointsInBox([T1], LAT, LNG, fakeLaz(), { fetcher: source({ [key(T1)]: makeTile(WKT_NORTH, pts) }), cap: 600 });
    expect(p.n).toBe(600);
  });

  test('a box over a tile edge is thinned by one stride, so the density does not step at the edge', async () => {
    // Two tiles with the same even grid of points (one every 20 ft). The box sits 100 ft west of their shared
    // edge, so tile 1 holds about 70% of it and tile 2 about 30%.
    const grid = (t: D25Tile): FakePoint[] => {
      const out: FakePoint[] = [];
      for (let i = 0; i < 100; i++) for (let j = 0; j < 100; j++) out.push({ x: t.x + 10 + i * 20, y: t.y + 10 + j * 20, z: 1000, cls: 2 });
      return out;
    };
    const crs = crsFromWkt(WKT_NORTH, [2748000, 282000])!;
    const [lng, lat] = crs.toLngLat(2749900, 283000);
    const p = await readD25PointsInBox([T1, T2], lat, lng, fakeLaz(), { fetcher: source({ [key(T1)]: makeTile(WKT_NORTH, grid(T1)), [key(T2)]: makeTile(WKT_NORTH, grid(T2)) }), cap: 200 });
    const [cx] = crs.fromLngLat(lng, lat);
    const edge = (2750000 - cx) * FT;
    const west = Array.from(p.x).filter((x) => x < edge).length, east = p.n - west;
    const westAll = 17 * 25, eastAll = 7 * 25;
    expect(west / westAll / (east / eastAll)).toBeGreaterThan(0.75);
    expect(west / westAll / (east / eastAll)).toBeLessThan(1.33);
    expect(p.n).toBeLessThanOrEqual(200);
  });

  test('a tile that fails once is tried again', async () => {
    let calls = 0;
    const tile = makeTile(WKT_NORTH, [at(0, 0)]);
    const p = await readD25PointsInBox([T1], LAT, LNG, fakeLaz(), {
      fetcher: async () => { if (++calls === 1) throw new Error('503'); return tile; }, retryMs: 0,
    });
    expect(p.n).toBe(1);
    expect(calls).toBe(2);
  });

  test('one tile failing for good fails the whole read, never a thinner result', async () => {
    const ok = makeTile(WKT_NORTH, [at(0, 0)]);
    await expect(readD25PointsInBox([T1, T2], LAT, LNG, fakeLaz(), { fetcher: source({ [key(T1)]: ok, [key(T2)]: new Error('503') }), retryMs: 0 })).rejects.toThrow('503');
  });

  test('a network failure stays a FetchError so the page can say offline', async () => {
    await expect(readD25PointsInBox([T1], LAT, LNG, fakeLaz(), { fetcher: source({ [key(T1)]: new FetchError('offline') }), retryMs: 0 })).rejects.toBeInstanceOf(FetchError);
  });

  test.each([
    ['no projection record', null],
    ['a local coordinate system', 'LOCAL_CS["site"]'],
    ['a geographic system', 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]'],
  ])('a tile with %s is refused, not placed', async (_n, wkt) => {
    await expect(readD25PointsInBox([T1], LAT, LNG, fakeLaz(), { fetcher: source({ [key(T1)]: makeTile(wkt, [at(0, 0)]) }) })).rejects.toBeInstanceOf(D25Error);
  });

  test('progress starts at 0 of N and ends at N of N, and tiles are read one at a time', async () => {
    const progress: [number, number][] = [];
    let live = 0, most = 0;
    const tile = makeTile(WKT_NORTH, [at(0, 0)]);
    await readD25PointsInBox([T1, T2], LAT, LNG, fakeLaz(), {
      fetcher: async () => { live++; most = Math.max(most, live); await new Promise((r) => setTimeout(r, 5)); live--; return tile; },
      onProgress: (d, t) => progress.push([d, t]),
    });
    expect(progress[0]).toEqual([0, 2]);
    expect(progress.at(-1)).toEqual([2, 2]);
    expect(most).toBe(1);
  });
});
