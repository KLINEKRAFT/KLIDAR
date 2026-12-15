import { mountKnownSitesPage } from '../../src/sites/knownPage';
import { parseRoute, routeHash } from '../../src/sites/router';
import { mountSettings } from '../../src/ui/settings';
import { createStore, initialState, type AppState } from '../../src/state/store';
import type { KnownSite } from '../../src/data/knownSites';

// Made-up positions: they point to no real place.
const site = (over: Partial<KnownSite>): KnownSite => ({
  id: 'x', name: 'Example Mound', kind: 'burial', lat: 12.34567, lng: -98.76543, precision_m: 15, is_test: false, ...over,
});
const A = site({ id: 'a', name: 'Example Mound 10', town: 'Exampleton', state: 'XX', size_m: 40 });
const B = site({ id: 'b', name: 'Example Mound 2', kind: 'house', town: 'Sampleville', state: 'YY', engine_version: '0.10.0', engine_score: 67 });
const C = site({ id: 'c', name: 'Alpha Rise', kind: 'other', ext_id: 'US-001:alpha', engine_version: '0.10.0', engine_score: null });

function page(over: Partial<AppState> = {}) {
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, knownSites: [A, B, C], page: { name: 'known' as const }, ...over });
  const root = document.createElement('div');
  mountKnownSitesPage(root, store);
  return { store, root };
}
const names = (root: HTMLElement) => [...root.querySelectorAll('.known-row .known-name')].map((n) => n.textContent);
const search = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[type=search]')!;
const type = (root: HTMLElement, v: string) => { const i = search(root); i.value = v; i.dispatchEvent(new Event('input')); };

test('#/known is a route and round-trips', () => {
  expect(parseRoute('#/known')).toEqual({ name: 'known' });
  expect(routeHash({ name: 'known' })).toBe('#/known');
});

test('the list shows every known site by name, numbers in order', () => {
  const { root } = page();
  expect(names(root)).toEqual(['Alpha Rise', 'Example Mound 2', 'Example Mound 10']);
  expect(root.textContent).toContain('3 of 3 known sites');
});

test('each row says the kind, the place, the size and the engine result', () => {
  const { root } = page();
  const rows = [...root.querySelectorAll('.known-row')].map((r) => r.textContent ?? '');
  expect(rows[0]).toContain('Engine 0.10.0 · missed');
  expect(rows[1]).toContain('house · Sampleville, YY');
  expect(rows[1]).toContain('score 67');
  expect(rows[2]).toContain('burial · Exampleton, XX · 40 m');
});

test('searching narrows the list by name, town or ext_id', () => {
  const { root } = page();
  type(root, 'sample');
  expect(names(root)).toEqual(['Example Mound 2']);
  expect(root.textContent).toContain('1 of 3 known sites');
  type(root, 'us-001');
  expect(names(root)).toEqual(['Alpha Rise']);
  type(root, 'nothing like this');
  expect(names(root)).toEqual([]);
  expect(root.textContent).toContain('No known sites match');
});

test('searching keeps the search box focused and filled', () => {
  const { root } = page();
  document.body.append(root);
  search(root).focus();
  type(root, 'alpha');
  expect(document.activeElement).toBe(search(root));
  expect(search(root).value).toBe('alpha');
  root.remove();
});

test('tapping a row goes to the map, flies to the site and opens its sheet', () => {
  const { root, store } = page();
  const fly: { lat: number; lng: number; zoom: number }[] = [];
  const onFly = (e: Event) => fly.push((e as CustomEvent).detail);
  window.addEventListener('klidar:flyto', onFly);
  [...root.querySelectorAll<HTMLButtonElement>('.known-row')][1].click();
  window.removeEventListener('klidar:flyto', onFly);
  expect(store.get().page).toEqual({ name: 'map' });
  expect(store.get().sheet).toBe('site');
  expect(store.get().siteDraft?.id).toBe('b');
  expect(fly).toEqual([{ lat: 12.34567, lng: -98.76543, zoom: 17 }]);
});

test('signed out, it asks you to sign in and lists nothing', () => {
  const { root } = page({ account: null, knownSites: [] });
  expect(root.textContent).toContain('Sign in from Settings');
  expect(root.querySelector('.known-row')).toBeNull();
});

test('signed in with no sites, it says how to add some', () => {
  const { root } = page({ knownSites: [] });
  expect(root.textContent).toContain('No known sites yet');
});

test('the list follows the store while it is open', () => {
  const { root, store } = page();
  store.set({ knownSites: [A] });
  expect(names(root)).toEqual(['Example Mound 10']);
});

test('nothing is drawn while another page is showing', () => {
  const { root } = page({ page: { name: 'map' } });
  expect(root.querySelector('.known-row')).toBeNull();
});

test('Back returns to the map', () => {
  const { root, store } = page();
  root.querySelector<HTMLButtonElement>('button[aria-label="Back to map"]')!.click();
  expect(store.get().page).toEqual({ name: 'map' });
});

test('Settings has a List button for known sites that opens the list', () => {
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, knownSites: [A], sheet: 'settings' as const });
  const root = document.createElement('div');
  mountSettings(root, store, { configured: true } as never);
  const b = root.querySelector<HTMLButtonElement>('button[aria-label="Known sites list"]')!;
  expect(b.textContent?.trim()).toBe('List');
  b.click();
  expect(store.get().page).toEqual({ name: 'known' });
  expect(store.get().sheet).toBe('none');
});
