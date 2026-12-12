import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { DETAIL_RADII, detailBounds } from '../scan/detailArea';
import { whenStyleReady } from '../map/ready';
import { el, tapTarget } from './dom';
import { mountSheet, segment } from './sheet';

const radiusLabel = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
const PREVIEW = 'press-preview';

/** Open the press menu for a point on the map (a long-press, or a right-click on a computer). */
export function openPressMenu(store: Store<AppState>, at: { lng: number; lat: number }): void {
  store.set({ pressAt: { lng: at.lng, lat: at.lat }, sheet: 'press' });
}

/** Metres per CSS pixel at a latitude and zoom (512 px tiles, as MapLibre draws them). */
const mpp = (lat: number, z: number) => (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

/**
 * The camera that shows a pressed point's preview box whole, midway between the top bar
 * and the menu sheet. It zooms out when the box would not fit and never zooms in.
 */
export function pressCamera(
  at: { lng: number; lat: number }, radiusM: number, zoom: number,
  view: { w: number; h: number; top: number; bottom: number },
): { center: { lng: number; lat: number }; zoom: number } {
  const side = radiusM * 2;
  const fit = (px: number) => Math.log2((mpp(at.lat, 0) * Math.max(px, 40)) / side);
  const z = Math.min(zoom, fit(view.w - 32), fit(view.h - view.top - view.bottom));
  const world = 512 * 2 ** z;
  const phi = (at.lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / Math.PI) / 2) * world;
  const midY = (view.top + view.h - view.bottom) / 2;
  const cy = y + (view.h / 2 - midY);
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * cy) / world))) * 180) / Math.PI;
  return { center: { lng: at.lng, lat }, zoom: z };
}

/**
 * A short menu for a pressed point: pin a detail area there at a chosen radius,
 * or add a known site. It sits low so the map and the preview box stay in sight.
 * `fit` zooms the map to a newly pinned box.
 */
export function mountPressSheet(root: HTMLElement, store: Store<AppState>, fit: (bounds: [number, number, number, number]) => void = () => {}): void {
  // Closing the menu forgets the point, so the preview goes with it.
  store.subscribe((s) => { if (s.sheet !== 'press' && s.pressAt) store.set({ pressAt: null }); });

  mountSheet(root, store, 'press', (body) => {
    const where = el('div', { className: 'mono hint press-where' });
    const radius = segment<number>(DETAIL_RADII.map((m) => ({ label: radiusLabel(m), value: m })), (m) => store.set({ detailRadius: m }));
    const pin = tapTarget(el('button', { className: 'accent cap press-btn', text: 'Pin detail area here' }));
    pin.addEventListener('click', () => {
      const s = store.get();
      if (!s.pressAt) return;
      const { lng, lat } = s.pressAt;
      store.set({ detailArea: { lng, lat, radiusM: s.detailRadius }, sheet: 'none' });
      fit(detailBounds(lng, lat, s.detailRadius));
    });
    const site = tapTarget(el('button', { className: 'outline cap press-btn', text: 'Add known site here' }));
    site.addEventListener('click', () => {
      const at = store.get().pressAt;
      if (!at) return;
      store.set({ siteDraft: { lat: at.lat, lng: at.lng }, sheet: 'site' });
    });
    const clear = tapTarget(el('button', { className: 'outline cap press-btn', text: 'Clear pin' }));
    clear.addEventListener('click', () => store.set({ detailArea: null, sheet: 'none' }));
    const hint = el('p', { className: 'hint' });

    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'This spot' }), where),
      el('div', { className: 'cap sec', text: 'Detail area · each way' }), radius.node,
      el('div', { className: 'press-actions' }, pin, site, clear),
      hint,
    );

    return (s) => {
      const at = s.pressAt;
      where.textContent = at ? `${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}` : '';
      radius.set(s.detailRadius);
      pin.textContent = s.detailArea ? 'Move pin here' : 'Pin detail area here';
      clear.toggleAttribute('hidden', !s.detailArea);
      hint.textContent = `The dashed box shows the area. Every view but slope is drawn there from the 1 m lidar at ${s.detailRadius * 2 <= 1100 ? 'half-metre' : '1 m'} pixels, and it stays put while you pan.`;
    };
  });
}

/** While the press menu is open, a dashed box on the map shows what the chosen radius would pin. */
export function mountPressPreview(map: maplibregl.Map, store: Store<AppState>): void {
  let drawn = '';
  const frame = (at: { lng: number; lat: number }, radiusM: number) => {
    const c = map.getContainer();
    const sheet = document.querySelector('.sheet[data-sheet="press"]')?.getBoundingClientRect().height || 360;
    const cam = pressCamera(at, radiusM, map.getZoom(), { w: c.clientWidth, h: c.clientHeight, top: 110, bottom: sheet + 16 });
    map.easeTo({ center: [cam.center.lng, cam.center.lat], zoom: cam.zoom, duration: 350 });
  };
  const draw = (s: AppState) => {
    const at = s.sheet === 'press' ? s.pressAt : null;
    const k = at ? `${at.lng},${at.lat},${s.detailRadius}` : '';
    if (k === drawn) return;
    drawn = k;
    if (at) frame(at, s.detailRadius);
    whenStyleReady(map, () => {
      if (!at) {
        if (map.getLayer(PREVIEW)) map.removeLayer(PREVIEW);
        if (map.getSource(PREVIEW)) map.removeSource(PREVIEW);
        return;
      }
      const [w, so, e, n] = detailBounds(at.lng, at.lat, s.detailRadius);
      const data = {
        type: 'FeatureCollection' as const,
        features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: [[w, so], [e, so], [e, n], [w, n], [w, so]] } }],
      };
      const src = map.getSource(PREVIEW) as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(data);
      else map.addSource(PREVIEW, { type: 'geojson', data });
      if (!map.getLayer(PREVIEW)) map.addLayer({ id: PREVIEW, type: 'line', source: PREVIEW, paint: { 'line-color': '#D9E8FF', 'line-width': 1.5, 'line-dasharray': [2, 2] } });
    });
  };
  store.subscribe(draw);
  draw(store.get());
}
