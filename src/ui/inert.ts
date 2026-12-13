import type { AppState, Store } from '../state/store';

/**
 * Take what is covered out of reach of Tab and screen readers: the map (and its markers)
 * while a sheet or a full-screen page is open, and the map's own controls while a page is open.
 * `keep` are the parts of the UI that stay usable: pages, sheets, toasts, first launch.
 */
export function mountBackgroundInert(store: Store<AppState>, map: HTMLElement, ui: HTMLElement, keep: HTMLElement[]): void {
  let key = '';
  const render = (s: AppState) => {
    const page = s.page.name !== 'map', sheet = s.sheet !== 'none';
    const k = `${page}|${sheet}`;
    if (k === key) return;
    key = k;
    map.toggleAttribute('inert', page || sheet);
    for (const child of ui.children) if (!keep.includes(child as HTMLElement)) child.toggleAttribute('inert', page);
  };
  store.subscribe(render);
  render(store.get());
}
