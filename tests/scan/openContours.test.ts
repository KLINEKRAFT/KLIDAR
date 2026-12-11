import { openness, microContours, renderGray, needsWindow, paramKey, CONTOUR_INTERVAL_M } from '../../src/scan/terrainViews';
import { flat, dome } from './synth';
import type { Grid } from '../../src/scan/grid';

const P = { view: 'hillshade' as const, reliefScale: 15 as const, sunAzimuth: 315, exaggeration: 3 };

function pit(g: Grid, cx: number, cy: number, r: number, depth: number): Grid {
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const d = Math.hypot(x - cx, y - cy) / r; if (d < 1) g.data[y * g.w + x] -= depth * (1 - d * d); }
  return g;
}

/** Plane rising `m` metres per cell eastward. */
function tilted(w: number, h: number, m: number): Grid {
  const g = flat(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g.data[y * w + x] += x * m;
  return g;
}

describe('openness', () => {
  it('is zero on flat ground and on an even slope', () => {
    expect(openness(flat(40, 40), 10, 8)[20 * 40 + 20]).toBeCloseTo(0, 5);
    expect(Math.abs(openness(tilted(40, 40, 0.1), 10, 8)[20 * 40 + 20])).toBeLessThan(0.01);
  });
  it('is positive on top of a low rise and negative in a pit, whatever the sun', () => {
    const g = dome(flat(80, 80), 40, 40, 10, 1);
    expect(openness(g, 15, 8)[40 * 80 + 40]).toBeGreaterThan(2);
    const p = pit(flat(60, 60), 30, 30, 8, 1);
    expect(openness(p, 15, 8)[30 * 60 + 30]).toBeLessThan(-2);
  });
  it('treats a rise the same from every side', () => {
    const g = dome(flat(80, 80), 40, 40, 12, 1);
    const o = openness(g, 15, 16);
    const n = o[34 * 80 + 40], s = o[46 * 80 + 40], e = o[40 * 80 + 46], w = o[40 * 80 + 34];
    for (const v of [s, e, w]) expect(Math.abs(v - n)).toBeLessThan(0.6);
  });
});

describe('microContours', () => {
  it('draws nothing on flat ground', () => {
    const c = microContours(flat(30, 30));
    expect(c.some((v) => v)).toBe(false);
  });
  it('rings a low mound with a closed contour', () => {
    const g = dome(flat(60, 60), 30, 30, 12, 0.6);
    const c = microContours(g, CONTOUR_INTERVAL_M);
    // Every ray from the top out to flat ground crosses at least one line (a diagonal ray can pass a corner, so look one cell aside).
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
      let hit = false;
      for (let s = 0; s < 20; s++) {
        const x = 30 + dx * s, y = 30 + dy * s;
        if (c[y * 60 + x] || c[y * 60 + x + 1] || c[(y + 1) * 60 + x]) hit = true;
      }
      expect(hit).toBe(true);
    }
  });
  it('marks whole metres as index lines', () => {
    const c = microContours(tilted(40, 10, 0.1), 0.25);
    expect(c.some((v) => v === 2)).toBe(true);
    expect(c.some((v) => v === 1)).toBe(true);
  });
  it('keeps lidar speckle from drawing lines on flat ground', () => {
    const g = flat(40, 40);
    // About 5 cm of speckle on ground just under the 100.25 m line: raw cells cross it, the surface does not.
    for (let i = 0; i < g.data.length; i++) g.data[i] += (i * 7919 % 13) / 12 * 0.1 - 0.05 + 0.22;
    expect(g.data.some((z) => z >= 100.25)).toBe(true);
    const c = microContours(g, 0.25);
    expect(c.filter(Boolean).length).toBe(0);
  });
});

describe('renderGray for the new views', () => {
  it('openness is mid-grey on flat ground, bright on a rise and dark in a pit', () => {
    const g = dome(flat(80, 80), 40, 40, 10, 1);
    const r = renderGray(g, { ...P, view: 'open' });
    expect(r[3 * 80 + 3]).toBe(128);
    expect(r[40 * 80 + 40]).toBeGreaterThan(190);
    const p = renderGray(pit(flat(60, 60), 30, 30, 8, 1), { ...P, view: 'open' });
    expect(p[30 * 60 + 30]).toBeLessThan(70);
  });
  it('contours draw bright lines over a dimmed hillshade', () => {
    const g = dome(flat(60, 60), 30, 30, 12, 0.6);
    const r = renderGray(g, { ...P, view: 'contours' });
    const c = microContours(g);
    const on = r.filter((_, i) => c[i]), off = r.filter((_, i) => !c[i]);
    expect(Math.min(...on)).toBeGreaterThan(Math.max(...off));
  });
});

it('both views need the 1 m window and cache on what changes them', () => {
  expect(needsWindow({ ...P, view: 'open' })).toBe(true);
  expect(needsWindow({ ...P, view: 'contours' })).toBe(true);
  expect(paramKey({ ...P, view: 'open', exaggeration: 5 })).not.toBe(paramKey({ ...P, view: 'open' }));
  expect(paramKey({ ...P, view: 'contours', sunAzimuth: 90 })).not.toBe(paramKey({ ...P, view: 'contours' }));
  expect(paramKey({ ...P, view: 'contours', reliefScale: 36 })).toBe(paramKey({ ...P, view: 'contours' }));
});
