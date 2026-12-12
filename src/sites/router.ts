import type { AppState, Page, Store } from '../state/store';

/**
 * Hash routes: '' (map), '#/sites', '#/sites/<slug>', '#/notebook', '#/hunts', '#/3d'. The map stays the home page.
 * The 3D page never puts its spot in the URL; opened cold (a reload), '#/3d' falls back to the map.
 */
export function parseRoute(hash: string): Page {
  if (/^#\/notebook\/?$/i.test(hash)) return { name: 'notebook' };
  if (/^#\/hunts\/?$/i.test(hash)) return { name: 'hunts' };
  const m = /^#\/sites(?:\/([a-z0-9-]+))?\/?$/i.exec(hash);
  if (!m) return { name: 'map' };
  return m[1] ? { name: 'site', slug: m[1] } : { name: 'sites' };
}

export function routeHash(p: Page): string {
  if (p.name === 'map') return '';
  if (p.name === 'notebook') return '#/notebook';
  if (p.name === 'hunts') return '#/hunts';
  if (p.name === 'points') return '#/3d';
  return p.name === 'sites' ? '#/sites' : `#/sites/${p.slug}`;
}

const same = (a: Page, b: Page) => routeHash(a) === routeHash(b);

/** Keep location.hash and store.page in step, so Back and deep links work. */
export function mountRouter(store: Store<AppState>): void {
  const fromHash = () => {
    if (/^#\/3d\/?$/.test(location.hash) && store.get().page.name === 'points') return;
    const p = parseRoute(location.hash);
    if (!same(p, store.get().page)) store.set({ page: p });
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
  store.subscribe((s) => {
    const want = routeHash(s.page);
    const here = location.hash;
    if (want === here || (!want && !here)) return;
    // Going back to the page this one was opened from (the in-app Back button): step back in
    // history rather than add an entry, so a swipe-back afterwards does not reopen the page just closed.
    const from = (history.state as { klidarFrom?: string } | null)?.klidarFrom;
    if (from === want) { history.back(); return; }
    if (want) location.hash = want;
    else history.pushState(null, '', location.pathname + location.search);
    history.replaceState({ klidarFrom: here }, '');
  });
}
