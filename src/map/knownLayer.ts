import { tabOnlyInView, type Placed } from './markerReach';
import type maplibregl from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { AppState, Store } from '../state/store';
import { EXACT_M, type KnownSite } from '../data/knownSites';
import { el } from '../ui/dom';
import { createLongPress } from './longPress';
import { whenStyleReady } from './ready';
import { openPressMenu } from '../ui/pressSheet';

/** Circles showing how far off coarse site coordinates may be. */
export function knownFeatures(sites: KnownSite[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: sites.filter((s) => s.precision_m > EXACT_M).map((s) => {
      const ring: number[][] = [];
      const dLat = s.precision_m / 111000, dLng = dLat / Math.cos((s.lat * Math.PI) / 180);
      for (let k = 0; k <= 48; k++) {
        const a = (k / 48) * 2 * Math.PI;
        ring.push([s.lng + dLng * Math.cos(a), s.lat + dLat * Math.sin(a)]);
      }
      return { type: 'Feature', properties: { id: s.id }, geometry: { type: 'Polygon', coordinates: [ring] } };
    }),
  };
}

/** Hollow diamond marker for a known site. */
export function siteMarker(s: KnownSite): HTMLElement {
  return el('button', { className: `site-mark${s.precision_m > EXACT_M ? ' coarse' : ''}`, attrs: { 'aria-label': `Known site: ${s.name}` } },
    el('i'), el('span', { className: 'mono site-tag', text: s.name }));
}

/** Known-site markers and circles, plus the long-press menu (pin a detail area, add a site). */
export function mountKnownLayer(map: maplibregl.Map, store: Store<AppState>, Marker: typeof maplibregl.Marker): void {
  let markers: maplibregl.Marker[] = [];
  let placed: Placed[] = [];
  const reach = tabOnlyInView(map, () => placed);
  let lastSites: KnownSite[] | null = null, lastShow: boolean | null = null;
  const ensure = () => {
    if (map.getSource('known-circles')) return;
    map.addSource('known-circles', { type: 'geojson', data: knownFeatures([]) });
    map.addLayer({ id: 'known-circles', type: 'line', source: 'known-circles', paint: { 'line-color': '#9AA3AD', 'line-width': 1, 'line-dasharray': [2, 2] } });
  };
  const render = (s: AppState) => {
    if (s.knownSites === lastSites && s.showKnown === lastShow) return;
    lastSites = s.knownSites; lastShow = s.showKnown;
    markers.forEach((m) => m.remove());
    const shown = s.showKnown ? s.knownSites : [];
    placed = [];
    markers = shown.map((site) => {
      const node = siteMarker(site);
      placed.push({ node, at: [site.lng, site.lat] });
      node.addEventListener('click', () => store.set({ siteDraft: { ...site }, sheet: 'site' }));
      return new Marker({ element: node }).setLngLat([site.lng, site.lat]).addTo(map);
    });
    reach();
    const apply = () => { ensure(); (map.getSource('known-circles') as maplibregl.GeoJSONSource).setData(knownFeatures(shown)); };
    whenStyleReady(map, apply);
  };
  store.subscribe(render);
  render(store.get());

  // A long-press opens the press menu: pin a detail area there, or add a known site.
  const open = (at: { lat: number; lng: number }) => openPressMenu(store, at);
  const lp = createLongPress(open);
  map.on('touchstart', (e) => { if (e.points.length === 1) lp.start(e.point, e.lngLat); else lp.end(); });
  map.on('touchmove', (e) => lp.move(e.point));
  map.on('touchend', lp.end);
  map.on('touchcancel', lp.end);
  map.on('dragstart', lp.end);
  map.on('contextmenu', (e) => open(e.lngLat));
}
