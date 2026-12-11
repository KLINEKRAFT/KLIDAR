import proj4 from 'proj4';
import { findTiles, findCanadaTiles, HRDEM_STAC } from '../../src/elevation/tiles';
import { readWindow, windowForView } from '../../src/elevation/read';
import { CANADA_LCC } from '../../src/geo/canada';

const stac = (features: object[]) => new Response(JSON.stringify({ type: 'FeatureCollection', features }), { status: 200 });
const HRDEM = { id: '9_2-mosaic-1m', properties: { datetime: '2025-05-05T12:00:00Z' }, assets: { dtm: { href: 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/9_2-mosaic-1m-dtm.tif' } } };

test('Canadian 1 m tiles come from the HRDEM STAC search as DTM COGs', async () => {
  const fetcher = vi.fn(async () => stac([HRDEM]));
  const t = await findCanadaTiles([-75.72, 45.4, -75.69, 45.42], fetcher as never);
  expect(String((fetcher.mock.calls[0] as unknown[])[0])).toContain(HRDEM_STAC);
  expect(String((fetcher.mock.calls[0] as unknown[])[0])).toContain('hrdem-mosaic-1m');
  expect(t).toEqual([{ url: HRDEM.assets.dtm.href, project: 'NRCan HRDEM', published: '2025-05-05' }]);
  expect(await findCanadaTiles([-75.72, 45.4, -75.69, 45.42], (async () => { throw new TypeError('x'); }) as never)).toEqual([]);
});

test('elevation is routed by country: north of 41.6 N Canada is asked too, US tiles first', async () => {
  const fetcher = vi.fn(async (url: string) => url.includes('tnmaccess') ? new Response(JSON.stringify({ items: [] })) : stac([HRDEM]));
  const t = await findTiles([-75.72, 45.4, -75.69, 45.42], fetcher as never);
  expect(t[0].project).toBe('NRCan HRDEM');
  const south = vi.fn(async () => new Response(JSON.stringify({ items: [] })));
  await expect(findTiles([-95.99, 36.13, -95.98, 36.14], south as never)).rejects.toMatchObject({ code: 'no-tiles' });
  expect(south).toHaveBeenCalledTimes(1);
});

test('a Lambert (EPSG:3979) HRDEM tile is resampled onto the UTM window', async () => {
  const win = windowForView([-75.705, 45.405, -75.700, 45.408]);
  // A tile covering the window whose height is its own easting in Lambert metres / 1000.
  const corners = [[-75.72, 45.39], [-75.68, 45.43]].map((p) => proj4('EPSG:4326', CANADA_LCC, p));
  const ox = Math.floor(corners[0][0]), oy = Math.ceil(corners[1][1]);
  const w = Math.ceil(corners[1][0] - ox), h = Math.ceil(oy - corners[0][1]);
  const tiff = {
    getImage: async () => ({
      getOrigin: () => [ox, oy, 0], getResolution: () => [1, -1, 0], getWidth: () => w, getHeight: () => h,
      getGDALNoData: () => -32767,
      getGeoKeys: () => ({ ProjectedCSTypeGeoKey: 3979 }),
      readRasters: async ({ window: [c0, r0, c1, r1] }: { window: number[] }) => {
        const out = new Float32Array((c1 - c0) * (r1 - r0));
        for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) out[(r - r0) * (c1 - c0) + (c - c0)] = (ox + c + 0.5) / 1000;
        return [out];
      },
    }),
  };
  const g = await readWindow([{ url: 'ca', project: 'NRCan HRDEM', published: '2025' }], win, async () => tiff as never);
  const filled = g.data.filter((v) => !Number.isNaN(v)).length;
  expect(filled / g.data.length).toBeGreaterThan(0.99);
  // Check one cell against a direct projection of its centre.
  const col = 100, row = 120;
  const [lng, lat] = proj4(`+proj=utm +zone=${win.zone} +datum=NAD83 +units=m +no_defs`, 'EPSG:4326', [win.x0 + col + 0.5, win.y0 - row - 0.5]);
  const [lx] = proj4('EPSG:4326', CANADA_LCC, [lng, lat]);
  expect(Math.abs(g.data[row * g.w + col] - lx / 1000)).toBeLessThan(0.003);
});
