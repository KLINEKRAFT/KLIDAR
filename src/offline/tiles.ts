// Web Mercator tile maths for saving map areas offline.

/** Most tiles saved for one area (about 60 to 100 MB of hillshade). */
export const MAX_TILES = 2000;
export const MAX_ZOOM = 17;


// Same arithmetic as @mapbox/whoots-js getTileBBox, which MapLibre uses for {bbox-epsg-3857}:
// the string must match exactly or the saved tile is never found.
function merc(px: number, py: number, z: number): [number, number] {
  const res = (2 * Math.PI * 6378137 / 256) / Math.pow(2, z);
  return [px * res - 2 * Math.PI * 6378137 / 2.0, py * res - 2 * Math.PI * 6378137 / 2.0];
}

export function tileBBox(x: number, y: number, z: number): string {
  const yy = Math.pow(2, z) - y - 1;
  const min = merc(x * 256, yy * 256, z), max = merc((x + 1) * 256, (yy + 1) * 256, z);
  return min[0] + ',' + min[1] + ',' + max[0] + ',' + max[1];
}

export const tileUrl = (template: string, x: number, y: number, z: number) => template.replace(/{bbox-epsg-3857}/g, tileBBox(x, y, z));

export interface Tile { x: number; y: number; z: number }

const tx = (lng: number, z: number) => Math.floor(((lng + 180) / 360) * 2 ** z);
const ty = (lat: number, z: number) => {
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z);
};

export function tilesIn(b: [number, number, number, number], z: number): Tile[] {
  const out: Tile[] = [];
  const max = 2 ** z - 1;
  const x0 = Math.max(0, tx(b[0], z)), x1 = Math.min(max, tx(b[2], z));
  const y0 = Math.max(0, ty(b[3], z)), y1 = Math.min(max, ty(b[1], z));
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ x, y, z });
  return out;
}

const countIn = (b: [number, number, number, number], z: number) => {
  const max = 2 ** z - 1;
  return (Math.min(max, tx(b[2], z)) - Math.max(0, tx(b[0], z)) + 1) * (Math.min(max, ty(b[1], z)) - Math.max(0, ty(b[3], z)) + 1);
};

/** Zooms to save for a box seen at a zoom: two levels out, and in as far as the cap allows. Count 0: too big, zoom in. */
export function planZooms(b: [number, number, number, number], zoom: number): { zMin: number; zMax: number; count: number } {
  const zMin = Math.max(6, Math.min(MAX_ZOOM, Math.floor(zoom) - 2));
  let count = 0, zMax = zMin - 1;
  for (let z = zMin; z <= MAX_ZOOM; z++) {
    const n = countIn(b, z);
    if (count + n > MAX_TILES) break;
    count += n; zMax = z;
  }
  return { zMin, zMax, count };
}
