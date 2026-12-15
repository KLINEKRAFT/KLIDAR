import type maplibregl from 'maplibre-gl';

type Controlled = Pick<maplibregl.Map, 'getZoom' | 'zoomTo' | 'panBy'>;

/**
 * Window events that drive the map from outside it (the zoom buttons and the keyboard):
 * `klidar:zoom` carries +1 or -1, `klidar:pan` carries { dx, dy } in pixels. Returns a function that stops listening.
 */
export function mountMapControls(map: Controlled, win: Window = window): () => void {
  const zoom = (e: Event) => {
    const d = (e as CustomEvent<unknown>).detail;
    if (typeof d !== 'number' || !Number.isFinite(d)) return;
    map.zoomTo(map.getZoom() + d, { duration: 200 });
  };
  const pan = (e: Event) => {
    const d = (e as CustomEvent<{ dx?: unknown; dy?: unknown } | null>).detail;
    if (!d || typeof d.dx !== 'number' || typeof d.dy !== 'number' || !Number.isFinite(d.dx) || !Number.isFinite(d.dy)) return;
    map.panBy([d.dx, d.dy], { duration: 150 });
  };
  win.addEventListener('klidar:zoom', zoom);
  win.addEventListener('klidar:pan', pan);
  return () => { win.removeEventListener('klidar:zoom', zoom); win.removeEventListener('klidar:pan', pan); };
}
