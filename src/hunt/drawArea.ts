import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { el, tapTarget } from '../ui/dom';
import { frame } from '../ui/aug';
import { showToast } from '../ui/toast';
import { whenStyleReady } from '../map/ready';
import { SENSITIVITY } from '../state/prefs';
import { createHuntsService, estimateHours, type HuntsService } from './service';
import { areaKm2, huntTiles, MAX_AREA_KM2, type Ring } from './tiles';

const SRC = 'hunt-draw';
const ACCENT = '#D9E8FF';

function features(s: AppState): GeoJSON.FeatureCollection {
  const out: GeoJSON.Feature[] = [];
  const pts = s.huntDraw?.points ?? null;
  if (pts) {
    if (pts.length >= 3) out.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]]] } });
    else if (pts.length === 2) out.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
    for (const p of pts) out.push({ type: 'Feature', properties: { corner: true }, geometry: { type: 'Point', coordinates: p } });
  } else if (s.huntArea) {
    out.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [s.huntArea] } });
  }
  return { type: 'FeatureCollection', features: out };
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Outline a hunt area on the map: tap corners (or take the map view), name it and start.
 * Also outlines the hunt whose review queue is on the map.
 */
export function mountHuntDraw(root: HTMLElement, map: maplibregl.Map, store: Store<AppState>, svc: HuntsService = createHuntsService()): void {
  const host = el('div');
  root.append(host);
  let panel: { node: HTMLElement; update: (s: AppState) => void } | null = null;
  let lastData = '';

  let lastDraw: AppState['huntDraw'] | undefined;
  let lastArea: AppState['huntArea'] | undefined;
  const draw = (s: AppState) => {
    // Only the outline being drawn and the hunt area feed this layer.
    if (s.huntDraw === lastDraw && s.huntArea === lastArea) return;
    lastDraw = s.huntDraw; lastArea = s.huntArea;
    const data = features(s);
    const key = JSON.stringify(data);
    if (key === lastData) return;
    lastData = key;
    whenStyleReady(map, () => {
      const src = map.getSource(SRC) as maplibregl.GeoJSONSource | undefined;
      if (src) { src.setData(data); return; }
      map.addSource(SRC, { type: 'geojson', data });
      map.addLayer({ id: 'hunt-draw-fill', type: 'fill', source: SRC, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ACCENT, 'fill-opacity': 0.08 } });
      map.addLayer({ id: 'hunt-draw-line', type: 'line', source: SRC, filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': ACCENT, 'line-width': 1.5, 'line-dasharray': [3, 2] } });
      map.addLayer({ id: 'hunt-draw-pts', type: 'circle', source: SRC, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#0B0F14', 'circle-stroke-color': ACCENT, 'circle-stroke-width': 1.5 } });
    });
  };

  const setPoints = (points: [number, number][]) => store.set({ huntDraw: { points } });

  const build = () => {
    const stats = el('p', { className: 'mono hint draw-stats' });
    const name = el('input', { className: 'field', attrs: { name: 'hunt-name', 'aria-label': 'Hunt name', maxlength: '80', autocomplete: 'off', value: `Hunt ${today()}` } });
    const undo = tapTarget(el('button', { className: 'outline cap', text: 'Undo' }));
    undo.addEventListener('click', () => setPoints((store.get().huntDraw?.points ?? []).slice(0, -1)));
    const view = tapTarget(el('button', { className: 'outline cap', text: 'Map view' }));
    view.addEventListener('click', () => {
      const b = map.getBounds();
      setPoints([[b.getWest(), b.getSouth()], [b.getEast(), b.getSouth()], [b.getEast(), b.getNorth()], [b.getWest(), b.getNorth()]]);
    });
    const cancel = tapTarget(el('button', { className: 'outline cap', text: 'Cancel' }));
    cancel.addEventListener('click', () => store.set({ huntDraw: null }));
    const start = tapTarget(el('button', { className: 'accent cap', text: 'Start hunt' })) as HTMLButtonElement;
    let busy = false;
    start.addEventListener('click', async () => {
      const pts = store.get().huntDraw?.points ?? [];
      if (busy || start.disabled) return;
      busy = true; start.disabled = true;
      const r = await svc.create(name.value, pts, SENSITIVITY[store.get().sensitivity]);
      busy = false;
      if ('error' in r) {
        showToast(r.error === 'signed-out' ? 'Sign in from Settings to run hunts' : r.error === 'offline' ? "Can't reach your hunts right now" : r.error);
        update(store.get());
        return;
      }
      showToast('Hunt queued');
      store.set({ huntDraw: null, page: { name: 'hunts' }, huntId: r.data.id });
    });
    const node = frame(el('div', { className: 'panel draw-panel', attrs: { role: 'dialog', 'aria-label': 'New hunt' } },
      el('div', { className: 'acct-row hunt-head' }, el('span', { className: 'cap', text: 'New hunt' }), cancel),
      el('p', { className: 'hint', text: 'Tap the map to outline the area, or take the map view. Results are possible mounds for desk review only.' }),
      stats, name,
      el('div', { className: 'hunt-acts' }, undo, view, start)));
    const update = (s: AppState) => {
      const pts = (s.huntDraw?.points ?? []) as Ring;
      const km2 = areaKm2(pts);
      const tiles = pts.length >= 3 && km2 <= MAX_AREA_KM2 ? huntTiles(pts).length : 0;
      const tooBig = km2 > MAX_AREA_KM2;
      stats.textContent = pts.length < 3 ? `${pts.length} corners · tap at least 3`
        : tooBig ? `${Math.round(km2)} km2 · too big, ${MAX_AREA_KM2} km2 at most`
        : `${Math.round(km2)} km2 · ${tiles} tiles · about ${Math.max(0.1, Math.round(estimateHours(tiles) * 10) / 10)} h of server scanning`;
      stats.classList.toggle('warn', tooBig);
      (undo as HTMLButtonElement).disabled = !pts.length;
      start.disabled = busy || pts.length < 3 || tooBig || !tiles;
    };
    return { node, update };
  };

  map.on('click', (e: maplibregl.MapMouseEvent) => {
    const d = store.get().huntDraw;
    if (!d) return;
    setPoints([...d.points, [e.lngLat.lng, e.lngLat.lat]]);
  });

  const render = (s: AppState) => {
    // The outline belongs to a hunt's queue; a new scan replaces the queue, so the outline goes too.
    if (s.huntArea && !s.candidates.some((c) => c.id.startsWith('H-'))) { store.set({ huntArea: null }); return; }
    draw(s);
    document.body.classList.toggle('hunt-drawing', !!s.huntDraw);
    if (!s.huntDraw) { if (panel) { host.replaceChildren(); panel = null; } return; }
    if (!panel) { panel = build(); host.replaceChildren(panel.node); }
    panel.update(s);
  };
  store.subscribe(render);
  render(store.get());
}
