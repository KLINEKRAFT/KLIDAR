import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { needsWindow, paramKey, type ViewParams } from '../scan/terrainViews';
import type { RenderResult } from '../scan/client';
import { whenStyleReady } from './ready';
import { detailBounds } from '../scan/detailArea';
import { MAX_SIDE_M } from '../elevation/window';

export type RenderFn = (bounds: [number, number, number, number], params: ViewParams, opts: { detail: boolean }) => Promise<RenderResult>;

const ID = 'computed';
const OUTLINE = 'detail-outline';

type Pin = AppState['detailArea'];
const pinKey = (d: Pin) => (d ? `${d.lng},${d.lat},${d.radiusM}` : '');
/** Every view but slope is drawn from the 1 m grid inside a pinned area; slope stays the service's. */
const computes = (p: ViewParams, d: Pin) => (d ? p.view !== 'slope' : needsWindow(p));
/** Wait for sliders and pans to settle before computing. */
export const COMPUTE_DEBOUNCE_MS = 300;

/** Whether a lng/lat box is wider or taller than the window a view is computed for. */
export function clippedView([w, s, e, n]: [number, number, number, number]): boolean {
  const lat = ((s + n) / 2) * Math.PI / 180;
  return (e - w) * 111320 * Math.cos(lat) > MAX_SIDE_M || (n - s) * 110574 > MAX_SIDE_M;
}
/** Render errors that only mean a newer view took over; nothing failed. */
const QUIET = new Set(['cancelled', 'superseded']);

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

  let canvas: HTMLCanvasElement | null = null;

  const remove = () => {
    if (map.getLayer(ID)) map.removeLayer(ID);
    if (map.getSource(ID)) map.removeSource(ID);
  };

  const paint = (r: { rgba: Uint8ClampedArray; w: number; h: number; corners: [number, number][] }) => {
    // One canvas is kept and redrawn: a fresh one per render (up to 2200 x 2200) piles up on iOS.
    canvas ??= document.createElement('canvas');
    if (canvas.width !== r.w) canvas.width = r.w;
    if (canvas.height !== r.h) canvas.height = r.h;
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
    const pin = s.detailArea;
    if (!computes(p, pin)) return;
    let bounds: [number, number, number, number];
    if (pin) bounds = detailBounds(pin.lng, pin.lat, pin.radiusM);
    else { const b = map.getBounds(); bounds = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; }
    const mine = ++seq;
    const clipped = !pin && clippedView(bounds);
    if (store.get().computeStatus !== 'loading' || store.get().computeClipped !== clipped) store.set({ computeStatus: 'loading', computeClipped: clipped });
    const res = await render(bounds, p, { detail: !!pin });
    if (mine !== seq || !computes(paramsOf(store.get()), store.get().detailArea)) return;
    if ('error' in res) {
      cancelled = res.error === 'cancelled';
      // Leaving the last view up would look as if the new setting did nothing.
      if (!QUIET.has(res.error)) remove();
      store.set({ computeStatus: QUIET.has(res.error) ? 'idle' : res.error });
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

  // A hairline box on the map shows where the pinned area is.
  let outlineFor = '';
  const drawOutline = (d: Pin) => {
    const k = pinKey(d);
    if (k === outlineFor) return;
    outlineFor = k;
    whenStyleReady(map, () => {
      if (map.getLayer(OUTLINE)) map.removeLayer(OUTLINE);
      if (map.getSource(OUTLINE)) map.removeSource(OUTLINE);
      if (!d) return;
      const [w, s, e, n] = detailBounds(d.lng, d.lat, d.radiusM);
      map.addSource(OUTLINE, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] } } });
      map.addLayer({ id: OUTLINE, type: 'line', source: OUTLINE, paint: { 'line-color': '#D9E8FF', 'line-width': 1, 'line-opacity': 0.8, 'line-dasharray': [3, 2] } });
    });
  };

  const onState = (s: AppState) => {
    const p = paramsOf(s);
    drawOutline(s.detailArea);
    const next = computes(p, s.detailArea) ? `${paramKey(p)}|${pinKey(s.detailArea)}|${s.computeRetry}` : '';
    // A scan replaced the worker while a view was computing: try again on its grid.
    const rescan = cancelled && s.candidates !== lastCandidates;
    lastCandidates = s.candidates;
    if (next === key && !rescan) return;
    key = next;
    if (!next) {
      seq++;
      if (timer) { clearTimeout(timer); timer = null; }
      remove();
      if (s.computeStatus !== 'idle' || s.computeClipped) store.set({ computeStatus: 'idle', computeClipped: false });
      return;
    }
    schedule();
  };

  // A pinned area stays put while the map moves; otherwise the view follows the map.
  map.on('moveend', () => { if (key && !store.get().detailArea) schedule(); });
  store.subscribe(onState);
  onState(store.get());
}
