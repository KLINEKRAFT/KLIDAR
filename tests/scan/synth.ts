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

/** A saved public 1 m DEM window from tests/fixtures: spiro (Oklahoma), serpent (Ohio) or man-mound (Wisconsin). */
export function loadFixture(name: 'spiro' | 'serpent' | 'man-mound' | 'river-bank'): Grid {
  const meta = JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));
  const raw = gunzipSync(readFileSync(`tests/fixtures/${name}.bin.gz`));
  const i16 = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const data = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) data[i] = i16[i] === -32768 ? NaN : meta.minM + i16[i] / 100;
  return { w: meta.w, h: meta.h, cell: meta.cell, x0: meta.x0, y0: meta.y0, zone: meta.zone, data };
}

/**
 * A low ridge of cosine cross-section along a polyline given in cells. Heights add, so it can sit on
 * any surface. This is the shape of an effigy mound's body: long, narrow and smooth.
 */
export function ridgeAlong(g: Grid, line: [number, number][], widthM: number, heightM: number): Grid {
  // Densify so no gap is wider than half a cell.
  const pts: [number, number][] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
    for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  pts.push(line[line.length - 1]);
  const half = widthM / 2;
  const nearest = new Float32Array(g.w * g.h).fill(Infinity);
  for (const [px, py] of pts) {
    for (let r = Math.max(0, Math.floor(py - half)); r <= Math.min(g.h - 1, Math.ceil(py + half)); r++) {
      for (let c = Math.max(0, Math.floor(px - half)); c <= Math.min(g.w - 1, Math.ceil(px + half)); c++) {
        const d = Math.hypot(c + 0.5 - px, r + 0.5 - py);
        if (d < nearest[r * g.w + c]) nearest[r * g.w + c] = d;
      }
    }
  }
  for (let i = 0; i < nearest.length; i++) if (nearest[i] < half) g.data[i] += heightM * 0.5 * (1 + Math.cos((Math.PI * nearest[i]) / half));
  return g;
}

/** A serpentine centreline: x runs from x0 for lengthM, y swings by amplitude every wavelength. */
export const wave = (x0: number, y0: number, lengthM: number, amplitude: number, wavelength: number): [number, number][] =>
  Array.from({ length: Math.round(lengthM) + 1 }, (_, i) => [x0 + i, y0 + amplitude * Math.sin((2 * Math.PI * i) / wavelength)] as [number, number]);

/** A chain of alternating semicircular bends, like an effigy's body: `arcs` half-circles of radius radiusM, starting at (x0, y0). */
export function meander(x0: number, y0: number, arcs: number, radiusM: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < arcs; k++) {
    const side = k % 2 ? -1 : 1;
    for (let s = 0; s <= 18; s++) {
      if (k && !s) continue;
      const a = Math.PI - (Math.PI * s) / 18;
      out.push([x0 + radiusM * (2 * k + 1) + radiusM * Math.cos(a), y0 + side * radiusM * Math.sin(a)]);
    }
  }
  return out;
}
