// One picture of the whole area: tile hillshades stitched in lng/lat, with the best candidates numbered.
import { toUtm } from '../src/geo/utm.js';
import { inCore } from '../src/hunt/tiles.js';
import { tilesOf, type Job, type JobCandidate, type TileOverview, OVERVIEW_MAX_PX } from './jobs.js';
import { raster, circle, line, text, setPx, type Raster, type Rgb } from './png.js';

export const MARK: Rgb = [255, 140, 60];
export const DOT: Rgb = [255, 220, 120];
const EDGE: Rgb = [217, 232, 255];
/** Size of a rank label at text scale 3: each character is 3 cells plus a gap, 5 cells high. */
const LABEL_CHAR_PX = 12;
const LABEL_H_PX = 15;

export function composeOverview(job: Job, cands: JobCandidate[], tileImage: (idx: number) => TileOverview | null, numbered = 30, marks = true): Raster {
  const { west, south, east, north } = job.area;
  const midLat = (south + north) / 2;
  const wM = (east - west) * 111000 * Math.cos((midLat * Math.PI) / 180), hM = (north - south) * 111000;
  const scale = Math.min(OVERVIEW_MAX_PX / wM, OVERVIEW_MAX_PX / hM, 1 / job.overviewFactor);
  const W = Math.max(64, Math.round(wM * scale)), H = Math.max(64, Math.round(hM * scale));
  const out = raster(W, H, [14, 19, 26]);
  const px = (lng: number) => ((lng - west) / (east - west)) * W;
  const py = (lat: number) => ((north - lat) / (north - south)) * H;

  for (const t of tilesOf(job)) {
    const ov = tileImage(t.idx);
    if (!ov) continue;
    const [cw, cs, ce, cn] = t.core;
    // UTM is close to linear across a 2 km tile, so the four core corners are enough.
    const c00 = toUtm(cw, cn, ov.win.zone), c10 = toUtm(ce, cn, ov.win.zone), c01 = toUtm(cw, cs, ov.win.zone), c11 = toUtm(ce, cs, ov.win.zone);
    const x0 = Math.max(0, Math.floor(px(cw))), x1 = Math.min(W, Math.ceil(px(ce))), y0 = Math.max(0, Math.floor(py(cn))), y1 = Math.min(H, Math.ceil(py(cs)));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const lng = west + ((x + 0.5) / W) * (east - west), lat = north - ((y + 0.5) / H) * (north - south);
      if (!inCore(lng, lat, t.core)) continue;
      const u = (lng - cw) / (ce - cw), v = (cn - lat) / (cn - cs);
      const ux = (1 - u) * (1 - v) * c00[0] + u * (1 - v) * c10[0] + (1 - u) * v * c01[0] + u * v * c11[0];
      const uy = (1 - u) * (1 - v) * c00[1] + u * (1 - v) * c10[1] + (1 - u) * v * c01[1] + u * v * c11[1];
      const col = Math.floor((ux - ov.win.x0) / ov.factor), row = Math.floor((ov.win.y0 - uy) / ov.factor);
      if (col < 0 || row < 0 || col >= ov.w || row >= ov.h) continue;
      const g = ov.gray[row * ov.w + col];
      setPx(out, x, y, [g, g, g]);
    }
  }

  if (!marks) return out;
  line(out, 0, 0, W - 1, 0, EDGE); line(out, 0, H - 1, W - 1, H - 1, EDGE);
  line(out, 0, 0, 0, H - 1, EDGE); line(out, W - 1, 0, W - 1, H - 1, EDGE);
  const placed: [number, number, number, number][] = [];
  // Lower ranks first so the best sit on top.
  for (const c of [...cands].reverse()) {
    const x = px(c.lng), y = py(c.lat);
    if (c.rank <= numbered) {
      circle(out, x, y, 7, MARK, 2);
      // Right of the ring by default; another side when that would run off the picture or over a label already drawn.
      const label = String(c.rank), lw = label.length * LABEL_CHAR_PX, lh = LABEL_H_PX;
      const spots: [number, number][] = [[x + 10, y - 7], [x - 10 - lw, y - 7], [x - lw / 2, y - 12 - lh], [x - lw / 2, y + 12]];
      const fits = ([lx, ly]: [number, number]) => lx >= 1 && ly >= 1 && lx + lw <= W - 1 && ly + lh <= H - 1;
      const clear = ([lx, ly]: [number, number]) => placed.every(([px0, py0, pw, ph]) => lx + lw < px0 || px0 + pw < lx || ly + lh < py0 || py0 + ph < ly);
      const [lx, ly] = spots.find((p) => fits(p) && clear(p)) ?? spots.find(fits)
        ?? [Math.max(1, Math.min(W - 1 - lw, x + 10)), Math.max(1, Math.min(H - 1 - lh, y - 7))];
      placed.push([lx, ly, lw, lh]);
      text(out, lx, ly, label, MARK, 3);
    } else {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) setPx(out, x + dx, y + dy, DOT);
    }
  }
  return out;
}
