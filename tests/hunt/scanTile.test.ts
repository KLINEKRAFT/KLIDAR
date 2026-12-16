import { scanTile, NHD_TIMEOUT_MS } from '../../src/hunt/scanTile';
import { huntTiles } from '../../src/hunt/tiles';
import { ElevationError } from '../../src/elevation/errors';
import type { UtmWindow } from '../../src/elevation/window';
import type { Grid } from '../../src/scan/grid';
import { dome, oval } from '../scan/synth';

// A tile on the zone 15 central meridian, so UTM and lng/lat line up.
const tile = huntTiles([[-93.01, 36], [-92.99, 36], [-92.99, 36.02], [-93.01, 36.02]])[0];

/** A 300 m patch at the window's north-west corner: the west 100 m is overlap, east of it is core. */
const patch = (win: UtmWindow): Grid => {
  const g: Grid = { w: 300, h: 300, cell: 1, x0: win.x0, y0: win.y0, zone: win.zone, data: new Float32Array(300 * 300).fill(200) };
  dome(g, 40, 200, 12, 1.5); // in the overlap: another tile answers for it
  dome(g, 230, 200, 12, 1.5); // in the core
  return g;
};

test('scanTile runs the shared scan and keeps only candidates centred in the core', async () => {
  const readWindow = vi.fn(async (_t: unknown, win: UtmWindow) => patch(win));
  const out = await scanTile(tile, 30, { findTiles: async () => [{ url: 'u', project: 'P', published: '' }], readWindow, flowlines: async () => [] });
  expect('candidates' in out).toBe(true);
  if (!('candidates' in out)) return;
  expect(out.candidates).toHaveLength(1);
  const c = out.candidates[0];
  expect(c.lng).toBeGreaterThanOrEqual(tile.core[0]);
  expect(c.lng).toBeLessThan(tile.core[2]);
  expect(c.score).toBeGreaterThanOrEqual(30);
  expect(c.outline.length).toBeGreaterThan(3);
  expect(c.components).toBeTruthy();
  expect(out.sources).toEqual(['P']);
});

test('no lidar is a finished tile with no candidates, other failures are errors', async () => {
  const none = await scanTile(tile, 30, { findTiles: async () => { throw new ElevationError('no-tiles', 'x'); }, readWindow: vi.fn(), flowlines: async () => [] });
  expect(none).toEqual({ error: 'no-tiles' });
  const bad = await scanTile(tile, 30, { findTiles: async () => [], readWindow: async () => { throw new Error('boom'); }, flowlines: async () => [] });
  expect(bad).toEqual({ error: 'read-failed' });
});

test('the stream lookup is time-limited so one slow service cannot stall a hunt', () => {
  expect(NHD_TIMEOUT_MS).toBeLessThanOrEqual(15000);
});

test('a mapped well on the rise marks it as a likely pad; a failed well lookup changes nothing', async () => {
  const readWindow = vi.fn(async (_t: unknown, win: UtmWindow) => patch(win));
  const findTiles = async () => [{ url: 'u', project: 'P', published: '' }];
  const base = await scanTile(tile, 0, { findTiles, readWindow, flowlines: async () => [], wells: async () => { throw new Error('down'); } });
  if (!('candidates' in base)) throw new Error('expected candidates');
  // The scan says which look-alike checks it had to do without.
  expect(base.skipped).toEqual(['wells']);
  const c = base.candidates[0];
  const withWell = await scanTile(tile, 0, {
    findTiles, readWindow, flowlines: async () => [],
    wells: async () => [{ lng: c.lng, lat: c.lat, label: 'Oil well, active', name: 'TEST #1' }],
  });
  if (!('candidates' in withWell)) throw new Error('expected candidates');
  const d = withWell.candidates.find((x) => Math.abs(x.lng - c.lng) < 1e-5)!;
  expect(d.score).toBeLessThan(c.score);
  expect(d.evidence.join(' ')).toMatch(/State well record/);
});

test('mapped ponds reach the scan; a failed pond lookup changes nothing', async () => {
  // A bank, not a round mound: the pond check only counts in full for a rise that is not round.
  const readWindow = vi.fn(async (_t: unknown, win: UtmWindow) => oval({ w: 300, h: 300, cell: 1, x0: win.x0, y0: win.y0, zone: win.zone, data: new Float32Array(300 * 300).fill(200) }, 230, 200, 26, 10, 1.5));
  const findTiles = async () => [{ url: 'u', project: 'P', published: '' }];
  const base = await scanTile(tile, 0, { findTiles, readWindow, flowlines: async () => [], ponds: async () => { throw new Error('down'); } });
  if (!('candidates' in base)) throw new Error('expected candidates');
  // The scan says which look-alike checks it had to do without.
  expect(base.skipped).toEqual(['ponds']);
  const c = base.candidates[0];
  const d = 0.0002;
  const ring: [number, number][] = [[c.lng - d, c.lat - d], [c.lng + d, c.lat - d], [c.lng + d, c.lat + d], [c.lng - d, c.lat + d], [c.lng - d, c.lat - d]];
  const withPond = await scanTile(tile, 0, { findTiles, readWindow, flowlines: async () => [], ponds: async () => [ring] });
  if (!('candidates' in withPond)) throw new Error('expected candidates');
  const p = withPond.candidates.find((x) => Math.abs(x.lng - c.lng) < 1e-5)!;
  expect(p.score).toBeLessThan(c.score);
  expect(p.alt).toBe('Pond dam or spoil');
  expect(p.evidence.join(' ')).toMatch(/Mapped pond or reservoir/);
});

test('a mapped road beside a small rise marks it as likely roadside fill; a failed road lookup changes nothing', async () => {
  const small = (win: UtmWindow): Grid => {
    const g: Grid = { w: 300, h: 300, cell: 1, x0: win.x0, y0: win.y0, zone: win.zone, data: new Float32Array(300 * 300).fill(200) };
    return dome(g, 230, 200, 5, 0.7);
  };
  const readWindow = vi.fn(async (_t: unknown, win: UtmWindow) => small(win));
  const findTiles = async () => [{ url: 'u', project: 'P', published: '' }];
  const base = await scanTile(tile, 0, { findTiles, readWindow, flowlines: async () => [], roads: async () => { throw new Error('down'); } });
  if (!('candidates' in base)) throw new Error('expected candidates');
  // The scan says which look-alike checks it had to do without.
  expect(base.skipped).toEqual(['roads']);
  const c = base.candidates[0];
  expect(c.alt).toBe('Unknown');
  // A road running east to west about 22 m north of the rise.
  const road = { name: 'Co Rd 18', line: [[c.lng - 0.002, c.lat + 0.0002], [c.lng + 0.002, c.lat + 0.0002]] as [number, number][] };
  const withRoad = await scanTile(tile, 0, { findTiles, readWindow, flowlines: async () => [], roads: async () => [road] });
  if (!('candidates' in withRoad)) throw new Error('expected candidates');
  const r = withRoad.candidates.find((x) => Math.abs(x.lng - c.lng) < 1e-5)!;
  expect(r.score).toBeLessThan(c.score);
  expect(r.alt).toBe('Roadside fill or spoil');
  expect(r.evidence.join(' ')).toMatch(/Mapped road \d+ m away \(Co Rd 18\)/);
});

test('a rise on mapped mine ground is marked as likely mine waste; a failed mine lookup changes nothing', async () => {
  const readWindow = vi.fn(async (_t: unknown, win: UtmWindow) => dome({ w: 300, h: 300, cell: 1, x0: win.x0, y0: win.y0, zone: win.zone, data: new Float32Array(300 * 300).fill(200) }, 230, 200, 12, 2));
  const findTiles = async () => [{ url: 'u', project: 'P', published: '' }];
  const base = await scanTile(tile, 0, { findTiles, readWindow, flowlines: async () => [], mines: async () => { throw new Error('down'); } });
  if (!('candidates' in base)) throw new Error('expected candidates');
  // The scan says which look-alike checks it had to do without.
  expect(base.skipped).toEqual(['mines']);
  const c = base.candidates[0];
  const d = 0.0004;
  const ring: [number, number][] = [[c.lng - d, c.lat - d], [c.lng + d, c.lat - d], [c.lng + d, c.lat + d], [c.lng - d, c.lat + d], [c.lng - d, c.lat - d]];
  const withMine = await scanTile(tile, 0, { findTiles, readWindow, flowlines: async () => [], mines: async () => [{ ring, label: 'Mapped tailings (Picher 1961 map)' }] });
  if (!('candidates' in withMine)) throw new Error('expected candidates');
  const m = withMine.candidates.find((x) => Math.abs(x.lng - c.lng) < 1e-5)!;
  expect(m.score).toBeLessThan(c.score - 40);
  expect(m.alt).toBe('Mine waste or tailings');
  expect(m.evidence.join(' ')).toMatch(/Mapped tailings \(Picher 1961 map\) under the rise/);
});

test('a whole tile keeps more than the phone list of 20', async () => {
  const many = (win: UtmWindow): Grid => {
    const g: Grid = { w: 900, h: 900, cell: 1, x0: win.x0, y0: win.y0, zone: win.zone, data: new Float32Array(900 * 900).fill(200) };
    for (let i = 0; i < 30; i++) dome(g, 200 + (i % 6) * 110, 100 + Math.floor(i / 6) * 150, 12 + (i % 5) * 3, 1 + (i % 4) * 0.4);
    return g;
  };
  const out = await scanTile(tile, 30, { findTiles: async () => [{ url: 'u', project: 'P', published: '' }], readWindow: async (_t, win) => many(win), flowlines: async () => [] });
  if (!('candidates' in out)) throw new Error('scan failed');
  expect(out.candidates.length).toBeGreaterThan(20);
});

test('the default lidar lookup gives up on an index that never answers, so a connector tile can be tried again', async () => {
  vi.useFakeTimers();
  const hang = vi.fn((_u: unknown, i?: RequestInit) => new Promise<Response>((_r, reject) => {
    i?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  }));
  vi.stubGlobal('fetch', hang);
  try {
    const { defaultTileDeps } = await import('../../src/hunt/scanTile');
    const { LOOKUP_TIMEOUT_MS } = await import('../../src/elevation/deadline');
    const p = defaultTileDeps.findTiles([-97, 35, -96.98, 35.02]);
    const seen = expect(p).rejects.toMatchObject({ code: 'offline' });
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS + 1);
    await seen;
    expect(hang).toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
