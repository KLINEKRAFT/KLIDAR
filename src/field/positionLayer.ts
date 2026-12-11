import type maplibregl from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { AppState, Store } from '../state/store';
import { el } from '../ui/dom';
import { whenStyleReady } from '../map/ready';

const SRC = 'gps-accuracy';
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

/** A circle of the GPS accuracy radius around the fix. */
export function accuracyRing(fix: { lat: number; lng: number; accuracy: number }): FeatureCollection {
  const dLat = fix.accuracy / 111195, dLng = dLat / Math.cos((fix.lat * Math.PI) / 180);
  const ring: number[][] = [];
  for (let k = 0; k <= 48; k++) {
    const a = (k / 48) * 2 * Math.PI;
    ring.push([fix.lng + dLng * Math.sin(a), fix.lat + dLat * Math.cos(a)]);
  }
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] };
}

/** The blue-free position dot: a filled square with a heading wedge when the compass is known. */
export function positionMarker(): { node: HTMLElement; update: (heading: number | null) => void } {
  const node = el('div', { className: 'gps-mark', attrs: { 'aria-label': 'Your position', role: 'img' } }, el('i', { className: 'gps-cone' }), el('i', { className: 'gps-dot' }));
  return {
    node,
    update: (h) => {
      node.classList.toggle('no-heading', h === null);
      if (h !== null) node.style.setProperty('--heading', `${Math.round(h)}deg`);
    },
  };
}

/** Your position on the map while location is on. Flies there on the first fix. */
export function mountPositionLayer(map: maplibregl.Map, store: Store<AppState>, Marker: typeof maplibregl.Marker): void {
  const mark = positionMarker();
  let marker: maplibregl.Marker | null = null;
  let centred = false;
  let last: unknown = null;
  const setRing = (fc: FeatureCollection) => whenStyleReady(map, () => {
    if (!map.getSource(SRC)) {
      map.addSource(SRC, { type: 'geojson', data: EMPTY });
      map.addLayer({ id: SRC, type: 'fill', source: SRC, paint: { 'fill-color': '#D9E8FF', 'fill-opacity': 0.12, 'fill-outline-color': '#D9E8FF' } });
    }
    (map.getSource(SRC) as maplibregl.GeoJSONSource).setData(fc);
  });
  store.subscribe((s) => {
    if (s.gps === last) return;
    last = s.gps;
    const fix = s.gps.on ? s.gps.fix : null;
    if (!fix) {
      marker?.remove(); marker = null;
      if (!s.gps.on) centred = false;
      setRing(EMPTY);
      return;
    }
    mark.update(s.gps.heading);
    if (!marker) marker = new Marker({ element: mark.node }).setLngLat([fix.lng, fix.lat]).addTo(map);
    else marker.setLngLat([fix.lng, fix.lat]);
    setRing(accuracyRing(fix));
    if (!centred) {
      centred = true;
      map.flyTo({ center: [fix.lng, fix.lat], zoom: Math.max(map.getZoom(), 16), speed: 2.4 });
    }
  });
}
