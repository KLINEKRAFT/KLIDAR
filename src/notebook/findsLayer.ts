import { tabOnlyInView, type Placed } from '../map/markerReach';
import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { el } from '../ui/dom';
import { findNumber, type Find } from './types';

export function findMarker(f: Find): HTMLElement {
  const n = findNumber(f);
  return el('button', { className: `find-mark${f.status === 'ruled_out' ? ' ruled-out' : ''}`, attrs: { 'aria-label': `Saved find ${n}, score ${f.score}` } },
    el('i'), el('span', { className: 'mono find-tag', text: n }));
}

/** Saved finds on the map; tapping one opens it. */
export function mountFindsLayer(map: maplibregl.Map, store: Store<AppState>, Marker: typeof maplibregl.Marker): void {
  let markers: maplibregl.Marker[] = [];
  let last: unknown = null, lastShow: boolean | null = null;
  let placed: Placed[] = [];
  const reach = tabOnlyInView(map, () => placed);
  const render = (s: AppState) => {
    if (s.finds === last && s.showFinds === lastShow) return;
    last = s.finds; lastShow = s.showFinds;
    markers.forEach((m) => m.remove());
    placed = [];
    markers = (s.showFinds ? s.finds : []).map((f) => {
      const node = findMarker(f);
      placed.push({ node, at: [f.lng, f.lat] });
      node.addEventListener('click', () => store.set({ findId: f.id, sheet: 'find' }));
      return new Marker({ element: node }).setLngLat([f.lng, f.lat]).addTo(map);
    });
    reach();
  };
  store.subscribe(render);
  render(store.get());
}
