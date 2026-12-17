import { surfaceTexture, texturePenalty, QUAD_CENTRE, TEXTURE_WEIGHT } from '../../src/scan/texture';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { runPipeline } from '../../src/scan/pipeline';
import { fillNoData, smooth3, type Grid } from '../../src/scan/grid';
import { flat, dome } from './synth';

/** Fixed pseudo-random value in -1..1 per cell. */
const noise = (i: number) => { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296 * 2 - 1; };
const speckle = (g: Grid, amp: number) => { for (let i = 0; i < g.data.length; i++) g.data[i] += noise(i) * amp; return g; };

/** Lumps of `amp` metres laid over every cell inside a circle: a pile of bales, brush or rubble. */
function lumpy(g: Grid, cx: number, cy: number, r: number, amp: number): Grid {
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < r) g.data[y * g.w + x] += noise(y * g.w + x + 7) * amp;
  return g;
}

const blobAt = (g: Grid) => {
  const s = smooth3(fillNoData(g));
  const rise = riseHeight(s);
  return { b: findBlobs(s, rise, 0.4, undefined, undefined, true)[0], rise };
};

describe('surface texture', () => {
  it('reproduces a quadratic surface exactly, so a dome is not called rough for being curved', () => {
    expect(QUAD_CENTRE.reduce((a, v) => a + v, 0)).toBeCloseTo(1, 9);
    const g = flat(40, 40);
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) g.data[y * 40 + x] = 100 + 0.02 * x * x - 0.03 * x * y + 0.01 * y * y;
    const cells = Uint32Array.from({ length: 100 }, (_, k) => (15 + ((k / 10) | 0)) * 40 + 15 + (k % 10));
    expect(surfaceTexture(g, { cells, heightM: 1, baseM: 0 }, new Float32Array(1600).fill(1))!).toBeLessThan(1e-3);
  });
  it('reads a smooth earthen dome as smooth, even a steep one', () => {
    const g = speckle(dome(flat(80, 80), 40, 40, 6, 2), 0.01);
    const { b, rise } = blobAt(g);
    expect(surfaceTexture(g, b, rise)!).toBeLessThan(0.025);
    expect(texturePenalty(g, b, rise)).toBeNull();
  });
  it('marks a lumpy pile down in full', () => {
    const g = lumpy(speckle(dome(flat(80, 80), 40, 40, 6, 1.6), 0.01), 40, 40, 6, 0.15);
    const { b, rise } = blobAt(g);
    expect(surfaceTexture(g, b, rise)!).toBeGreaterThan(0.05);
    const p = texturePenalty(g, b, rise)!;
    expect(p.kind).toBe('rough-surface');
    expect(p.weight).toBe(TEXTURE_WEIGHT);
    expect(p.note).toMatch(/Lumpy surface/);
  });
  it('skips windows on no-data and gives none when nothing can be measured', () => {
    const g = speckle(dome(flat(80, 80), 40, 40, 6, 2), 0.01);
    const { b, rise } = blobAt(g);
    for (const i of b.cells) g.data[i] = NaN;
    expect(surfaceTexture(g, b, rise)).toBeNull();
    expect(texturePenalty(g, b, rise)).toBeNull();
  });
  it('does not read a sharp break at the foot, such as a ditch edge, as a lumpy surface', () => {
    const g = speckle(dome(flat(120, 120), 60, 60, 9, 0.5), 0.01);
    for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) { const d = Math.hypot(x + 0.5 - 60, y + 0.5 - 60); if (d >= 10 && d <= 13) g.data[y * 120 + x] -= 0.4; }
    const { b, rise } = blobAt(g);
    expect(texturePenalty(g, b, rise)).toBeNull();
  });
  it('ranks a lumpy pile well below a smooth mound of the same size in a scan', () => {
    const g = speckle(flat(200, 120), 0.01);
    dome(g, 60, 60, 6, 1.6);
    dome(g, 140, 60, 6, 1.6);
    lumpy(g, 140, 60, 6, 0.15);
    const c = runPipeline(g, { minScore: 0 });
    const smooth = c.find((k) => Math.abs(k.x - 60) < 4)!, pile = c.find((k) => Math.abs(k.x - 140) < 4)!;
    expect(smooth.evidence.join(' ')).not.toMatch(/Lumpy surface/);
    expect(pile.alt).toBe('Bales, brush or rubble pile');
    expect(smooth.score - pile.score).toBeGreaterThanOrEqual(20);
  });
});
