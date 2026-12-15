// KL-014: what is covered by a full-screen page or a sheet must not be reachable with Tab or a screen reader.
import { mountBackgroundInert } from '../../src/ui/inert';
import { el } from '../../src/ui/dom';
import { createStore, initialState, type AppState } from '../../src/state/store';

function setup() {
  const store = createStore<AppState>(initialState());
  const map = el('div'), rail = el('div'), search = el('div'), pages = el('div'), sheets = el('div'), toast = el('div');
  const ui = el('div', {}, search, rail, toast, sheets, pages);
  mountBackgroundInert(store, map, ui, [pages, sheets, toast]);
  const off = (e: HTMLElement) => e.hasAttribute('inert');
  return { store, map, rail, search, pages, sheets, toast, off };
}

test('on the map with nothing open, everything is reachable', () => {
  const { map, rail, search, off } = setup();
  expect([map, rail, search].some(off)).toBe(false);
});

test('a full-screen page takes the map and the map controls out of reach, but not itself, sheets or toasts', () => {
  const { store, map, rail, search, pages, sheets, toast, off } = setup();
  store.set({ page: { name: 'sites' } });
  expect([map, rail, search].every(off)).toBe(true);
  expect([pages, sheets, toast].some(off)).toBe(false);
  store.set({ page: { name: 'map' } });
  expect([map, rail, search].some(off)).toBe(false);
});

test('an open sheet takes the map and its markers out of reach', () => {
  const { store, map, off } = setup();
  store.set({ sheet: 'layers' });
  expect(off(map)).toBe(true);
  store.set({ sheet: 'none' });
  expect(off(map)).toBe(false);
});

const asWide = (wide: boolean) => {
  const listeners = new Set<() => void>();
  const mq = { matches: wide, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) };
  window.matchMedia = vi.fn(() => mq) as never;
  return { mq, listeners };
};
afterEach(() => { delete (window as { matchMedia?: unknown }).matchMedia; });

test('on a wide screen an open sheet leaves the map usable, but a full-screen page still covers it', () => {
  asWide(true);
  const { store, map, off } = setup();
  store.set({ sheet: 'layers' });
  expect(off(map)).toBe(false);
  store.set({ sheet: 'none', page: { name: 'sites' } });
  expect(off(map)).toBe(true);
});

test('the map goes back under the sheet when the window narrows', () => {
  const w = asWide(true);
  const { store, map, off } = setup();
  store.set({ sheet: 'layers' });
  expect(off(map)).toBe(false);
  w.mq.matches = false;
  w.listeners.forEach((f) => f());
  expect(off(map)).toBe(true);
});
