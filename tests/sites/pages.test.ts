import { parseRoute, routeHash, mountRouter } from '../../src/sites/router';
import { mountSitesPages } from '../../src/sites/pages';
import { buildRegistry, RAW } from '../../src/sites/registry';
import { createStore, initialState, type AppState } from '../../src/state/store';
import type { SiteProfile } from '../../src/sites/types';

const reg = buildRegistry(RAW);

function open(page: AppState['page'], r = reg) {
  const store = createStore({ ...initialState(), page });
  const root = document.createElement('div');
  document.body.append(root);
  mountSitesPages(root, store, () => r);
  return { store, root };
}
const heads = (root: HTMLElement) => [...root.querySelectorAll('h2')].map((h) => h.textContent);
const button = (root: HTMLElement, text: string) => [...root.querySelectorAll<HTMLElement>('button, a')].find((b) => b.textContent?.trim() === text)!;

afterEach(() => { document.body.innerHTML = ''; });

test('routes parse and round-trip', () => {
  expect(parseRoute('')).toEqual({ name: 'map' });
  expect(parseRoute('#/sites')).toEqual({ name: 'sites' });
  expect(parseRoute('#/sites/spiro-mounds')).toEqual({ name: 'site', slug: 'spiro-mounds' });
  expect(parseRoute('#/elsewhere')).toEqual({ name: 'map' });
  expect(routeHash({ name: 'site', slug: 'spiro-mounds' })).toBe('#/sites/spiro-mounds');
  expect(routeHash({ name: 'map' })).toBe('');
});

test('the router keeps the hash and the page in step', async () => {
  const store = createStore({ ...initialState() });
  location.hash = '#/sites/spiro-mounds';
  mountRouter(store);
  expect(store.get().page).toEqual({ name: 'site', slug: 'spiro-mounds' });
  store.set({ page: { name: 'sites' } });
  expect(location.hash).toBe('#/sites');
  store.set({ page: { name: 'map' } });
  await vi.waitFor(() => expect(location.hash).toBe(''));
});

test('going back to the page you came from steps back in history instead of adding an entry', async () => {
  const store = createStore({ ...initialState() });
  location.hash = '';
  await new Promise((r) => setTimeout(r, 0));
  mountRouter(store);
  const start = history.length;
  store.set({ page: { name: 'sites' } });
  expect(history.length).toBe(start + 1);
  store.set({ page: { name: 'site', slug: 'spiro-mounds' } });
  expect(history.length).toBe(start + 2);
  // The in-app Back from a site to the list, then from the list to the map.
  store.set({ page: { name: 'sites' } });
  await vi.waitFor(() => expect(location.hash).toBe('#/sites'));
  store.set({ page: { name: 'map' } });
  await vi.waitFor(() => expect(location.hash).toBe(''));
  expect(history.length).toBe(start + 2);
  expect(store.get().page).toEqual({ name: 'map' });
});

// KL-054: history.back() lands later. A store update in between (the compass fires 60 times a second)
// must not step back a second time, which could leave the app.
test('other store updates while a step back is pending do not step back again', async () => {
  history.replaceState(null, '', location.pathname);
  const store = createStore<AppState>(initialState());
  mountRouter(store);
  store.set({ page: { name: 'sites' } });
  await new Promise((r) => setTimeout(r, 0));
  const back = vi.spyOn(history, 'back').mockImplementation(() => {});
  store.set({ page: { name: 'map' } });
  store.set({ sunAzimuth: 123 });
  store.set({ sunAzimuth: 124 });
  expect(back).toHaveBeenCalledTimes(1);
  back.mockRestore();
});

test('the 3D page uses a bare #/3d with no coordinates, and a reload of it lands on the map', async () => {
  const store = createStore({ ...initialState() });
  location.hash = '';
  mountRouter(store);
  store.set({ page: { name: 'points', lat: 36.15, lng: -95.99, label: 'C-01' } });
  expect(location.hash).toBe('#/3d');
  await new Promise((r) => setTimeout(r, 0));
  expect(store.get().page.name).toBe('points');
  expect(routeHash({ name: 'points', lat: 36.15, lng: -95.99, label: 'x' })).not.toMatch(/36|95/);
  expect(parseRoute('#/3d')).toEqual({ name: 'map' });
  store.set({ page: { name: 'map' } });
});

test('the directory lists all 20 sites and searches', () => {
  const { root } = open({ name: 'sites' });
  expect(root.querySelectorAll('.site-card')).toHaveLength(20);
  const q = root.querySelector<HTMLInputElement>('input[type="search"]')!;
  q.value = 'spiro';
  q.dispatchEvent(new Event('input'));
  expect(root.querySelectorAll('.site-card')).toHaveLength(1);
  expect(root.querySelector('.site-card')!.textContent).toContain('Spiro Mounds');
  q.value = 'zzzz';
  q.dispatchEvent(new Event('input'));
  expect(root.textContent).toContain('No sites match');
});

test('directory filters by state, cultural period and classification', () => {
  const { root } = open({ name: 'sites' });
  const sel = (name: string, v: string) => { const s = root.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!; s.value = v; s.dispatchEvent(new Event('change')); };
  sel('state', 'OH');
  expect(root.querySelectorAll('.site-card')).toHaveLength(4);
  sel('period', 'Hopewell');
  expect(root.querySelectorAll('.site-card')).toHaveLength(3);
  sel('state', ''); sel('period', ''); sel('classification', 'Effigy earthworks');
  expect(root.querySelectorAll('.site-card')).toHaveLength(2);
});

test('tapping a card opens its profile', () => {
  const { root, store } = open({ name: 'sites' });
  root.querySelector<HTMLElement>('.site-card')!.click();
  expect(store.get().page).toEqual({ name: 'site', slug: 'spiro-mounds' });
});

test('Spiro profile shows the full editorial layout', () => {
  const { root } = open({ name: 'site', slug: 'spiro-mounds' });
  expect(root.querySelector('h1')!.textContent).toBe('Spiro Mounds');
  const hero = root.querySelector<HTMLImageElement>('.profile-hero img')!;
  expect(hero.getAttribute('src')).toBe('/site-media/US-001/US-001-M01.webp');
  expect(hero.alt).toBe('Reconstructed dwelling at Spiro Mounds');
  expect(root.querySelector('.profile-hero')!.textContent).toContain('Photograph of a reconstruction');
  expect(root.querySelector('.profile-hero')!.textContent).toContain('Smallchief · CC BY-SA 3.0');
  expect(heads(root)).toEqual(['Overview', 'Chronology', 'Significance', 'Cultural context', 'Highlights', 'Images', 'LiDAR research', 'Related research', 'Sources', 'Related sites', 'On the map', 'Preservation and visiting']);
  const chrono = root.querySelector('[data-section="chronology"]')!;
  expect([...chrono.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Occupation', 'Documentation', 'Research', 'Preservation and public history']);
  expect(chrono.querySelectorAll('li')).toHaveLength(10);
  expect(root.querySelector('[data-section="lidar"]')!.textContent).toContain('Preprint, not peer reviewed');
  expect(root.querySelector('[data-section="research"]')!.textContent).toContain('Spiro Landscape Archaeological Project');
  expect(root.querySelectorAll('[data-section="sources"] a')).toHaveLength(10);
  expect(root.querySelectorAll('[data-section="related"] button')).toHaveLength(3);
  expect(root.querySelector('[data-section="images"]')!.textContent).not.toContain('held for review');
});

test('source links open safely in a new tab', () => {
  const { root } = open({ name: 'site', slug: 'spiro-mounds' });
  const a = root.querySelector<HTMLAnchorElement>('[data-section="sources"] a')!;
  expect(a.target).toBe('_blank');
  expect(a.rel).toContain('noopener');
});

test('Cahokia lists its LiDAR publications and has a keyboard lightbox', () => {
  const { root } = open({ name: 'site', slug: reg.byId.get('US-004')!.slug });
  const lidar = root.querySelector('[data-section="lidar"]')!;
  expect(lidar.querySelectorAll('li')).toHaveLength(2);
  expect(lidar.textContent).toContain('2025');
  const thumbs = root.querySelectorAll<HTMLButtonElement>('[data-section="images"] .thumb');
  expect(thumbs.length).toBe(2);
  expect(thumbs[0].querySelector('img')!.getAttribute('loading')).toBe('lazy');
  thumbs[0].click();
  const box = document.querySelector('.lightbox')!;
  expect(box.getAttribute('role')).toBe('dialog');
  expect(box.textContent).toContain('1 of 2');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(box.textContent).toContain('2 of 2');
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(document.querySelector('.lightbox')).toBeNull();
});

test('empty sections are hidden and a missing photo says so', () => {
  const base = reg.byId.get('US-003')!;
  const bare: SiteProfile = { ...base, significance: '', highlights: [], culturalContext: '', relatedIds: [], relatedResearch: [], media: [], heldMedia: [], lidar: [], lidarStatus: '' };
  const r = { ...reg, sites: [bare], byId: new Map([[bare.id, bare]]), bySlug: new Map([[bare.slug, bare]]) };
  const { root } = open({ name: 'site', slug: bare.slug }, r);
  expect(heads(root)).not.toContain('Significance');
  expect(heads(root)).not.toContain('Highlights');
  expect(heads(root)).not.toContain('Related sites');
  expect(root.querySelector('.profile-hero')!.textContent).toContain('No approved photograph yet');
  expect(root.querySelector('[data-section="lidar"]')!.textContent).toContain('No LiDAR research cataloged');
});

test('an unknown site shows a plain not-found page', () => {
  const { root } = open({ name: 'site', slug: 'nowhere' });
  expect(root.textContent).toContain('Site not found');
});

test('Show on map goes to the generalized locality and closes the page', () => {
  const { root, store } = open({ name: 'site', slug: 'spiro-mounds' });
  const heard: unknown[] = [];
  window.addEventListener('klidar:flyto', (e) => heard.push((e as CustomEvent).detail));
  button(root, 'Show on map').click();
  expect(heard).toEqual([{ lng: -94.6, lat: 35.2, zoom: 11 }]);
  expect(store.get().page).toEqual({ name: 'map' });
  expect(root.querySelector('[data-section="map"]')).toBeNull();
});

const mound = (ext_id: string, lat: number, lng: number) => ({ id: ext_id, ext_id, name: ext_id, kind: 'burial' as const, lat, lng, precision_m: 15, is_test: true });
const openSignedIn = (knownSites: ReturnType<typeof mound>[], account: { email: string } | null = { email: 'c@x' }) => {
  const store = createStore({ ...initialState(), page: { name: 'site', slug: 'spiro-mounds' } as AppState['page'], account, knownSites });
  const root = document.createElement('div');
  document.body.append(root);
  mountSitesPages(root, store, () => reg);
  return { store, root };
};

test('a park profile offers its mound pins from the known sites and fits the map to them', () => {
  const { root, store } = openSignedIn([mound('US-001:a', 1.5, 2.5), mound('US-001:b', 3.5, 1.5)]);
  expect(root.textContent).toContain('2 mound pins from your known sites.');
  const heard: unknown[] = [];
  window.addEventListener('klidar:fitbounds', (e) => heard.push((e as CustomEvent).detail));
  button(root, 'Mounds on the map').click();
  expect(heard).toEqual([{ bounds: [1.5, 1.5, 2.5, 3.5] }]);
  expect(store.get().page).toEqual({ name: 'map' });
});

test('one mound pin reads as singular', () => {
  const { root } = openSignedIn([mound('US-001:a', 1.5, 2.5)]);
  expect(root.textContent).toContain('1 mound pin from your known sites.');
});

test('the park row itself and another park\'s mounds do not count', () => {
  const { root } = openSignedIn([mound('US-001', 1.5, 2.5), mound('US-002:a', 3.5, 1.5)]);
  expect(button(root, 'Mounds on the map')).toBeUndefined();
});

test('signed out, a profile has no mound button', () => {
  const { root } = openSignedIn([mound('US-001:a', 1.5, 2.5)], null);
  expect(button(root, 'Mounds on the map')).toBeUndefined();
});

test('the back button returns to the directory from a profile', () => {
  const { root, store } = open({ name: 'site', slug: 'spiro-mounds' });
  root.querySelector<HTMLButtonElement>('[aria-label="Back to sites"]')!.click();
  expect(store.get().page).toEqual({ name: 'sites' });
});

// KL-063
test('an address the app does not know is tidied back to the plain map address', () => {
  for (const bad of ['#/whatever', '#/sites/spiro-mounds/extra']) {
    history.replaceState(null, '', location.pathname + bad);
    const store = createStore({ ...initialState() });
    mountRouter(store);
    expect(store.get().page).toEqual({ name: 'map' });
    expect(location.hash).toBe('');
  }
  // A plain in-page anchor or an empty hash is left alone, and known routes keep their address.
  history.replaceState(null, '', location.pathname + '#/hunts');
  mountRouter(createStore({ ...initialState() }));
  expect(location.hash).toBe('#/hunts');
  history.replaceState(null, '', location.pathname);
});

test('signed in with mound pins, the Mounds section comes first and lists them in name order', () => {
  const { root } = openSignedIn([mound('US-001:b', 3.5, 1.5), mound('US-001:a', 1.5, 2.5)]);
  expect(heads(root)[0]).toBe('Mounds');
  expect([...root.querySelectorAll('.mound-name')].map((n) => n.textContent)).toEqual(['US-001:a', 'US-001:b']);
  expect(root.querySelector('[data-section="map"]')).toBeNull();
  expect(button(root, 'Show on map')).toBeUndefined();
  expect(button(root, 'Mounds on the map').classList.contains('accent')).toBe(true);
});

test('a mound row opens that mound in 3D, coming back to the park', () => {
  const { root, store } = openSignedIn([mound('US-001:b', 3.5, 1.5), mound('US-001:a', 1.5, 2.5)]);
  root.querySelector<HTMLButtonElement>('button.mound-row')!.click();
  expect(store.get().page).toEqual({ name: 'points', lat: 1.5, lng: 2.5, label: 'US-001:a', sizeM: 150, fromSite: 'spiro-mounds' });
});

test('signed out, the park page is as before', () => {
  const { root } = openSignedIn([mound('US-001:a', 1.5, 2.5)], null);
  expect(root.querySelector('[data-section="mounds"]')).toBeNull();
  expect(button(root, 'Show on map')).toBeDefined();
});

test('no mound of this park, no Mounds section', () => {
  const { root } = openSignedIn([mound('US-001', 1.5, 2.5), mound('US-002:a', 3.5, 1.5)]);
  expect(root.querySelector('[data-section="mounds"]')).toBeNull();
  expect(button(root, 'Show on map')).toBeDefined();
});

test('mound pins that load after the page opened appear in place, keeping the scroll', () => {
  const { root, store } = openSignedIn([]);
  expect(root.querySelector('[data-section="mounds"]')).toBeNull();
  root.querySelector<HTMLElement>('.page')!.scrollTop = 40;
  store.set({ knownSites: [mound('US-001:a', 1.5, 2.5)] });
  expect(root.querySelector('[data-section="mounds"]')).not.toBeNull();
  expect(root.querySelector<HTMLElement>('.page')!.scrollTop).toBe(40);
});

test('an unrelated update leaves an open profile alone', () => {
  const { root, store } = openSignedIn([mound('US-001:a', 1.5, 2.5)]);
  const page = root.querySelector('.page');
  store.set({ sunAzimuth: 123 });
  expect(root.querySelector('.page')).toBe(page);
});

test('a minimal profile renders, and its mound pins lead the page', async () => {
  const { withMinimal } = await import('./minimalProfile');
  const r = buildRegistry(withMinimal());
  const { root } = open({ name: 'site', slug: 'example-mounds' }, r);
  expect(root.querySelector('h1')!.textContent).toBe('Example Mounds');
  expect(heads(root)).toEqual(['LiDAR research', 'Sources', 'On the map']);
  const store = createStore({ ...initialState(), page: { name: 'site', slug: 'example-mounds' } as AppState['page'], account: { email: 'c@x' } as never, knownSites: [mound('US-900:a', 12.3, -98.8)] });
  const root2 = document.createElement('div');
  document.body.append(root2);
  mountSitesPages(root2, store, () => r);
  expect(heads(root2)[0]).toBe('Mounds');
});
