import { waterMask, fetchWaterbodies, pondsToUtm, NHD_WATERBODY_URL } from '../../src/scan/ponds';
import { flowAccumulation, penalties, POND_WEIGHT } from '../../src/scan/context';
import { domeMatch, scoreBlob } from '../../src/scan/score';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { runPipeline } from '../../src/scan/pipeline';
import { flat, dome, oval } from './synth';
import type { Grid } from '../../src/scan/grid';

/** Ploughed-field speckle: about 1 cm, the roughness 1 m lidar shows on dry ground. */
function speckle(g: Grid, amp = 0.015): Grid {
  for (let i = 0; i < g.data.length; i++) {
    let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    g.data[i] += ((h >>> 0) / 4294967296 * 2 - 1) * amp;
  }
  return g;
}

/** A dug pond: dead-level water `depth` below the ground, radius r. */
function pond(g: Grid, cx: number, cy: number, r: number, depth: number): Grid {
  const level = 100 - depth;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < r) g.data[y * g.w + x] = level;
  return g;
}

const count = (m: Uint8Array) => m.reduce((a, v) => a + v, 0);

describe('waterMask', () => {
  it('finds a level pond surface sunk below the ground around it', () => {
    const g = pond(speckle(flat(120, 120)), 60, 60, 9, 0.5);
    const m = waterMask(g);
    expect(m[60 * 120 + 60]).toBe(1);
    expect(count(m)).toBeGreaterThan(150);
    expect(m[10 * 120 + 10]).toBe(0);
  });
  it('ignores ordinary ground, a smooth field patch level with its surroundings, and no-data', () => {
    expect(count(waterMask(speckle(flat(80, 80))))).toBe(0);
    // A smooth patch at field level, as a fresh-rolled field can read: not sunk, so not water.
    const g = speckle(flat(80, 80));
    for (let y = 25; y < 55; y++) for (let x = 25; x < 55; x++) g.data[y * 80 + x] = 100;
    expect(count(waterMask(g))).toBe(0);
    const n = pond(speckle(flat(80, 80)), 40, 40, 9, 0.5);
    for (let i = 0; i < n.data.length; i++) if (n.data[i] < 99.9) n.data[i] = NaN;
    expect(count(waterMask(n))).toBe(0);
  });
  it('does not take smooth level ground around a rise for a pond, since the rise is an island, not a bank', () => {
    const g = dome(flat(120, 120), 60, 60, 12, 1.2);
    expect(count(waterMask(g))).toBe(0);
  });
  it('leaves out a smooth patch that tilts, as a field on a slope can read: water lies level', () => {
    const g = speckle(flat(120, 120));
    for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) {
      const i = y * 120 + x;
      g.data[i] += x * 0.01; // a 1 % slope
      if (Math.hypot(x + 0.5 - 60, y + 0.5 - 60) < 10) g.data[i] = 99.5 + x * 0.01; // smooth, sunk, but tilted
    }
    expect(count(waterMask(g))).toBe(0);
  });
  it('leaves out a small puddle and a river-sized surface', () => {
    expect(count(waterMask(pond(speckle(flat(60, 60)), 30, 30, 4, 0.5)))).toBe(0);
    const big = pond(speckle(flat(260, 260)), 130, 130, 100, 0.5);
    expect(count(waterMask(big))).toBeGreaterThan(20000);
    expect(count(waterMask(big, { maxM2: 20000 }))).toBe(0);
  });
});

const judge = (g: Grid, opts: { mask?: Uint8Array; ponds?: [number, number][][] }) => judgeAt(g, 178, opts);

/** The rise centred at column 150, the given row, on a 300-cell grid. */
function judgeAt(g: Grid, row: number, opts: { mask?: Uint8Array; ponds?: [number, number][][] }) {
  const blobs = findBlobs(g, riseHeight(g));
  const b = blobs.find((o) => Math.hypot(o.cx - 150, o.cy - (300 - row)) < 6)!;
  const flow = flowAccumulation(g);
  const pens = penalties(g, b, blobs, flow, [], opts);
  return { b, pens, ...scoreBlob(b, 3, domeMatch(g, b), pens) };
}

describe('pond penalty', () => {
  // A 1.2 m bank at (150, 178) in cells, lying along a pond's edge a few metres from the water.
  const site = () => oval(pond(speckle(flat(300, 300)), 150, 150, 12, 0.5), 150, 176, 26, 10, 1.2);

  it('a rise at the edge of a pond surface in the lidar reads as a likely pond dam or spoil', () => {
    const g = site();
    const clean = judge(g, {});
    const r = judge(g, { mask: waterMask(g) });
    expect(r.pens.map((p) => p.kind)).toEqual(['pond']);
    expect(r.pens[0].weight).toBe(POND_WEIGHT);
    expect(r.alt).toBe('Pond dam or spoil');
    expect(r.score).toBeLessThan(clean.score - 30);
    expect(r.evidence.join(' ')).toMatch(/level water surface/i);
  });

  it('a mapped pond or reservoir near the rise does the same, naming the map', () => {
    const g = oval(speckle(flat(300, 300)), 150, 176, 26, 10, 1.2);
    // Square pond outline 20 m across, its edge 5 m beyond the rise's foot (UTM: y = y0 - row).
    const ring: [number, number][] = [[140, 300 - 140], [160, 300 - 140], [160, 300 - 159], [140, 300 - 159], [140, 300 - 140]];
    const r = judge(g, { ponds: [ring] });
    expect(r.pens.map((p) => p.kind)).toEqual(['pond']);
    expect(r.evidence.join(' ')).toMatch(/Mapped pond or reservoir \d+ m away \(USGS NHD\)/);
  });

  it('a tall round rise beside a pond is not marked: a mound by a water-filled borrow pit, not a dam', () => {
    const g = dome(pond(speckle(flat(300, 300)), 150, 150, 12, 0.5), 150, 178, 14, 2.5);
    const ring: [number, number][] = [[140, 300 - 140], [160, 300 - 140], [160, 300 - 159], [140, 300 - 159], [140, 300 - 140]];
    expect(judge(g, { mask: waterMask(g), ponds: [ring] }).pens).toEqual([]);
  });

  it('a low round rise beside a pond is marked: a heap of spoil from digging it is round too', () => {
    const g = dome(pond(speckle(flat(300, 300)), 150, 150, 12, 0.5), 150, 178, 14, 1.2);
    const r = judge(g, { mask: waterMask(g) });
    expect(r.pens.map((p) => p.kind)).toEqual(['pond']);
    expect(r.pens[0].weight).toBe(POND_WEIGHT);
    expect(r.alt).toBe('Pond dam or spoil');
  });

  it('water a little over 8 m from the foot still counts; water 20 m out does not', () => {
    // Pond edge at row 162; a 14 m dome's foot 10 m beyond it (centre row 179) and 20 m beyond it (row 189).
    const near = dome(pond(speckle(flat(300, 300)), 150, 150, 12, 0.5), 150, 179, 14, 1.2);
    const far = dome(pond(speckle(flat(300, 300)), 150, 150, 12, 0.5), 150, 189, 14, 1.2);
    expect(judgeAt(near, 179, { mask: waterMask(near) }).pens.map((p) => p.kind)).toEqual(['pond']);
    expect(judgeAt(far, 189, { mask: waterMask(far) }).pens).toEqual([]);
  });

  it('a pond well away from the rise changes nothing', () => {
    const g = dome(pond(speckle(flat(300, 300)), 60, 60, 10, 0.5), 150, 178, 14, 1.2);
    const far: [number, number][] = [[20, 280], [40, 280], [40, 260], [20, 260], [20, 280]];
    expect(judge(g, { mask: waterMask(g), ponds: [far] }).pens).toEqual([]);
  });
});

const json = (b: unknown) => new Response(JSON.stringify(b));
const BOX: [number, number, number, number] = [-94.58, 35.30, -94.55, 35.33];

test('mapped ponds and reservoirs come from NHD for the scan box only; anything else gives none', async () => {
  const sq = [[-94.57, 35.31], [-94.569, 35.31], [-94.569, 35.311], [-94.57, 35.31]];
  const fetcher = vi.fn(async (_u: string) => json({ features: [
    { properties: { FTYPE: 390 }, geometry: { type: 'Polygon', coordinates: [sq] } },
    { properties: { ftype: 436 }, geometry: { type: 'MultiPolygon', coordinates: [[sq], [sq]] } },
    { properties: { FTYPE: 466 }, geometry: { type: 'Polygon', coordinates: [sq] } },
  ] }));
  const got = await fetchWaterbodies(BOX, fetcher as never);
  expect(got).toHaveLength(3);
  const url = new URL(String(fetcher.mock.calls[0][0]));
  expect(url.origin + url.pathname).toBe(`${NHD_WATERBODY_URL}/query`);
  expect(url.searchParams.get('geometry')).toBe(BOX.join(','));
  expect(await fetchWaterbodies(BOX, (async () => { throw new Error('down'); }) as never)).toEqual([]);
  expect(await fetchWaterbodies(BOX, (async () => new Response('x', { status: 500 })) as never)).toEqual([]);
  expect(pondsToUtm(got, 15)[0][0][0]).toBeGreaterThan(300000);
});

test('the pipeline finds lidar ponds itself and takes mapped ponds in lng/lat', () => {
  const g = oval(pond(speckle(flat(300, 300)), 150, 150, 12, 0.5), 150, 176, 26, 10, 1.2);
  const plain = oval(speckle(flat(300, 300)), 150, 176, 26, 10, 1.2);
  const near = (cs: ReturnType<typeof runPipeline>) => cs.find((c) => Math.hypot(c.x - 150, c.y - (300 - 176)) < 6);
  const base = near(runPipeline(structuredClone(plain), { minScore: 0 }))!;
  const withPond = near(runPipeline(structuredClone(g), { minScore: 0 }));
  expect(base.alt).not.toBe('Pond dam or spoil');
  expect(withPond!.alt).toBe('Pond dam or spoil');
  expect(withPond!.score).toBeLessThan(base.score);
});

// KL-010: the water mask was rewritten to use three full-size work arrays instead of eight.
// The count and checksum below were taken from the old code on the same grid, so any change
// in what counts as water fails here.
test('the lower-memory water mask marks exactly the same cells as before', () => {
  const N = 300;
  let seed = 7;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const data = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) data[y * N + x] = 200 + 0.01 * x + 2 * Math.sin(x / 37) * Math.cos(y / 53) + (rnd() - 0.5) * 0.4;
  for (let k = 0; k < 12; k++) {
    const cx = 100 + Math.floor(rnd() * (N - 200)), cy = 100 + Math.floor(rnd() * (N - 200)), r = 15 + Math.floor(rnd() * 25);
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) data[y * N + x] = 195 + (rnd() - 0.5) * 0.001;
  }
  for (let k = 0; k < 2000; k++) data[Math.floor(rnd() * N * N)] = NaN;
  const m = waterMask({ w: N, h: N, cell: 1, x0: 0, y0: N, zone: 15, data });
  let sum = 0, hash = 0;
  for (let i = 0; i < m.length; i++) { sum += m[i]; hash = (hash * 31 + m[i] * (i % 9973)) >>> 0; }
  expect(sum).toBe(5107);
  expect(hash).toBe(1298059248);
});
