import type { Grid } from '../scan/grid';
import type { UtmWindow } from './window';
import type { TileRef } from './tiles';

export interface WindowRead { grid: Grid; tiles: TileRef[] }

/** The part of a grid under a window, or null when the window is not wholly inside it. */
export function cropGrid(g: Grid, win: UtmWindow): Grid | null {
  if (g.zone !== win.zone || g.cell !== 1) return null;
  const c0 = Math.round(win.x0 - g.x0), r0 = Math.round(g.y0 - win.y0);
  if (c0 < 0 || r0 < 0 || c0 + win.w > g.w || r0 + win.h > g.h) return null;
  if (c0 === 0 && r0 === 0 && win.w === g.w && win.h === g.h) return g;
  const data = new Float32Array(win.w * win.h);
  for (let r = 0; r < win.h; r++) data.set(g.data.subarray((r0 + r) * g.w + c0, (r0 + r) * g.w + c0 + win.w), r * win.w);
  return { w: win.w, h: win.h, cell: 1, x0: win.x0, y0: win.y0, zone: win.zone, data };
}

/**
 * Keeps the last 1 m window read, so the computed view and the scan of the same
 * spot download it once. A window inside the kept one is cut from it, and two asks
 * for the same window while it downloads share the download.
 */
export function createWindowCache(read: (win: UtmWindow) => Promise<WindowRead>) {
  let kept: { win: UtmWindow; p: Promise<WindowRead> } | null = null;
  const same = (a: UtmWindow, b: UtmWindow) => a.zone === b.zone && a.x0 === b.x0 && a.y0 === b.y0 && a.w === b.w && a.h === b.h;
  return {
    async get(win: UtmWindow): Promise<WindowRead> {
      if (kept) {
        const k = kept;
        if (same(k.win, win)) return k.p;
        const inside = k.win.zone === win.zone && win.x0 >= k.win.x0 && win.y0 <= k.win.y0
          && win.x0 + win.w <= k.win.x0 + k.win.w && win.y0 - win.h >= k.win.y0 - k.win.h;
        if (inside) {
          try {
            const r = await k.p;
            const g = cropGrid(r.grid, win);
            if (g) return { grid: g, tiles: r.tiles };
          } catch { /* the kept read failed; read this window afresh */ }
        }
      }
      const p = read(win);
      const entry = { win, p };
      kept = entry;
      p.catch(() => { if (kept === entry) kept = null; });
      return p;
    },
    clear() { kept = null; },
  };
}
