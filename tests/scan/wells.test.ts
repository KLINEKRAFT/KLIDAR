import { fetchWells, wellsToUtm, wellLabel, OCC_WELLS_URL, OKLAHOMA } from '../../src/scan/wells';
import { domeMatch, flowAccumulation, penalties, scoreBlob } from '../../src/scan/score';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { runPipeline } from '../../src/scan/pipeline';
import { flat, tilted, dome } from './synth';

const json = (b: unknown) => new Response(JSON.stringify(b));
const feature = (x: number, y: number, a: Record<string, unknown> = {}) => ({ attributes: { well_name: 'ORA TATE', well_num: '#1', welltype: 'GAS', wellstatus: 'PA', ...a }, geometry: { x, y } });
const SPIRO: [number, number, number, number] = [-94.62, 35.30, -94.60, 35.32];

test('wells are looked up only for scans that touch Oklahoma', async () => {
  const fetcher = vi.fn(async (_u: string) => json({ features: [feature(-94.61, 35.31)] }));
  expect(await fetchWells([-90.2, 38.6, -90.1, 38.7], fetcher as never)).toEqual([]);
  expect(fetcher).not.toHaveBeenCalled();
  const got = await fetchWells(SPIRO, fetcher as never);
  expect(got).toEqual([{ lng: -94.61, lat: 35.31, label: 'Gas well, plugged', name: 'ORA TATE #1' }]);
  const url = new URL(String(fetcher.mock.calls[0][0]));
  expect(url.origin + url.pathname).toBe(`${OCC_WELLS_URL}/query`);
  expect(url.searchParams.get('geometry')).toBe(SPIRO.join(','));
  expect(url.searchParams.get('inSR')).toBe('4326');
  expect(OKLAHOMA[0]).toBeLessThan(-102.9);
});

test('a busy area is read page by page; a failed lookup gives no wells instead of failing the scan', async () => {
  let page = 0;
  const pages = vi.fn(async (_u: string) => json(page++ === 0
    ? { features: [feature(-94.61, 35.31)], exceededTransferLimit: true }
    : { features: [feature(-94.612, 35.311, { welltype: 'OIL', wellstatus: 'AC' })] }));
  const got = await fetchWells(SPIRO, pages as never);
  expect(got.map((w) => w.label)).toEqual(['Gas well, plugged', 'Oil well, active']);
  expect(new URL(String(pages.mock.calls[1][0])).searchParams.get('resultOffset')).toBe('1');
  expect(await fetchWells(SPIRO, vi.fn(async () => { throw new TypeError('offline'); }) as never)).toEqual([]);
  expect(await fetchWells(SPIRO, vi.fn(async () => new Response('x', { status: 500 })) as never)).toEqual([]);
});

test('well kinds read plainly', () => {
  expect(wellLabel({ welltype: 'OIL', wellstatus: 'AC' })).toBe('Oil well, active');
  expect(wellLabel({ welltype: 'DRY', wellstatus: 'PA' })).toBe('Dry hole, plugged');
  expect(wellLabel({ welltype: 'INJ', wellstatus: 'TA' })).toBe('Injection well, temporarily abandoned');
  expect(wellLabel({ welltype: null, wellstatus: null })).toBe('Well');
});

function judge(wells: { x: number; y: number; label: string; name: string }[]) {
  const g = dome(tilted(), 150, 150, 15, 1.5);
  const blobs = findBlobs(g, riseHeight(g));
  const flow = flowAccumulation(g);
  const b = blobs[0];
  const pens = penalties(g, b, blobs, flow, wells);
  return { b, pens, ...scoreBlob(b, 3, domeMatch(g, b), pens) };
}

test('a rise on a mapped well is marked as a likely well pad, with the record in its evidence', () => {
  const clean = judge([]);
  const r = judge([{ x: 160, y: 150, label: 'Gas well, plugged', name: 'ORA TATE #1' }]);
  expect(r.pens.map((p) => p.kind)).toEqual(['mapped-well']);
  expect(r.alt).toBe('Oil or gas well pad');
  expect(r.score).toBeLessThan(clean.score - 40);
  expect(r.evidence.join(' ')).toMatch(/State well record 10 m away: Gas well, plugged \(ORA TATE #1\)/);
  expect(r.components.penalties[0].label).toBe('Oil or gas well pad');
});

test('a well well away from the rise changes nothing', () => {
  const r = judge([{ x: 260, y: 40, label: 'Oil well, active', name: 'X #1' }]);
  expect(r.pens).toEqual([]);
});

test('the pipeline takes wells in lng/lat and converts them to the grid zone', () => {
  const pts = wellsToUtm([{ lng: -94.61, lat: 35.31, label: 'Gas well, plugged', name: 'A #1' }], 15);
  expect(pts[0].x).toBeGreaterThan(300000);
  expect(pts[0].label).toBe('Gas well, plugged');
  const g = dome(flat(300, 300), 150, 150, 15, 1.5);
  const base = runPipeline(structuredClone(g));
  expect(base.length).toBeGreaterThan(0);
  const withWell = runPipeline(structuredClone(g), { wellsUtm: [{ x: base[0].x, y: base[0].y, label: 'Gas well, plugged', name: 'A #1' }] });
  expect(withWell.length === 0 || withWell[0].score < base[0].score).toBe(true);
});
