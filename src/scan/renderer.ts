import type { Grid } from './grid';
import { fromUtm, toUtm } from '../geo/utm';
import { paramKey, renderGray, type ViewParams } from './terrainViews';
import { windowForView, type UtmWindow } from '../elevation/window';
import { coversWindow, cropGrid, upsample2, DETAIL_MAX_CELLS } from './detailArea';

/** A pinned detail area: crop to its window and draw at half-metre pixels when it is small enough. */
export interface RenderOpts {
  detail?: boolean;
  window?: UtmWindow;
  /** True once a newer render has been asked for: this one then stops before computing. */
  stale?: () => boolean;
}

export interface Rendered { gray: Uint8ClampedArray; w: number; h: number; corners: [number, number][] }

export interface RendererDeps {
  /** Read the 1 m window for a view (no-data filled). */
  load: (bounds: [number, number, number, number]) => Promise<Grid>;
  compute?: (g: Grid, p: ViewParams) => Uint8ClampedArray;
  /** Whether a grid covers the view; defaults to "the view centre is inside the grid". */
  inView?: (g: Grid, bounds: [number, number, number, number]) => boolean;
  /** Cache budget for computed rasters, bytes. */
  maxBytes?: number;
}

const centreInside = (g: Grid, b: [number, number, number, number]) => {
  const [x, y] = toUtm((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, g.zone);
  return x >= g.x0 && x < g.x0 + g.w * g.cell && y <= g.y0 && y > g.y0 - g.h * g.cell;
};

/** Corners for a map image: top-left, top-right, bottom-right, bottom-left. */
export const gridCorners = (g: Grid): [number, number][] => {
  const x1 = g.x0 + g.w * g.cell, y1 = g.y0 - g.h * g.cell;
  return [[g.x0, g.y0], [x1, g.y0], [x1, y1], [g.x0, y1]].map(([x, y]) => fromUtm(x, y, g.zone) as [number, number]);
};

/**
 * Computed terrain views over the 1 m window, cached per window and view so
 * switching views, or back, does not recompute.
 */
export function createRenderer(deps: RendererDeps) {
  const compute = deps.compute ?? renderGray;
  const inView = deps.inView ?? centreInside;
  const maxBytes = deps.maxBytes ?? 48 * 1024 * 1024;
  const ids = new WeakMap<Grid, number>();
  let nextId = 1;
  const idOf = (g: Grid) => { let i = ids.get(g); if (!i) { i = nextId++; ids.set(g, i); } return i; };
  let scanGrid: Grid | null = null;
  let loaded: Grid | null = null;
  let loadedFor = '';
  let loading: { bounds: string; p: Promise<Grid> } | null = null;
  let detailGrid: Grid | null = null;
  let detailKey = '';
  const cache = new Map<string, Uint8ClampedArray>();
  let bytes = 0;

  const put = (key: string, v: Uint8ClampedArray) => {
    cache.set(key, v); bytes += v.byteLength;
    for (const [k, old] of cache) {
      if (bytes <= maxBytes || k === key) break;
      cache.delete(k); bytes -= old.byteLength;
    }
  };

  async function gridFor(bounds: [number, number, number, number], win?: UtmWindow): Promise<Grid> {
    // A detail area needs every cell of its window; a view only needs its centre covered.
    const fits = (g: Grid) => (win ? coversWindow(g, win) || inView(g, bounds) : inView(g, bounds));
    if (scanGrid && (win ? coversWindow(scanGrid, win) : inView(scanGrid, bounds))) return scanGrid;
    const key = bounds.join();
    if (loaded && (loadedFor === key || fits(loaded))) return loaded;
    const mine = loading && loading.bounds === key ? loading : (loading = { bounds: key, p: deps.load(bounds) });
    try {
      const g = await mine.p;
      // A slow read for a view already left behind must not replace the newer window.
      if (loading === mine || !loaded) { loaded = g; loadedFor = key; }
      return g;
    } finally { if (loading === mine) loading = null; }
  }

  return {
    setScanGrid(g: Grid | null) { scanGrid = g; },
    async render(bounds: [number, number, number, number], p: ViewParams, opts: RenderOpts = {}): Promise<Rendered> {
      const win = opts.detail ? opts.window ?? windowForView(bounds) : undefined;
      const src = await gridFor(bounds, win);
      if (opts.stale?.()) throw Object.assign(new Error('A newer view was asked for'), { code: 'superseded' });
      let g = src;
      let key = `${idOf(src)}|${paramKey(p)}`;
      if (win) {
        const dk = `${idOf(src)}|${win.x0},${win.y0},${win.w},${win.h}`;
        if (detailKey !== dk || !detailGrid) {
          const crop = cropGrid(src, win);
          detailGrid = crop.w * crop.h <= DETAIL_MAX_CELLS ? upsample2(crop) : crop;
          detailKey = dk;
        }
        g = detailGrid;
        key = `d|${dk}|${paramKey(p)}`;
      }
      let gray = cache.get(key);
      if (gray) { cache.delete(key); cache.set(key, gray); } // most recently used last
      else { gray = compute(g, p); put(key, gray); }
      return { gray, w: g.w, h: g.h, corners: gridCorners(g) };
    },
    cachedBytes: () => bytes,
    clear() { cache.clear(); bytes = 0; loaded = null; loadedFor = ''; detailGrid = null; detailKey = ''; },
  };
}
