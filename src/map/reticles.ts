import type maplibregl from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { AppState, Candidate, Store } from '../state/store';
import { el } from '../ui/dom';
import { whenStyleReady } from './ready';

/** Corner-bracket reticle with its `C-01 · 82` tag. */
export function reticleElement(c: Candidate, store?: Store<AppState>, index = 0): HTMLElement {
  const r = el('button', { className: `reticle${c.recorded ? ' recorded' : ''}`, attrs: { 'aria-label': `Candidate ${c.id}, score ${c.score}` } },
    el('i', { className: 'tl' }), el('i', { className: 'tr' }), el('i', { className: 'bl' }), el('i', { className: 'br' }),
    el('span', { className: 'mono reticle-tag', text: c.recorded ? `${c.id} · recorded` : `${c.id} · ${c.score}` }));
  // Tapping a reticle opens candidate detail; the carousel moves to the same candidate without opening.
  if (store) r.addEventListener('click', () => store.set({ dock: { ...store.get().dock, index }, candidateId: c.id, sheet: 'candidate' }));
  return r;
}

/** Candidate footprints as GeoJSON polygons. */
export function outlineFeatures(cands: Candidate[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: cands.filter((c) => c.outline.length >= 3).map((c) => ({
      type: 'Feature',
      properties: { id: c.id, recorded: c.recorded },
      geometry: { type: 'Polygon', coordinates: [[...c.outline, c.outline[0]]] },
    })),
  };
}

/** Draw candidates on the map and keep them in step with the store. */
export function mountReticles(map: maplibregl.Map, store: Store<AppState>, Marker: typeof maplibregl.Marker): void {
  let markers: maplibregl.Marker[] = [];
  let last: Candidate[] | null = null;
  const ensureLayer = () => {
    if (map.getSource('cand-outlines')) return;
    map.addSource('cand-outlines', { type: 'geojson', data: outlineFeatures([]) });
    map.addLayer({ id: 'cand-outlines', type: 'line', source: 'cand-outlines',
      paint: { 'line-color': getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#D9E8FF', 'line-width': 1.5, 'line-opacity': ['case', ['get', 'recorded'], 0.35, 0.8] } });
  };
  const render = (s: AppState) => {
    if (s.candidates === last) return;
    last = s.candidates;
    markers.forEach((m) => m.remove());
    markers = s.candidates.map((c, i) => {
      const node = reticleElement(c, store, i);
      return new Marker({ element: node }).setLngLat([c.lng, c.lat]).addTo(map);
    });
    const apply = () => { ensureLayer(); (map.getSource('cand-outlines') as maplibregl.GeoJSONSource).setData(outlineFeatures(s.candidates)); };
    whenStyleReady(map, apply);
  };
  store.subscribe(render);
  render(store.get());
}
