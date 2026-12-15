import maplibregl from 'maplibre-gl';

/** The desktop extras on the map: both scale bars, and the keyboard handed to the app's own shortcuts so the two do not both act. */
export function addDesktopChrome(map: Pick<maplibregl.Map, 'addControl' | 'keyboard'>): void {
  for (const c of scaleControls()) map.addControl(c, 'bottom-right');
  map.keyboard.disable();
}

/** The scale bars: one in metres, one in feet and miles. Shown on a wide screen only (CSS). */
export function scaleControls(): maplibregl.ScaleControl[] {
  return [
    new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }),
    new maplibregl.ScaleControl({ maxWidth: 120, unit: 'imperial' }),
  ];
}
