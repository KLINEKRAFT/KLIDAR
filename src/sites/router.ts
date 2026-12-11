import type { AppState, Page, Store } from '../state/store';

/** Hash routes: '' (map), '#/sites', '#/sites/<slug>'. The map stays the home page. */
export function parseRoute(hash: string): Page {
  const m = /^#\/sites(?:\/([a-z0-9-]+))?\/?$/i.exec(hash);
  if (!m) return { name: 'map' };
  return m[1] ? { name: 'site', slug: m[1] } : { name: 'sites' };
}

export function routeHash(p: Page): string {
  return p.name === 'map' ? '' : p.name === 'sites' ? '#/sites' : `#/sites/${p.slug}`;
}

const same = (a: Page, b: Page) => routeHash(a) === routeHash(b);

/** Keep location.hash and store.page in step, so Back and deep links work. */
export function mountRouter(store: Store<AppState>): void {
  const fromHash = () => {
    const p = parseRoute(location.hash);
    if (!same(p, store.get().page)) store.set({ page: p });
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
  store.subscribe((s) => {
    const want = routeHash(s.page);
    if (want === location.hash || (!want && !location.hash)) return;
    if (want) location.hash = want;
    else history.pushState(null, '', location.pathname + location.search);
  });
}
