import maplibregl from 'maplibre-gl';

/** The scale bars: one in metres, one in feet and miles. Shown on a wide screen only (CSS). */
export function scaleControls(): maplibregl.ScaleControl[] {
  return [
    new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }),
    new maplibregl.ScaleControl({ maxWidth: 120, unit: 'imperial' }),
  ];
}
