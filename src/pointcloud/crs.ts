// A file's coordinate system from the WKT in its header. Used as given: no list of supported zones, and no
// guessing. Anything that does not parse, is geographic, or lands off the globe is refused (null).
import proj4 from 'proj4';

export interface Crs {
  toLngLat(x: number, y: number): [number, number];
  fromLngLat(lng: number, lat: number): [number, number];
  /** Metres per file unit (1 for metres, 0.3048006 for US survey feet). */
  unitM: number;
}

const sane = (p: number[]) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

/** `sample` is a point in file units (the header centre) that must project to a real position. */
export function crsFromWkt(wkt: string | null, sample: [number, number]): Crs | null {
  if (!wkt || !wkt.trim()) return null;
  try {
    const proj = proj4.Proj(wkt) as unknown as { projName?: string; to_meter?: number };
    if (!proj.projName || proj.projName === 'longlat' || proj.projName === 'identity') return null;
    const unitM = typeof proj.to_meter === 'number' && proj.to_meter > 0 ? proj.to_meter : 1;
    const t = proj4(wkt, 'EPSG:4326');
    const toLngLat = (x: number, y: number): [number, number] => {
      const p = t.forward([x, y]);
      return [p[0], p[1]];
    };
    const fromLngLat = (lng: number, lat: number): [number, number] => {
      const p = t.inverse([lng, lat]);
      return [p[0], p[1]];
    };
    if (!sane(toLngLat(sample[0], sample[1]))) return null;
    return { toLngLat, fromLngLat, unitM };
  } catch {
    return null;
  }
}
