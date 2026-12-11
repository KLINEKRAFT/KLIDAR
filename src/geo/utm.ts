import proj4 from 'proj4';

const def = (zone: number) => `+proj=utm +zone=${zone} +datum=NAD83 +units=m +no_defs`;

export const utmZone = (lng: number): number => Math.min(60, Math.max(1, Math.floor((lng + 180) / 6) + 1));

export function toUtm(lng: number, lat: number, zone: number): [number, number] {
  const [x, y] = proj4('EPSG:4326', def(zone), [lng, lat]);
  return [x, y];
}

export function fromUtm(x: number, y: number, zone: number): [number, number] {
  const [lng, lat] = proj4(def(zone), 'EPSG:4326', [x, y]);
  return [lng, lat];
}
