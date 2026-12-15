import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Area } from './jobs';
import type { PickWindow } from './lidarViews';

/**
 * The USDA NAIP image service, which holds the newest photos. Keep in step with `NAIP` in
 * src/map/contextLayers.ts, the app's Aerial photos layer. USGS NAIP Plus is not used: it holds
 * only Oklahoma 2021.
 */
export const AERIAL_SERVICE = 'https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer';
export const AERIAL_TIMEOUT_MS = 12_000;
export const AERIAL_MAX_PX = 1024;

const EXPORT = AERIAL_SERVICE + '/exportImage';

const url = (bbox: string, sr: number, w: number, h: number) =>
  EXPORT + '?bbox=' + bbox + '&bboxSR=' + sr + '&imageSR=' + sr + '&size=' + w + ',' + h + '&format=jpg&f=image';

/** The aerial photo of a pick's ground window, in the window's own UTM projection. */
export function aerialUrlForWindow(win: PickWindow): string {
  const long = Math.max(win.w, win.h);
  const k = AERIAL_MAX_PX / long;
  const w = Math.max(1, Math.round(win.w * k));
  const h = Math.max(1, Math.round(win.h * k));
  const x1 = win.x0 + win.w * win.cell;
  const y1 = win.y0 - win.h * win.cell;
  return url([win.x0, y1, x1, win.y0].join(','), 26900 + win.zone, w, h);
}

/** The aerial photo of a survey area in degrees, at the overview raster's size. */
export function aerialUrlForArea(a: Area, w: number, h: number): string {
  return url([a.west, a.south, a.east, a.north].join(','), 4326, w, h);
}

export type Fetcher = (url: string, o: { signal: AbortSignal }) => Promise<{
  ok: boolean;
  headers: { get(k: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

/** JPEG bytes, or null for anything else (down, slow, JSON error, empty or non-JPEG answer). */
export async function fetchAerial(u: string, fetcher: Fetcher = fetch as unknown as Fetcher, timeoutMs = AERIAL_TIMEOUT_MS): Promise<Uint8Array | null> {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => { ctl.abort(); resolve(null); }, timeoutMs);
  });
  const work = (async (): Promise<Uint8Array | null> => {
    const r = await fetcher(u, { signal: ctl.signal });
    if (!r.ok) return null;
    if (!(r.headers.get('content-type') ?? '').toLowerCase().startsWith('image/')) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    return b.length > 2 && b[0] === 0xff && b[1] === 0xd8 ? b : null;
  })().catch(() => null);
  try {
    return await Promise.race([work, timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const NAME = /^[a-z0-9-]{1,64}$/;

/** The photo kept as `<folder>/aerial/<name>.jpg`, or null when there is none. Reads the disk only. */
export function readCachedAerial(folder: string, name: string): Uint8Array | null {
  if (!NAME.test(name)) return null;
  const file = join(folder, 'aerial', name + '.jpg');
  try {
    if (existsSync(file)) return new Uint8Array(readFileSync(file));
  } catch {
    // treated as not kept
  }
  return null;
}

/** Reads `<folder>/aerial/<name>.jpg` when present, else fetches and keeps it. Nothing is written on failure. */
export async function cachedAerial(folder: string, name: string, u: string, fetcher?: Fetcher): Promise<Uint8Array | null> {
  if (!NAME.test(name)) return null;
  const file = join(folder, 'aerial', name + '.jpg');
  const kept = readCachedAerial(folder, name);
  if (kept) return kept;
  const got = await fetchAerial(u, fetcher);
  if (!got) return null;
  try {
    mkdirSync(join(folder, 'aerial'), { recursive: true });
    writeFileSync(file, got);
  } catch {
    // a photo we cannot keep is still a photo
  }
  return got;
}
