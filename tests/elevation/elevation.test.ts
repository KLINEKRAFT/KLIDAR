import { utmZone, toUtm, fromUtm } from '../../src/geo/utm';
import { findTiles, type TileRef } from '../../src/elevation/tiles';
import { readWindow, windowForView, ElevationError } from '../../src/elevation/read';

test('Spiro converts to UTM 15N and back', () => {
  expect(utmZone(-94.5686)).toBe(15);
  const [x, y] = toUtm(-94.5686, 35.3119, 15);
  expect(Math.abs(x - 357402)).toBeLessThan(1);
  expect(Math.abs(y - 3908761)).toBeLessThan(1);
  const [lng, lat] = fromUtm(x, y, 15);
  const [x2, y2] = toUtm(lng, lat, 15);
  expect(Math.hypot(x2 - x, y2 - y)).toBeLessThan(0.01);
});

const api = (items: object[]) => async () => new Response(JSON.stringify({ items }), { status: 200 });

test('findTiles returns GeoTIFFs newest first with their project', async () => {
  const t = await findTiles([-94.6, 35.3, -94.5, 35.4], api([
    { downloadURL: 'https://x/Projects/OLD_2015/TIFF/a.tif', publicationDate: '2016-01-01' },
    { downloadURL: 'https://x/Projects/NEW_2022/TIFF/b.tif', publicationDate: '2023-05-01' },
    { downloadURL: 'https://x/Projects/NEW_2022/metadata.xml', publicationDate: '2023-05-01' },
  ]));
  expect(t.map((r) => r.project)).toEqual(['NEW_2022', 'OLD_2015']);
});

test('findTiles with no results throws no-tiles', async () => {
  await expect(findTiles([0, 0, 1, 1], api([]))).rejects.toMatchObject({ code: 'no-tiles' });
});

/** A fake GeoTIFF: constant value over [ox, ox+w) x (oy-h, oy], 1 m cells, UTM 15. */
function fakeTiff(ox: number, oy: number, w: number, h: number, value: number) {
  return {
    getImage: async () => ({
      getOrigin: () => [ox, oy, 0], getResolution: () => [1, -1, 0], getWidth: () => w, getHeight: () => h,
      getGDALNoData: () => -3.4028234663852886e38,
      getGeoKeys: () => ({ ProjectedCSTypeGeoKey: 26915 }),
      readRasters: async ({ window: [c0, r0, c1, r1] }: { window: number[] }) => [new Float32Array((c1 - c0) * (r1 - r0)).fill(value)],
    }),
  };
}

test('readWindow mosaics two tiles seamlessly and the newest wins on overlap', async () => {
  const tiles: TileRef[] = [
    { url: 'new', project: 'N', published: '2023' },
    { url: 'left', project: 'L', published: '2015' },
    { url: 'right', project: 'R', published: '2015' },
  ];
  const files: Record<string, unknown> = {
    new: fakeTiff(1040, 2000, 20, 100, 9), // overlaps the middle
    left: fakeTiff(1000, 2000, 50, 100, 1),
    right: fakeTiff(1050, 2000, 50, 100, 2),
  };
  const g = await readWindow(tiles, { x0: 1000, y0: 2000, w: 100, h: 50, zone: 15 }, async (u) => files[u] as never);
  const row = Array.from(g.data.slice(0, 100));
  expect(row.slice(0, 40).every((v) => v === 1)).toBe(true);
  expect(row.slice(40, 60).every((v) => v === 9)).toBe(true);
  expect(row.slice(60).every((v) => v === 2)).toBe(true);
  expect(g.data.some((v) => Number.isNaN(v))).toBe(false);
});

test('cells no tile covers stay NaN', async () => {
  const g = await readWindow([{ url: 'a', project: 'A', published: '1' }], { x0: 990, y0: 2000, w: 30, h: 10, zone: 15 }, async () => fakeTiff(1000, 2000, 50, 50, 3) as never);
  expect(Number.isNaN(g.data[0])).toBe(true);
  expect(g.data[15]).toBe(3);
});

test('windowForView clips to 2048 m around the centre', () => {
  const w = windowForView([-94.7, 35.2, -94.4, 35.4]);
  expect(w.zone).toBe(15);
  expect(w.w).toBeLessThanOrEqual(2048);
  expect(w.h).toBeLessThanOrEqual(2048);
  const small = windowForView([-94.572, 35.309, -94.565, 35.315]);
  expect(small.w).toBeLessThan(700);
  expect(small.w).toBeGreaterThan(600);
});

test('ElevationError carries a code', () => {
  expect(new ElevationError('offline', 'x').code).toBe('offline');
});

test('windowBounds turns a UTM window back into its lng/lat box', async () => {
  const { windowBounds } = await import('../../src/elevation/read');
  const win = windowForView([-94.7, 35.2, -94.4, 35.4]);
  const [w, s, e, n] = windowBounds(win);
  expect(e - w).toBeLessThan(0.03); // about 2 km, not the whole view
  expect(n - s).toBeLessThan(0.02);
  expect((w + e) / 2).toBeCloseTo(-94.55, 1);
});

test('a window that is almost all no-data is reported as no lidar', async () => {
  const { assertCoverage } = await import('../../src/elevation/read');
  const g = { w: 10, h: 10, cell: 1, x0: 0, y0: 0, zone: 15, data: new Float32Array(100).fill(NaN) };
  expect(() => assertCoverage(g)).toThrow(expect.objectContaining({ code: 'no-tiles' }));
  g.data.fill(1, 0, 50);
  expect(() => assertCoverage(g)).not.toThrow();
});

const THIRDS: TileRef[] = [
  { url: 'a', project: 'A', published: '2023' },
  { url: 'b', project: 'B', published: '2022' },
  { url: 'c', project: 'C', published: '2021' },
];
const WIN = { x0: 0, y0: 30, w: 90, h: 30, zone: 15 };
const thirds = () => ({ a: fakeTiff(0, 30, 30, 30, 1), b: fakeTiff(30, 30, 30, 30, 2), c: fakeTiff(60, 30, 30, 30, 3) }) as Record<string, unknown>;

test('an unreadable tile that leaves part of the window empty fails the read, so the tile is tried again', async () => {
  const files = thirds();
  const open = vi.fn(async (u: string) => { if (u === 'b') throw new Error('502'); return files[u] as never; });
  // Two of three thirds read: enough to scan, but the middle would be smeared over by fillNoData.
  await expect(readWindow(THIRDS, WIN, open, { retryMs: 0 })).rejects.toMatchObject({ code: 'read-failed' });
  // The failed tile was tried a second time before it was given up on.
  expect(open.mock.calls.filter(([u]) => u === 'b')).toHaveLength(2);
});

test('an unreadable tile is skipped when an older survey covers its ground', async () => {
  const files = { ...thirds(), old: fakeTiff(0, 30, 90, 30, 7) } as Record<string, unknown>;
  const tiles = [...THIRDS, { url: 'old', project: 'Old', published: '2010' }];
  const g = await readWindow(tiles, WIN, async (u) => { if (u === 'b') throw new Error('502'); return files[u] as never; }, { retryMs: 0 });
  expect(g.data[10]).toBe(1);
  expect(g.data[45]).toBe(7);
  expect(g.data[80]).toBe(3);
});

test('ground no tile covers stays empty when every tile was read', async () => {
  const files = thirds();
  const g = await readWindow(THIRDS.filter((t) => t.url !== 'b'), WIN, async (u) => files[u] as never, { retryMs: 0 });
  expect(g.data[10]).toBe(1);
  expect(Number.isNaN(g.data[45])).toBe(true);
});

test('a tile that fails once is read on the second try', async () => {
  const files = thirds();
  let tries = 0;
  const g = await readWindow(THIRDS, WIN, async (u) => { if (u === 'b' && tries++ === 0) throw new Error('reset'); return files[u] as never; }, { retryMs: 0 });
  expect(g.data[45]).toBe(2);
});

test('a tile whose pixels cannot be read counts as failed like one that cannot be opened', async () => {
  const files = thirds();
  const bad = { getImage: async () => ({ ...(await (files.b as ReturnType<typeof fakeTiff>).getImage()), readRasters: async () => { throw new Error('range'); } }) };
  await expect(readWindow(THIRDS, WIN, async (u) => (u === 'b' ? bad : files[u]) as never, { retryMs: 0 })).rejects.toMatchObject({ code: 'read-failed' });
});

test('when failed tiles leave too little to scan, the read fails rather than looking like no coverage', async () => {
  const files = thirds();
  await expect(readWindow(THIRDS, WIN, async () => { throw new Error('down'); }, { retryMs: 0 })).rejects.toMatchObject({ code: 'read-failed' });
  // Only a sliver read (under the coverage needed to scan) with the rest failed.
  const sliver = { ...files, a: fakeTiff(0, 30, 5, 30, 1) };
  await expect(readWindow(THIRDS, WIN, async (u) => { if (u !== 'a') throw new Error('down'); return sliver[u] as never; }, { retryMs: 0 })).rejects.toMatchObject({ code: 'read-failed' });
});

test('an error answer from the elevation service is "unavailable"; only a failed request is "offline"', async () => {
  await expect(findTiles([0, 0, 1, 1], async () => new Response('busy', { status: 429 }))).rejects.toMatchObject({ code: 'unavailable' });
  await expect(findTiles([0, 0, 1, 1], async () => new Response('<html>', { status: 200 }))).rejects.toMatchObject({ code: 'unavailable' });
  await expect(findTiles([0, 0, 1, 1], async () => { throw new TypeError('network'); })).rejects.toMatchObject({ code: 'offline' });
});

test('the coverage lookup tells a service error from being offline', async () => {
  const { coverageNear } = await import('../../src/elevation/coverage');
  expect(await coverageNear({ lat: 36, lng: -95 }, async () => new Response('down', { status: 503 }))).toEqual({ error: 'unavailable' });
  expect(await coverageNear({ lat: 36, lng: -95 }, async () => { throw new TypeError('network'); })).toEqual({ error: 'offline' });
});

/** A fake GeoTIFF in the given UTM zone whose value at each pixel is its own easting, so sampling can be checked by position. */
function eastingTiff(zone: number, ox: number, oy: number, w: number, h: number) {
  return {
    getImage: async () => ({
      getOrigin: () => [ox, oy, 0], getResolution: () => [1, -1, 0], getWidth: () => w, getHeight: () => h,
      getGDALNoData: () => -9999,
      getGeoKeys: () => ({ ProjectedCSTypeGeoKey: 26900 + zone }),
      readRasters: async ({ window: [c0, r0, c1, r1] }: { window: number[] }) => {
        const out = new Float32Array((c1 - c0) * (r1 - r0));
        for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) out[(r - r0) * (c1 - c0) + (c - c0)] = ox + c + 0.5 - 200000;
        return [out];
      },
    }),
  };
}

test('a tile published in the neighbouring UTM zone still fills the window (the 96 W line near Tulsa)', async () => {
  // Just east of 96 W the window is in zone 15, but this survey was published in zone 14.
  const win = windowForView([-95.9960, 35.9995, -95.9945, 36.0005]);
  expect(win.zone).toBe(15);
  const [cx, cy] = toUtm(-95.99525, 36, 14);
  const tiff = eastingTiff(14, Math.floor(cx) - 600, Math.floor(cy) + 600, 1200, 1200);
  const g = await readWindow([{ url: 'z14', project: 'OK_West', published: '2022' }], win, async () => tiff as never);
  let filled = 0, worst = 0;
  for (let r = 0; r < win.h; r += 7) for (let c = 0; c < win.w; c += 7) {
    const v = g.data[r * win.w + c];
    if (Number.isNaN(v)) continue;
    filled++;
    // Where this window cell's centre falls in the tile's own zone.
    const [lng, lat] = fromUtm(win.x0 + c + 0.5, win.y0 - r - 0.5, 15);
    worst = Math.max(worst, Math.abs(v + 200000 - toUtm(lng, lat, 14)[0]));
  }
  expect(filled).toBeGreaterThan(100);
  expect(g.data.some((v) => Number.isNaN(v))).toBe(false);
  expect(worst).toBeLessThan(0.1);
});

// KL-072: the USGS index sometimes runs past its own gateway limit and the request dies; the next try usually answers.
test('a lookup that dies or times out at the gateway is tried once more before giving up', async () => {
  const ok = { items: [{ downloadURL: 'https://x/Projects/OK_A/TIFF/a.tif', publicationDate: '2020-01-01' }] };
  let calls = 0;
  const flaky: typeof fetch = async () => { if (++calls === 1) throw new TypeError('Failed to fetch'); return new Response(JSON.stringify(ok), { status: 200 }); };
  expect(await findTiles([-94.6, 35.3, -94.5, 35.4], flaky)).toHaveLength(1);
  expect(calls).toBe(2);
  calls = 0;
  const gateway: typeof fetch = async () => (++calls === 1 ? new Response('timeout', { status: 504 }) : new Response(JSON.stringify(ok), { status: 200 }));
  expect(await findTiles([-94.6, 35.3, -94.5, 35.4], gateway)).toHaveLength(1);
  calls = 0;
  await expect(findTiles([0, 0, 1, 1], async () => { calls++; throw new TypeError('network'); })).rejects.toMatchObject({ code: 'offline' });
  expect(calls).toBe(2);
  calls = 0;
  await expect(findTiles([0, 0, 1, 1], async () => { calls++; return new Response('busy', { status: 429 }); })).rejects.toMatchObject({ code: 'unavailable' });
  expect(calls).toBe(1);
});

test('an error answer from the index is a service failure, not "no lidar here"', async () => {
  // Seen live on 2026-12-14: status 200 with an error body and no items list.
  const broken = async () => new Response(JSON.stringify({ error: 'Expecting value: line 2 column 1 (char 1)', showToast: true }), { status: 200 });
  await expect(findTiles([-94.6, 35.3, -94.5, 35.4], broken)).rejects.toMatchObject({ code: 'unavailable' });
});

test('a newer file of -999999 no-data, whatever its no-data tag says, falls back to the older survey under it', async () => {
  const tiles: TileRef[] = [
    { url: 'blank', project: 'NEW', published: '2024' },
    { url: 'old', project: 'OLD', published: '2016' },
  ];
  const files: Record<string, unknown> = { blank: fakeTiff(1000, 2000, 100, 50, -999999), old: fakeTiff(1000, 2000, 100, 50, 250) };
  const g = await readWindow(tiles, { x0: 1000, y0: 2000, w: 100, h: 50, zone: 15 }, async (u) => files[u] as never);
  expect(Array.from(g.data).every((v) => v === 250)).toBe(true);
});

test('a file of -999999 no-data from the neighbouring zone is skipped too', async () => {
  const win = windowForView([-95.9960, 35.9995, -95.9945, 36.0005]);
  const [cx, cy] = toUtm(-95.99525, 36, 14);
  const blank = eastingTiff(14, Math.floor(cx) - 600, Math.floor(cy) + 600, 1200, 1200);
  const img = await blank.getImage();
  const read = img.readRasters;
  const tiff = { getImage: async () => ({ ...img, readRasters: async (o: { window: number[] }) => [(await read(o))[0].map(() => -999999)] }) };
  const g = await readWindow([{ url: 'z14', project: 'OK_West', published: '2022' }], win, async () => tiff as never);
  expect(Array.from(g.data).every((v) => Number.isNaN(v))).toBe(true);
});
