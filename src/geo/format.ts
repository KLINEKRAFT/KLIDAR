import type { CoordFormat } from '../state/prefs';
import { toUtm, utmZone } from './utm';

const BANDS = 'CDEFGHJKLMNPQRSTUVWX';

function dms(v: number): string {
  const a = Math.abs(v);
  let d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 600) / 10;
  if (s >= 60) { s = 0; m += 1; }
  if (m >= 60) { m = 0; d += 1; }
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(1).padStart(4, '0')}"`;
}

/** One coordinate pair in the format chosen in Settings. */
export function formatCoord(lat: number, lng: number, fmt: CoordFormat, places = 5): string {
  const ns = lat >= 0 ? 'N' : 'S', ew = lng >= 0 ? 'E' : 'W';
  if (fmt === 'dms') return `${dms(lat)} ${ns}  ${dms(lng)} ${ew}`;
  if (fmt === 'utm') {
    const zone = utmZone(lng);
    const [x, y] = toUtm(lng, lat, zone);
    const band = BANDS[Math.min(19, Math.max(0, Math.floor((lat + 80) / 8)))];
    return `${zone}${band} ${Math.round(x)} E ${Math.round(y)} N`;
  }
  return `${Math.abs(lat).toFixed(places)} ${ns}  ${Math.abs(lng).toFixed(places)} ${ew}`;
}
