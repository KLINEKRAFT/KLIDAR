import { releaseScanGrid } from '../scan/client';

/**
 * Clear what KLIDAR caches: any Cache Storage entries, the last scan grid, and the
 * map's loaded tiles (main reloads them on klidar:reload-tiles). The browser's own
 * HTTP cache is outside the app's reach; iOS clears it on its own schedule.
 */
export async function clearCaches(): Promise<number> {
  let n = 0;
  try {
    if (typeof caches !== 'undefined') {
      for (const k of await caches.keys()) if (await caches.delete(k)) n++;
    }
  } catch { /* Cache Storage blocked: nothing to clear */ }
  releaseScanGrid();
  window.dispatchEvent(new CustomEvent('klidar:reload-tiles'));
  return n;
}
