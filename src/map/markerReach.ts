import type maplibregl from 'maplibre-gl';

export interface Placed { node: HTMLElement; at: [number, number] }

/**
 * Keep Tab on the markers inside the view. A marker off screen stays on the map and can be
 * tapped once panned to, but the keyboard does not stop on it. Returns a function to call
 * after the markers change; the map's own moves are followed here.
 */
export function tabOnlyInView(map: maplibregl.Map, placed: () => Placed[]): () => void {
  const reach = () => {
    const view = map.getBounds?.();
    if (!view) return;
    for (const m of placed()) m.node.tabIndex = view.contains(m.at) ? 0 : -1;
  };
  map.on?.('moveend', reach);
  return reach;
}
