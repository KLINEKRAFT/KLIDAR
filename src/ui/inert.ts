import type { AppState, Store } from '../state/store';
import { isWide, onWideChange } from './wide';

/**
 * Take what is covered out of reach of Tab and screen readers: the map (and its markers)
 * while a sheet or a full-screen page is open, and the map's own controls while a page is open.
 * `keep` are the parts of the UI that stay usable: pages, sheets, toasts.
 * On a wide screen a sheet is a side panel, so it leaves the map usable; a full-screen page still covers it.
 */
export function mountBackgroundInert(store: Store<AppState>, map: HTMLElement, ui: HTMLElement, keep: HTMLElement[]): void {
  let key = '';
  const render = (s: AppState) => {
    const page = s.page.name !== 'map', sheet = s.sheet !== 'none';
    const wide = isWide();
    const k = `${page}|${sheet}|${wide}`;
    if (k === key) return;
    key = k;
    map.toggleAttribute('inert', page || (sheet && !wide));
    for (const child of ui.children) if (!keep.includes(child as HTMLElement)) child.toggleAttribute('inert', page);
  };
  store.subscribe(render);
  onWideChange(() => render(store.get()));
  render(store.get());
}
