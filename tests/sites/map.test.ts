import { publicSites, publicMarker } from '../../src/sites/publicLayer';
import { buildRegistry, RAW } from '../../src/sites/registry';
import { mountSitesPages } from '../../src/sites/pages';
import { mountRail } from '../../src/ui/rail';
import { createStore, initialState } from '../../src/state/store';
import type { KnownSite } from '../../src/data/knownSites';

const reg = buildRegistry(RAW);
const known = (ext_id: string): KnownSite => ({ id: 'k', ext_id, name: 'Mine', kind: 'other', lat: 35.31, lng: -94.56, precision_m: 15, is_test: true });

test('public markers skip sites already on the known-sites list, so nothing shows twice', () => {
  expect(publicSites(reg.sites, [])).toHaveLength(20);
  const shown = publicSites(reg.sites, [known('US-001')]);
  expect(shown).toHaveLength(19);
  expect(shown.some((s) => s.id === 'US-001')).toBe(false);
});

test('a park with a mound pin draws no town marker', () => {
  const shown = publicSites(reg.sites, [known('US-001:example-a')]);
  expect(shown).toHaveLength(19);
  expect(shown.some((s) => s.id === 'US-001')).toBe(false);
});

test('the prefix match ignores case and leaves other parks alone', () => {
  expect(publicSites(reg.sites, [known('us-002:a')]).some((s) => s.id === 'US-002')).toBe(false);
  expect(publicSites(reg.sites, [known('K-7')])).toHaveLength(20);
});

test('public markers are labelled and generalized', () => {
  const m = publicMarker(reg.byId.get('US-001')!);
  expect(m.getAttribute('aria-label')).toBe('Spiro Mounds, generalized location. Open profile');
  expect(m.textContent).toContain('Spiro Mounds');
});

test('a profile can be opened by site id (from a known site with that id)', () => {
  const store = createStore({ ...initialState(), page: { name: 'site' as const, slug: 'us-001' } });
  const root = document.createElement('div');
  mountSitesPages(root, store, () => reg);
  expect(root.querySelector('h1')!.textContent).toBe('Spiro Mounds');
});

test('the rail has a Sites button that opens the directory', () => {
  const store = createStore(initialState());
  const root = document.createElement('div');
  mountRail(root, store);
  const b = root.querySelector<HTMLButtonElement>('[aria-label="Sites"]')!;
  expect(parseInt(b.style.minHeight)).toBeGreaterThanOrEqual(44);
  b.click();
  expect(store.get().page).toEqual({ name: 'sites' });
});
