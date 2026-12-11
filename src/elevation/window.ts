import { fromUtm, toUtm, utmZone } from '../geo/utm.js';

/** UTM window: upper-left corner, size in 1 m cells. */
export interface UtmWindow { x0: number; y0: number; w: number; h: number; zone: number }

/** Largest scan side in metres (keeps grids within phone memory). */
export const MAX_SIDE_M = 2048;

/** The UTM window for a lng/lat view, clipped to MAX_SIDE_M around its centre. */
export function windowForView(bounds: [number, number, number, number]): UtmWindow {
  const [w, s, e, n] = bounds;
  const zone = utmZone((w + e) / 2);
  const corners = [toUtm(w, s, zone), toUtm(w, n, zone), toUtm(e, s, zone), toUtm(e, n, zone)];
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  if (x1 - x0 > MAX_SIDE_M) { x0 = cx - MAX_SIDE_M / 2; x1 = cx + MAX_SIDE_M / 2; }
  if (y1 - y0 > MAX_SIDE_M) { y0 = cy - MAX_SIDE_M / 2; y1 = cy + MAX_SIDE_M / 2; }
  const W = Math.min(MAX_SIDE_M, Math.ceil(x1 - x0)), H = Math.min(MAX_SIDE_M, Math.ceil(y1 - y0));
  return { x0: Math.floor(cx - W / 2), y0: Math.ceil(cy + H / 2), w: W, h: H, zone };
}

/** The lng/lat box of a UTM window (for asking which tiles cover it). */
export function windowBounds(win: UtmWindow): [number, number, number, number] {
  const corners = [
    fromUtm(win.x0, win.y0, win.zone), fromUtm(win.x0 + win.w, win.y0, win.zone),
    fromUtm(win.x0, win.y0 - win.h, win.zone), fromUtm(win.x0 + win.w, win.y0 - win.h, win.zone),
  ];
  const lngs = corners.map((c) => c[0]), lats = corners.map((c) => c[1]);
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}

