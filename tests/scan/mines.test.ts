import { fetchMines, minesToUtm, mineLabel, USMIN_WFS_URL } from '../../src/scan/mines';
import { MINE_REACH_M } from '../../src/scan/context';
import { domeMatch, flowAccumulation, penalties, scoreBlob } from '../../src/scan/score';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { runPipeline, ENGINE_VERSION } from '../../src/scan/pipeline';
import { flat, tilted, dome } from './synth';

const PICHER: [number, number, number, number] = [-94.86, 36.96, -94.8, 37.0];

/** One USMIN polygon as the WFS returns it: GML 3.1, posList in lat lng order. */
const member = (type: string, ring: [number, number][], topo = 'Picher', date = '1961') => `
    <gml:featureMember>
      <ms:polygons gml:id="polygons.1">
        <ms:geometry>
          <gml:Polygon srsName="EPSG:4326">
            <gml:exterior>
              <gml:LinearRing>
                <gml:posList srsDimension="2">${ring.map(([lng, lat]) => `${lat} ${lng}`).join(' ')} </gml:posList>
              </gml:LinearRing>
            </gml:exterior>
          </gml:Polygon>
        </ms:geometry>
        <ms:state>OK</ms:state>
        <ms:ftr_type>${type}</ms:ftr_type>
        <ms:topo_name>${topo}</ms:topo_name>
        <ms:topo_date>${date}</ms:topo_date>
      </ms:polygons>
    </gml:featureMember>`;
const collection = (...members: string[]) => new Response(`<?xml version='1.0' encoding="UTF-8" ?>
<wfs:FeatureCollection xmlns:ms="http://mapserver.gis.umn.edu/mapserver" xmlns:gml="http://www.opengis.net/gml">${members.join('')}
</wfs:FeatureCollection>`);
const square: [number, number][] = [[-94.83, 36.97], [-94.829, 36.97], [-94.829, 36.971], [-94.83, 36.971], [-94.83, 36.97]];

test('mapped mine waste is read from the USGS mine features service for the scan box only', async () => {
  const fetcher = vi.fn(async (_u: string) => collection(member('Tailings - Undifferentiated', square)));
  const got = await fetchMines(PICHER, fetcher as never);
  expect(got).toHaveLength(1);
  expect(got[0].label).toBe('Mapped tailings (Picher 1961 map)');
  expect(got[0].ring[0]).toEqual([-94.83, 36.97]);
  const url = new URL(String(fetcher.mock.calls[0][0]));
  expect(url.origin + url.pathname).toBe(USMIN_WFS_URL);
  expect(url.searchParams.get('typeName')).toBe('polygons');
  expect(url.searchParams.get('bbox')).toBe(PICHER.join(','));
});

test('a failed or refused lookup gives no mine waste instead of failing the scan', async () => {
  expect(await fetchMines(PICHER, vi.fn(async () => { throw new TypeError('offline'); }) as never)).toEqual([]);
  expect(await fetchMines(PICHER, vi.fn(async () => new Response('x', { status: 403 })) as never)).toEqual([]);
  expect(await fetchMines(PICHER, vi.fn(async () => new Response('<ows:ExceptionReport/>')) as never)).toEqual([]);
});

test('mine feature kinds read plainly', () => {
  expect(mineLabel('Tailings - Undifferentiated', 'Picher', '1961')).toBe('Mapped tailings (Picher 1961 map)');
  expect(mineLabel('Tailings - Pond', 'Picher', '1961')).toBe('Mapped tailings pond (Picher 1961 map)');
  expect(mineLabel('Mine Dump', 'Baxter Springs', '')).toBe('Mapped mine dump (Baxter Springs map)');
  expect(mineLabel('Strip Mine', '', '1972')).toBe('Mapped strip mine (1972 map)');
  expect(mineLabel('', '', '')).toBe('Mapped mine ground');
});

function judge(mines: { ring: [number, number][]; label: string }[]) {
  const g = dome(tilted(), 150, 150, 15, 1.5);
  const blobs = findBlobs(g, riseHeight(g));
  const flow = flowAccumulation(g);
  const b = blobs[0];
  const pens = penalties(g, b, blobs, flow, [], {}, blobs, [], undefined, mines);
  return { b, pens, ...scoreBlob(b, 3, domeMatch(g, b), pens) };
}
/** A UTM square of the given half-size centred on (cx, cy). */
const box = (cx: number, cy: number, r: number): [number, number][] => [[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r], [cx - r, cy - r]];

test('a rise on mapped tailings is marked as mine waste, with the map in its evidence', () => {
  const clean = judge([]);
  const { b } = judge([]);
  const r = judge([{ ring: box(b.cx, b.cy, 40), label: 'Mapped tailings (Picher 1961 map)' }]);
  expect(r.pens.map((p) => p.kind)).toEqual(['mine-waste']);
  expect(r.alt).toBe('Mine waste or tailings');
  expect(r.score).toBeLessThan(clean.score - 40);
  expect(r.evidence.join(' ')).toMatch(/Mapped tailings \(Picher 1961 map\) under the rise; USGS mine features/);
  expect(r.components.penalties[0].label).toBe('Mine waste or tailings');
});

test('mine ground just beside the rise counts, and further out it does not', () => {
  const { b } = judge([]);
  const edge = b.cx + b.diameterM / 2;
  const near = judge([{ ring: box(edge + MINE_REACH_M - 5 + 10, b.cy, 10), label: 'Mapped mine dump (X map)' }]);
  expect(near.pens.map((p) => p.kind)).toEqual(['mine-waste']);
  expect(near.evidence.join(' ')).toMatch(/Mapped mine dump \(X map\) \d+ m away; USGS mine features/);
  const far = judge([{ ring: box(edge + MINE_REACH_M + 15 + 10, b.cy, 10), label: 'Mapped mine dump (X map)' }]);
  expect(far.pens).toEqual([]);
});

test('the pipeline takes mine outlines in lng/lat, converts them to the grid zone, and marks large rises too', () => {
  const pts = minesToUtm([{ ring: square, label: 'Mapped tailings (Picher 1961 map)' }], 15);
  expect(pts[0].ring[0][0]).toBeGreaterThan(300000);
  expect(pts[0].label).toBe('Mapped tailings (Picher 1961 map)');

  const small = dome(flat(300, 300), 150, 150, 15, 1.5);
  const base = runPipeline(structuredClone(small));
  expect(base.length).toBeGreaterThan(0);
  const marked = runPipeline(structuredClone(small), { minesUtm: [{ ring: box(base[0].x, base[0].y, 30), label: 'Mapped tailings (Picher 1961 map)' }] });
  expect(marked.length === 0 || marked[0].score < base[0].score - 40).toBe(true);

  const pile = dome(flat(400, 400), 200, 200, 90, 12);
  const big = runPipeline(structuredClone(pile)).filter((c) => c.kind === 'large' || c.kind === 'platform');
  expect(big.length).toBeGreaterThan(0);
  const bigMarked = runPipeline(structuredClone(pile), { minesUtm: [{ ring: box(big[0].x, big[0].y, 60), label: 'Mapped tailings (Picher 1961 map)' }] })
    .filter((c) => c.kind === 'large' || c.kind === 'platform');
  expect(bigMarked.length === 0 || bigMarked[0].score < big[0].score - 20).toBe(true);
  if (bigMarked.length) expect(bigMarked[0].alt).toBe('Mine waste or tailings');
});

test('the engine version moves with each new check', () => {
  expect(ENGINE_VERSION).toBe('0.12.4');
});
