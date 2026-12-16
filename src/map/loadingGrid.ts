import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { THEMES } from '../theme/themes';

/**
 * A quiet grid over lidar tiles that are still on their way. Each waiting tile
 * gets a 1 px outline in the theme's dim colour that breathes between 10% and
 * 20% opacity; when its lidar lands, the raster fades in and the outline goes.
 * Tiles that arrive within half a second never show an outline at all.
 */

export interface TileId { z: number; x: number; y: number }
export interface Pending { key: string; id: TileId; since: number }

const key = (t: TileId) => `${t.z}/${t.x}/${t.y}`;

export function tileLngLatBounds({ z, x, y }: TileId): { west: number; south: number; east: number; north: number } {
  const n = 2 ** z;
  const lng = (i: number) => (i / n) * 360 - 180;
  const lat = (j: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * j) / n))) * 180) / Math.PI;
  return { west: lng(x), east: lng(x + 1), north: lat(y), south: lat(y + 1) };
}

export function createPendingTiles(opts: { delayMs?: number; maxAgeMs?: number } = {}) {
  const { delayMs = 500, maxAgeMs = 30000 } = opts;
  const tiles = new Map<string, Pending>();
  return {
    start(id: TileId, now: number) {
      const k = key(id);
      if (!tiles.has(k)) tiles.set(k, { key: k, id, since: now });
    },
    done(id: TileId) { tiles.delete(key(id)); },
    clear() { tiles.clear(); },
    size: () => tiles.size,
    visible(now: number): Pending[] {
      const out: Pending[] = [];
      for (const [k, t] of tiles) {
        if (now - t.since > maxAgeMs) tiles.delete(k);
        else if (now - t.since >= delayMs) out.push(t);
      }
      return out;
    },
  };
}

export function outlineAlpha(ms: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0.15;
  return 0.15 - 0.05 * Math.cos((2 * Math.PI * ms) / 2000);
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type TileEvent = { sourceId?: string; tile?: { tileID?: { canonical?: TileId } } };
const idOf = (e: TileEvent): TileId | null => {
  const c = e.tile?.tileID?.canonical;
  return c ? { z: c.z, x: c.x, y: c.y } : null;
};

export function mountLoadingGrid(map: maplibregl.Map, store: Store<AppState>, sourceId = 'terrain'): void {
  const pending = createPendingTiles();
  const canvas = document.createElement('canvas');
  canvas.className = 'loading-grid';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
  map.getCanvasContainer().append(canvas);
  const ctx = canvas.getContext('2d');
  let raf = 0;

  const draw = () => {
    raf = 0;
    if (!ctx) return;
    const dpr = devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const now = performance.now();
    const shown = pending.visible(now);
    if (shown.length) {
      ctx.globalAlpha = outlineAlpha(now, reduced());
      ctx.strokeStyle = THEMES[store.get().theme].text;
      ctx.lineWidth = 1;
      for (const t of shown) {
        const b = tileLngLatBounds(t.id);
        const a = map.project([b.west, b.north]);
        const c = map.project([b.east, b.south]);
        const x = Math.round(Math.min(a.x, c.x)) + 1.5, y = Math.round(Math.min(a.y, c.y)) + 1.5;
        const tw = Math.abs(c.x - a.x) - 3, th = Math.abs(c.y - a.y) - 3;
        if (tw > 4 && th > 4 && x < w && y < h && x + tw > 0 && y + th > 0) ctx.strokeRect(x, y, tw, th);
      }
    }
    if (pending.size()) raf = requestAnimationFrame(draw);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };

  map.on('dataloading', (e: TileEvent) => {
    const id = e.sourceId === sourceId ? idOf(e) : null;
    if (id) { pending.start(id, performance.now()); kick(); }
  });
  const finish = (e: TileEvent) => {
    const id = e.sourceId === sourceId ? idOf(e) : null;
    if (id) { pending.done(id); kick(); }
  };
  map.on('sourcedata', finish);
  map.on('dataabort', finish);
  map.on('error', finish);
  // A new terrain view replaces every tile; start the grid over.
  let view = store.get().view;
  store.subscribe((s) => { if (s.view !== view) { view = s.view; pending.clear(); kick(); } });
}
