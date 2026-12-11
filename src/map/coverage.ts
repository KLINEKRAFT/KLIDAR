type Box = [west: number, south: number, east: number, north: number];

// Coarse boxes for where public 1-2 m bare-earth lidar exists today.
const BOXES: Box[] = [
  [-125, 24, -66.9, 49.5], // conterminous US
  [-141, 41.7, -52.6, 60], // southern Canada
];

export function isLikelyCovered(lng: number, lat: number): boolean {
  return BOXES.some(([w, s, e, n]) => lng >= w && lng <= e && lat >= s && lat <= n);
}
