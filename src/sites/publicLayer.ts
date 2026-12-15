import { tabOnlyInView, type Placed } from '../map/markerReach';
import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { hasParkRow, type KnownSite } from '../data/knownSites';
import type { SiteProfile } from './types';
import type { Registry } from './registry';
import { el } from '../ui/dom';

/**
 * Public reference sites to draw: those not already on Colin's known-sites list. A park is left out when a
 * known site carries its id, or its id with a mound suffix (US-001:craig): the mound pins then stand for it.
 */
export function publicSites(sites: SiteProfile[], known: KnownSite[]): SiteProfile[] {
  const mine = new Set(known.map((k) => k.ext_id).filter(Boolean));
  return sites.filter((s) => s.marker && !mine.has(s.id) && !hasParkRow(known, s.id));
}

export function publicMarker(s: SiteProfile): HTMLElement {
  return el('button', { className: 'pub-mark', attrs: { 'aria-label': `${s.name}, generalized location. Open profile` } },
    el('i'), el('span', { className: 'pub-tag', text: s.name }));
}

/** Generalized public-site markers; tapping one opens its profile. */
export function mountPublicLayer(map: maplibregl.Map, store: Store<AppState>, Marker: typeof maplibregl.Marker, load: () => Promise<Registry>): void {
  let markers: maplibregl.Marker[] = [];
  let last = '';
  let placed: Placed[] = [];
  const reach = tabOnlyInView(map, () => placed);
  const render = async (s: AppState) => {
    const key = `${s.showPublic}|${s.knownSites.map((k) => k.ext_id ?? '').join()}`;
    if (key === last) return;
    last = key;
    markers.forEach((m) => m.remove());
    markers = [];
    placed = [];
    if (!s.showPublic) return;
    const reg = await load();
    if (key !== last) return;
    markers = publicSites(reg.sites, s.knownSites).map((site) => {
      const node = publicMarker(site);
      placed.push({ node, at: site.marker! });
      node.addEventListener('click', () => store.set({ page: { name: 'site', slug: site.slug } }));
      return new Marker({ element: node }).setLngLat(site.marker!).addTo(map);
    });
    reach();
  };
  store.subscribe((s) => void render(s));
  void render(store.get());
}
