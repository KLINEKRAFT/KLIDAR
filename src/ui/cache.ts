import { releaseScanGrid } from '../scan/client';
import { CACHE_PREFIX } from '../offline/areas';

/**
 * Clear what KLIDAR caches: Cache Storage entries other than areas saved offline (those are
 * removed one by one under Offline areas), the last scan grid, and the
 * map's loaded tiles (main reloads them on klidar:reload-tiles). The browser's own
 * HTTP cache is outside the app's reach; iOS clears it on its own schedule.
 */
export async function clearCaches(): Promise<number> {
  let n = 0;
  try {
    if (typeof caches !== 'undefined') {
      for (const k of await caches.keys()) if (!k.startsWith(CACHE_PREFIX) && (await caches.delete(k))) n++;
    }
  } catch { /* Cache Storage blocked: nothing to clear */ }
  releaseScanGrid();
  window.dispatchEvent(new CustomEvent('klidar:reload-tiles'));
  return n;
}
