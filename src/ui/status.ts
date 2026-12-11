import type { AppState, Store } from '../state/store';
import { frame } from './aug';

const COPY: Partial<Record<AppState['terrainStatus'], string>> = {
  unavailable: 'Terrain service not responding. Move the map to try again.',
  'no-coverage': 'No lidar here. Pan to the US or southern Canada.',
};

export function mountStatus(root: HTMLElement, store: Store<AppState>): void {
  let last: string | undefined;
  const render = (s: AppState) => {
    const text = COPY[s.terrainStatus];
    if (text === last) return;
    last = text;
    root.replaceChildren();
    if (!text) return;
    const el = frame(document.createElement('div'));
    el.className = 'panel status';
    el.setAttribute('role', 'status');
    el.textContent = text;
    root.append(el);
  };
  store.subscribe(render);
  render(store.get());
}
