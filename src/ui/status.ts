import type { AppState, Store } from '../state/store';
import { frame } from './aug';
import { el, tapTarget } from './dom';

const COPY: Partial<Record<AppState['terrainStatus'], Note>> = {
  unavailable: { text: 'Terrain service not responding.', retry: true },
  'no-coverage': { text: 'No lidar here. Pan to the US or southern Canada.' },
};
const OFFLINE: Note = { text: 'Offline. Saved offline areas still show; the rest comes back with the connection.' };

/** What the map says about the computed view: a note, and whether it can be retried. */
interface Note { text: string; quiet?: boolean; retry?: boolean }

function computeNote(s: AppState): Note | null {
  const c = s.computeStatus;
  if (c === 'idle') return null;
  if (c === 'loading') return { text: 'Computing from 1 m lidar…', quiet: true };
  if (c === 'ready') return s.computeClipped ? { text: 'Only the centre 2 km is computed. Zoom in, or long-press to pin.', quiet: true } : null;
  if (c === 'no-tiles') return { text: 'No 1 m lidar here, so this view cannot be computed. Showing the base hillshade.' };
  if (c === 'offline') return { text: 'Elevation service not responding, so this view cannot be computed.', retry: true };
  return { text: 'Could not compute this view here. Showing the base hillshade.', retry: true };
}

/**
 * The map's one status line: the terrain service first, then the computed view,
 * so a view that failed or is still working is never mistaken for a setting that did nothing.
 */
export function mountStatus(root: HTMLElement, store: Store<AppState>): void {
  let last: string | undefined;
  let offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  // Ask the map for its tiles again, and the computed view with them.
  const retryAll = () => {
    const s = store.get();
    if (s.terrainStatus === 'unavailable') store.set({ terrainStatus: 'loading' });
    store.set({ computeRetry: store.get().computeRetry + 1 });
    window.dispatchEvent(new CustomEvent('klidar:reload-tiles'));
  };
  window.addEventListener('offline', () => { offline = true; render(store.get()); });
  // The connection is back: anything that failed while it was gone is fetched again without a tap.
  window.addEventListener('online', () => {
    offline = false;
    const s = store.get();
    if (s.terrainStatus === 'unavailable' || s.computeStatus === 'offline' || s.computeStatus === 'read-failed') retryAll();
    else render(s);
  });
  const render = (s: AppState) => {
    const terrain = COPY[s.terrainStatus];
    const note: Note | null = offline && s.terrainStatus !== 'no-coverage' ? OFFLINE : terrain ?? computeNote(s);
    const key = note ? `${note.text}|${note.quiet ?? ''}|${note.retry ?? ''}` : undefined;
    if (key === last) return;
    last = key;
    root.replaceChildren();
    if (!note) return;
    const box = frame(document.createElement('div'));
    box.className = `panel status${note.quiet ? ' quiet' : ''}`;
    box.setAttribute('role', 'status');
    box.append(el('span', { text: note.text }));
    if (note.retry) {
      const retry = tapTarget(el('button', { className: 'outline cap status-retry', text: 'Retry' }));
      retry.addEventListener('click', () => {
        if (store.get().terrainStatus === 'unavailable') retryAll();
        else store.set({ computeRetry: store.get().computeRetry + 1 });
      });
      box.append(retry);
    }
    root.append(box);
  };
  store.subscribe(render);
  render(store.get());
}
