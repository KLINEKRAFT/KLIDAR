import { flowAccumulation, penalties, waterNearNote, POND_NEAR_WEIGHT, PAD_BESIDE_WEIGHT } from '../../src/scan/context';
import { domeMatch, scoreBlob } from '../../src/scan/score';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { waterMask } from '../../src/scan/ponds';
import { flat, dome, oval, pad } from './synth';
import type { Grid } from '../../src/scan/grid';

/** Ploughed-field speckle, as in ponds.test.ts. */
function speckle(g: Grid, amp = 0.015): Grid {
  for (let i = 0; i < g.data.length; i++) {
    let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    g.data[i] += ((h >>> 0) / 4294967296 * 2 - 1) * amp;
  }
  return g;
}

function pond(g: Grid, cx: number, cy: number, r: number, depth: number): Grid {
  const level = 100 - depth;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < r) g.data[y * g.w + x] = level;
  return g;
}

/** The rise near cell (col, row), judged with every context check. */
function judge(g: Grid, col: number, row: number, ponds: [number, number][][] = []) {
  const blobs = findBlobs(g, riseHeight(g));
  const b = blobs.find((o) => Math.hypot(o.cx - col, o.cy - (g.h - row)) < 6)!;
  expect(b).toBeDefined();
  const pens = penalties(g, b, blobs, flowAccumulation(g), [], { mask: waterMask(g), ponds });
  return { b, pens, kinds: pens.map((p) => p.kind), ...scoreBlob(b, 3, domeMatch(g, b), pens) };
}

describe('water near a rise', () => {
  // Pond of radius 12 at (150, 150); a bank (not round) whose foot is about 40 m from the water.
  const bank = (row: number) => oval(pond(speckle(flat(300, 300)), 150, 150, 12, 0.5), 150, row, 26, 10, 1.2);

  it('an oblong rise 40 m from a pond surface in the lidar loses a few points as likely spoil', () => {
    const r = judge(bank(212), 150, 212);
    expect(r.kinds).toEqual(['pond-near']);
    const p = r.pens[0];
    expect(p.weight).toBeGreaterThan(0);
    expect(p.weight).toBeLessThan(POND_NEAR_WEIGHT);
    expect(r.evidence.join(' ')).toMatch(/Level water surface \d+ m away in the lidar/);
    expect(r.alt).toBe('Spoil near a pond');
  });

  it('counts for more the closer the water', () => {
    const near = judge(bank(200), 150, 200).pens.find((p) => p.kind === 'pond-near')!;
    const far = judge(bank(225), 150, 225).pens.find((p) => p.kind === 'pond-near')!;
    expect(near.weight).toBeGreaterThan(far.weight);
  });

  it('a rise on the shore keeps the full pond check and does not also get this one', () => {
    const r = judge(bank(176), 150, 176);
    expect(r.kinds).toContain('pond');
    expect(r.kinds).not.toContain('pond-near');
  });

  it('a round rise at the same distance is not marked: mounds were often built near water', () => {
    const g = dome(pond(speckle(flat(300, 300)), 150, 150, 12, 0.5), 150, 212, 14, 1.2);
    expect(judge(g, 150, 212).kinds).toEqual([]);
  });

  it('water more than 80 m from the rise changes nothing', () => {
    const g = oval(pond(speckle(flat(300, 300)), 60, 60, 10, 0.5), 200, 250, 26, 10, 1.2);
    expect(judge(g, 200, 250).kinds).toEqual([]);
  });

  it('a mapped pond 40 m away does the same, naming the map', () => {
    const g = oval(speckle(flat(300, 300)), 150, 212, 26, 10, 1.2);
    // Square outline 20 m across centred 50 m north of the rise (UTM: y = h - row).
    const ring: [number, number][] = [[140, 128], [160, 128], [160, 148], [140, 148], [140, 128]];
    const r = judge(g, 150, 212, [ring]);
    expect(r.kinds).toEqual(['pond-near']);
    expect(r.evidence.join(' ')).toMatch(/Mapped pond or reservoir \d+ m away \(USGS NHD\)/);
  });

  it('waterNearNote gives null when there is no water at all', () => {
    const g = oval(speckle(flat(300, 300)), 150, 212, 26, 10, 1.2);
    const blobs = findBlobs(g, riseHeight(g));
    expect(waterNearNote(g, blobs[0], { mask: waterMask(g) })).toBeNull();
  });
});

describe('a pad beside a rise', () => {
  it('a round rise with a low flat square pad 15 m from its foot is marked as oil-field or building ground', () => {
    // Dome radius 14 at (100, 100); a 40 by 30 m pad 0.6 m high, its near edge 15 m east of the dome's foot.
    const g = pad(dome(speckle(flat(260, 200)), 100, 100, 14, 1.5), 149, 100, 40, 30, 0.6);
    const r = judge(g, 100, 100);
    expect(r.kinds).toEqual(['pad-beside']);
    expect(r.pens[0].weight).toBe(PAD_BESIDE_WEIGHT);
    expect(r.evidence.join(' ')).toMatch(/Flat square pad \d+ m away/);
    expect(r.alt).toBe('Beside a pad');
  });

  it('a tall flat-topped neighbour is not taken for a pad: it could be a platform mound in a group', () => {
    const g = pad(dome(speckle(flat(260, 200)), 100, 100, 14, 1.5), 149, 100, 40, 30, 2);
    expect(judge(g, 100, 100).kinds).not.toContain('pad-beside');
  });

  it('a pad well away from the rise changes nothing', () => {
    const g = pad(dome(speckle(flat(300, 200)), 70, 100, 14, 1.5), 240, 100, 40, 30, 0.6);
    expect(judge(g, 70, 100).kinds).toEqual([]);
  });

  it('a round neighbour is not a pad', () => {
    const g = dome(dome(speckle(flat(260, 200)), 100, 100, 14, 1.5), 150, 100, 16, 0.6);
    expect(judge(g, 100, 100).kinds).not.toContain('pad-beside');
  });
});
