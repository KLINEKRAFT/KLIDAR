import type maplibregl from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';
import type { AppState, Store, WellsState } from '../state/store';
import { fetchWells, inOklahoma, type Well } from '../scan/wells';
import { showToast } from '../ui/toast';
import { whenStyleReady } from './ready';

const SRC = 'wells';
/** Below this zoom a view holds too many wells to ask for. */
export const WELLS_MIN_ZOOM = 12;

export function wellFeatures(wells: Well[]): FeatureCollection<Point, { label: string; name: string }> {
  return {
    type: 'FeatureCollection',
    features: wells.map((w) => ({ type: 'Feature', properties: { label: w.label, name: w.name }, geometry: { type: 'Point', coordinates: [w.lng, w.lat] } })),
  };
}

/**
 * State oil and gas well records for the area on screen. Looks up only while the
 * layer is on and zoomed in, sends only the view's box, and keeps the answer in memory.
 */
export function mountWellsLayer(
  map: maplibregl.Map,
  store: Store<AppState>,
  lookup: (b: [number, number, number, number]) => Promise<Well[]> = (b) => fetchWells(b),
  debounceMs = 500,
): void {
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wasOn = false;
  const set = (p: Partial<WellsState>) => store.set({ wells: { ...store.get().wells, ...p } });

  const remove = () => {
    if (map.getLayer(SRC)) map.removeLayer(SRC);
    if (map.getSource(SRC)) map.removeSource(SRC);
  };

  const draw = (wells: Well[]) => whenStyleReady(map, () => {
    if (!store.get().wells.on) return;
    const data = wellFeatures(wells);
    const src = map.getSource(SRC) as maplibregl.GeoJSONSource | undefined;
    if (src) { src.setData(data); return; }
    // Credited in the Layers sheet; a long map credit would wrap under the search bar.
    map.addSource(SRC, { type: 'geojson', data });
    map.addLayer({
      id: SRC, type: 'circle', source: SRC,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 5], 'circle-color': '#0B0F14', 'circle-stroke-color': '#E0B25C', 'circle-stroke-width': 1.5 },
    });
  });

  const look = async () => {
    const mine = ++seq;
    const b = map.getBounds();
    const box: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    if (map.getZoom() < WELLS_MIN_ZOOM || !inOklahoma(box)) {
      whenStyleReady(map, remove);
      set({ status: map.getZoom() < WELLS_MIN_ZOOM ? 'zoom' : 'outside', count: 0 });
      return;
    }
    set({ status: 'loading' });
    const wells = await lookup(box);
    if (mine !== seq || !store.get().wells.on) return;
    draw(wells);
    set({ status: 'ready', count: wells.length });
  };

  const schedule = () => {
    clearTimeout(timer);
    if (debounceMs === 0) void look();
    else timer = setTimeout(() => void look(), debounceMs);
  };

  map.on('moveend', () => { if (store.get().wells.on) schedule(); });
  map.on('click', SRC, (e: maplibregl.MapLayerMouseEvent) => {
    const p = e.features?.[0]?.properties as { label?: string; name?: string } | undefined;
    // While a line or an outline is being drawn, taps belong to the drawing.
    if (!p || store.get().profile || store.get().huntDraw) return;
    showToast(`State well record: ${p.label ?? 'Well'}${p.name ? ` (${p.name})` : ''}`);
  });
  store.subscribe((s) => {
    if (s.wells.on === wasOn) return;
    wasOn = s.wells.on;
    if (wasOn) { void look(); return; }
    seq++;
    clearTimeout(timer);
    whenStyleReady(map, remove);
    if (s.wells.status !== 'idle' || s.wells.count) store.set({ wells: { on: false, status: 'idle', count: 0 } });
  });
}
