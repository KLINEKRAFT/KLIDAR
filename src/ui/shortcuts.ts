import type { AppState, Store } from '../state/store';
import { toggleAerial } from '../map/aerialOpacity';

const PAN_STEP = 120;

/** True when the key was typed into something that takes text, so it belongs to that field. */
function typing(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.getAttribute('contenteditable') === 'true' || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
}

/**
 * Map keys for a keyboard: + and - zoom, arrows pan, A aerial, L layers, N notebook, S scan.
 * They only act on the plain map: not while typing, with Ctrl, Meta or Alt held, or while a sheet or page is open.
 * Escape is handled by the sheets themselves. Returns a function that stops listening.
 */
export function mountShortcuts(store: Store<AppState>, doc: Document = document): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(e.target)) return;
    const s = store.get();
    if (s.sheet !== 'none' || s.page.name !== 'map') return;
    const inDock = e.target instanceof HTMLElement && e.target.closest('.dock') !== null;
    const send = (name: string, detail: unknown) => { e.preventDefault(); window.dispatchEvent(new CustomEvent(name, { detail })); };
    switch (e.key) {
      case '+': case '=': return send('klidar:zoom', 1);
      case '-': return send('klidar:zoom', -1);
      // Inside the dock the arrows belong to the dock, which scrolls.
      case 'ArrowLeft': if (inDock) return; return send('klidar:pan', { dx: -PAN_STEP, dy: 0 });
      case 'ArrowRight': if (inDock) return; return send('klidar:pan', { dx: PAN_STEP, dy: 0 });
      case 'ArrowUp': if (inDock) return; return send('klidar:pan', { dx: 0, dy: -PAN_STEP });
      case 'ArrowDown': if (inDock) return; return send('klidar:pan', { dx: 0, dy: PAN_STEP });
    }
    if (e.repeat) return;
    switch (e.key.toLowerCase()) {
      case 'a': e.preventDefault(); toggleAerial(store); break;
      case 'l': e.preventDefault(); store.set({ sheet: 'layers' }); break;
      case 'n': e.preventDefault(); store.set({ page: { name: 'notebook' } }); break;
      case 's': e.preventDefault(); doc.querySelector<HTMLElement>('.scan-btn')?.click(); break;
    }
  };
  doc.addEventListener('keydown', onKey);
  return () => doc.removeEventListener('keydown', onKey);
}
