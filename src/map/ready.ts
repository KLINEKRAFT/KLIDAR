import type maplibregl from 'maplibre-gl';

/**
 * Run fn once the map's style can take sources and layers. `isStyleLoaded()`
 * is also false whenever tiles are still loading, long after the one 'load'
 * event has fired, so it cannot be used on its own: a change made while tiles
 * load would wait for an event that never comes.
 */
export function whenStyleReady(map: maplibregl.Map, fn: () => void): void {
  const style = (map as unknown as { style?: { _loaded?: boolean } }).style;
  if (style?._loaded || map.isStyleLoaded()) fn();
  else map.once('load', fn);
}
