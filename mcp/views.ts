// Candidate views: hillshade, openness and 0.25 m contours side by side, the way a person checks a rise.
import { renderGray, hillshadeGrid, type ViewParams } from '../src/scan/terrainViews.js';
import type { Grid } from '../src/scan/grid.js';
import { raster, pasteGray, circle, type Raster } from './png.js';

const PARAMS: Omit<ViewParams, 'view'> = { reliefScale: 15, sunAzimuth: 315, exaggeration: 3 };
export const PANEL_VIEWS = ['hillshade', 'open', 'contours'] as const;
const RED: [number, number, number] = [255, 70, 70];

/** The three renders as separate grey layers, with no circle and no scaling. */
export interface PanelSet { w: number; h: number; hillshade: Uint8ClampedArray; open: Uint8ClampedArray; contours: Uint8ClampedArray }

export function panelSet(g: Grid): PanelSet {
  const layer = (v: (typeof PANEL_VIEWS)[number]) => Uint8ClampedArray.from(renderGray(g, { ...PARAMS, view: v }));
  return { w: g.w, h: g.h, hillshade: layer('hillshade'), open: layer('open'), contours: layer('contours') };
}

/**
 * Three panels for a grid cut around a candidate: hillshade, openness, contours.
 * (cx, cy) is the candidate centre in grid cells; the outline circle has the candidate's diameter.
 */
export function candidatePanels(g: Grid, cx: number, cy: number, diameterM: number, scale = 2): Raster {
  const gap = 4;
  const pw = g.w * scale, ph = g.h * scale;
  const out = raster(pw * 3 + gap * 2, ph, [20, 20, 20]);
  PANEL_VIEWS.forEach((v, k) => {
    const gray = renderGray(g, { ...PARAMS, view: v });
    const ox = k * (pw + gap);
    pasteGray(out, gray, g.w, g.h, ox, 0, scale);
    circle(out, ox + (cx + 0.5) * scale, (cy + 0.5) * scale, (diameterM / 2 / g.cell) * scale + 3, RED, 2);
  });
  return out;
}

/** Plain hillshade, shrunk by a whole factor, for the overview map. */
export function overviewGray(g: Grid, factor: number): { gray: Uint8Array; w: number; h: number } {
  const hs = hillshadeGrid(g, 315, 3);
  const w = Math.floor(g.w / factor), h = Math.floor(g.h / factor);
  const gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Mean of the block keeps small rises visible without aliasing.
    let s = 0;
    for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) s += hs[(y * factor + dy) * g.w + x * factor + dx];
    gray[y * w + x] = Math.round(s / (factor * factor));
  }
  return { gray, w, h };
}

/** Half the side of the ground shown around a candidate, in metres. */
export const VIEW_HALF_M = 80;
