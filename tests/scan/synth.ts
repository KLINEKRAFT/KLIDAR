import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import type { Grid } from '../../src/scan/grid';

export function flat(w = 200, h = 200, z = 100): Grid {
  return { w, h, cell: 1, x0: 0, y0: h, zone: 15, data: new Float32Array(w * h).fill(z) };
}

const each = (g: Grid, f: (dx: number, dy: number, i: number) => void, cx: number, cy: number) => {
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) f(c + 0.5 - cx, r + 0.5 - cy, r * g.w + c);
};

/** Cosine dome centred at (cx, cy) in cells. */
export function dome(g: Grid, cx: number, cy: number, radiusM: number, heightM: number): Grid {
  each(g, (dx, dy, i) => {
    const d = Math.hypot(dx, dy) / radiusM;
    if (d < 1) g.data[i] += heightM * 0.5 * (1 + Math.cos(Math.PI * d));
  }, cx, cy);
  return g;
}

export function ditch(g: Grid, cx: number, cy: number, r0: number, r1: number, depthM: number): Grid {
  each(g, (dx, dy, i) => { const d = Math.hypot(dx, dy); if (d >= r0 && d <= r1) g.data[i] -= depthM; }, cx, cy);
  return g;
}

/** Cosine-sided oval, long along x: half-axes aM and bM in cells. A bank or dam, not a round mound. */
export function oval(g: Grid, cx: number, cy: number, aM: number, bM: number, heightM: number): Grid {
  each(g, (dx, dy, i) => {
    const d = Math.hypot(dx / aM, dy / bM);
    if (d < 1) g.data[i] += heightM * 0.5 * (1 + Math.cos(Math.PI * d));
  }, cx, cy);
  return g;
}

/** Long straight ridge along x through row cy. */
export function ridge(g: Grid, cx: number, cy: number, lengthM: number, widthM: number, heightM: number): Grid {
  each(g, (dx, dy, i) => {
    if (Math.abs(dx) <= lengthM / 2 && Math.abs(dy) < widthM / 2) g.data[i] += heightM * Math.cos((Math.PI * dy) / widthM);
  }, cx, cy);
  return g;
}

/** Flat-topped rectangular pad with short side slopes. */
export function pad(g: Grid, cx: number, cy: number, wM: number, hM: number, heightM: number): Grid {
  each(g, (dx, dy, i) => {
    const ex = wM / 2 - Math.abs(dx), ey = hM / 2 - Math.abs(dy);
    const e = Math.min(ex, ey);
    if (e > 0) g.data[i] += heightM * Math.min(1, e / 2);
  }, cx, cy);
  return g;
}

/**
 * A valley draining north (row 0) across the whole grid, its floor along
 * column cx, with an earthen dam across the floor at row cy.
 */
export function damAcrossValley(g: Grid, cx: number, cy: number): Grid {
  each(g, (dx, dy, i) => { g.data[i] += Math.abs(dx) * 0.02 + (dy + cy) * 0.01; }, cx, cy);
  return ridge(g, cx, cy, 40, 10, 1.5);
}

/** A plane tilted to drain north. */
export function tilted(w = 300, h = 300): Grid {
  const g = flat(w, h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) g.data[r * w + c] += r * 0.01;
  return g;
}

/** Evenly spaced small bumps (natural mound field). */
export function bumpField(g: Grid, x0: number, y0: number, n: number, spacing: number, r: number, h: number): Grid {
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) dome(g, x0 + a * spacing, y0 + b * spacing, r, h);
  return g;
}

/** Tree throw: a pit beside a small mound. */
export function pitMound(g: Grid, cx: number, cy: number): Grid {
  dome(g, cx, cy, 5, 0.7);
  dome(g, cx - 7, cy, 4, -0.7);
  return g;
}

export function loadSpiro(): Grid {
  const meta = JSON.parse(readFileSync('tests/fixtures/spiro.json', 'utf8'));
  const raw = gunzipSync(readFileSync('tests/fixtures/spiro.bin.gz'));
  const i16 = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const data = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) data[i] = i16[i] === -32768 ? NaN : meta.minM + i16[i] / 100;
  return { w: meta.w, h: meta.h, cell: meta.cell, x0: meta.x0, y0: meta.y0, zone: meta.zone, data };
}

/** A saved public 1 m DEM window from tests/fixtures: spiro (Oklahoma) or serpent (Ohio). */
export function loadFixture(name: 'spiro' | 'serpent'): Grid {
  const meta = JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));
  const raw = gunzipSync(readFileSync(`tests/fixtures/${name}.bin.gz`));
  const i16 = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const data = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) data[i] = i16[i] === -32768 ? NaN : meta.minM + i16[i] / 100;
  return { w: meta.w, h: meta.h, cell: meta.cell, x0: meta.x0, y0: meta.y0, zone: meta.zone, data };
}
