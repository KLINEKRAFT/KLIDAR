// Read the lidar again around one candidate and draw its three panels.
import { findTiles } from '../src/elevation/tiles.js';
import { readWindow, windowBounds, windowForView } from '../src/elevation/read.js';
import { fillNoData } from '../src/scan/grid.js';
import { toUtm } from '../src/geo/utm.js';
import type { JobCandidate } from './jobs.js';
import { candidatePanels, VIEW_HALF_M } from './views.js';
import type { Raster } from './png.js';

export async function lidarViews(c: Pick<JobCandidate, 'lat' | 'lng' | 'diameter_m'>): Promise<Raster | null> {
  try {
    const half = Math.max(VIEW_HALF_M, c.diameter_m * 2);
    const dLat = half / 111000, dLng = half / (111000 * Math.cos((c.lat * Math.PI) / 180));
    const win = windowForView([c.lng - dLng, c.lat - dLat, c.lng + dLng, c.lat + dLat]);
    const g = fillNoData(await readWindow(await findTiles(windowBounds(win)), win));
    const [x, y] = toUtm(c.lng, c.lat, win.zone);
    const scale = g.w > 200 ? 1 : 2;
    return candidatePanels(g, (x - g.x0) / g.cell - 0.5, (g.y0 - y) / g.cell - 0.5, c.diameter_m, scale);
  } catch {
    return null;
  }
}
