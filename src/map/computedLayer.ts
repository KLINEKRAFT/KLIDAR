import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { needsWindow, paramKey, type ViewParams } from '../scan/terrainViews';
import type { RenderResult } from '../scan/client';
import { whenStyleReady } from './ready';

export type RenderFn = (bounds: [number, number, number, number], params: ViewParams) => Promise<RenderResult>;

const ID = 'computed';
/** Wait for sliders and pans to settle before computing. */
export const COMPUTE_DEBOUNCE_MS = 300;

const paramsOf = (s: AppState): ViewParams => ({ view: s.view, reliefScale: s.reliefScale, sunAzimuth: s.sunAzimuth, exaggeration: s.exaggeration });

/**
 * Draws computed terrain views (relief, sky view, a custom sun or exaggeration)
 * over the base map as a canvas source covering the 1 m window. The work runs in
 * the scan worker; this only schedules it and paints the result.
 */
export function mountComputedLayer(map: maplibregl.Map, store: Store<AppState>, render: RenderFn): void {
  let key = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let seq = 0;
  let cancelled = false;
  let lastCandidates = store.get().candidates;

  const remove = () => {
    if (map.getLayer(ID)) map.removeLayer(ID);
    if (map.getSource(ID)) map.removeSource(ID);
  };

  const paint = (r: { rgba: Uint8ClampedArray; w: number; h: number; corners: [number, number][] }) => {
    const canvas = document.createElement('canvas');
    canvas.width = r.w;
    canvas.height = r.h;
    let ctx: CanvasRenderingContext2D | null = null;
    try { ctx = canvas.getContext('2d'); } catch { ctx = null; }
    ctx?.putImageData(new ImageData(r.rgba as unknown as Uint8ClampedArray<ArrayBuffer>, r.w, r.h), 0, 0);
    remove();
    map.addSource(ID, { type: 'canvas', canvas, coordinates: r.corners as never, animate: false });
    // Just above the base terrain, below outlines and markers.
    const layers = (map as { getStyle?: () => { layers?: { id: string }[] } }).getStyle?.()?.layers ?? [];
    const base = Math.max(layers.findIndex((l) => l.id === 'terrain'), layers.findIndex((l) => l.id === 'terrain-ca'));
    const above = layers[base + 1]?.id;
    map.addLayer({ id: ID, type: 'raster', source: ID, paint: { 'raster-brightness-min': 0.03, 'raster-brightness-max': 0.72, 'raster-opacity': 0.95, 'raster-fade-duration': 0 } }, above && above !== ID ? above : undefined);
  };

  const run = async () => {
    timer = null;
    const s = store.get();
    const p = paramsOf(s);
    if (!needsWindow(p)) return;
    const b = map.getBounds();
    const bounds: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const mine = ++seq;
    if (store.get().computeStatus !== 'loading') store.set({ computeStatus: 'loading' });
    const res = await render(bounds, p);
    if (mine !== seq || !needsWindow(paramsOf(store.get()))) return;
    if ('error' in res) {
      cancelled = res.error === 'cancelled';
      store.set({ computeStatus: cancelled ? 'idle' : res.error });
      return;
    }
    cancelled = false;
    const apply = () => paint(res.data);
    whenStyleReady(map, apply);
    store.set({ computeStatus: 'ready' });
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    if (store.get().computeStatus !== 'loading') store.set({ computeStatus: 'loading' });
    timer = setTimeout(() => { void run(); }, COMPUTE_DEBOUNCE_MS);
  };

  const onState = (s: AppState) => {
    const p = paramsOf(s);
    const next = needsWindow(p) ? paramKey(p) : '';
    // A scan replaced the worker while a view was computing: try again on its grid.
    const rescan = cancelled && s.candidates !== lastCandidates;
    lastCandidates = s.candidates;
    if (next === key && !rescan) return;
    key = next;
    if (!next) {
      seq++;
      if (timer) { clearTimeout(timer); timer = null; }
      remove();
      if (s.computeStatus !== 'idle') store.set({ computeStatus: 'idle' });
      return;
    }
    schedule();
  };

  map.on('moveend', () => { if (key) schedule(); });
  store.subscribe(onState);
  onState(store.get());
}
