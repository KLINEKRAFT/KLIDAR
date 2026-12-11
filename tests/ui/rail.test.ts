import { mountRail } from '../../src/ui/rail';
import { mountSearchBar } from '../../src/ui/searchBar';
import { createStore, initialState } from '../../src/state/store';

const setup = () => {
  const store = createStore(initialState());
  const root = document.createElement('div');
  mountRail(root, store);
  return { store, root };
};

test('layers button opens the layers sheet', () => {
  const { store, root } = setup();
  root.querySelector<HTMLButtonElement>('[aria-label="Layers"]')!.click();
  expect(store.get().sheet).toBe('layers');
});

test('menu button opens settings', () => {
  const { store, root } = setup();
  root.querySelector<HTMLButtonElement>('[aria-label="Menu"]')!.click();
  expect(store.get().sheet).toBe('settings');
});

test('active view chip follows view and relief scale', () => {
  const { store, root } = setup();
  expect(root.querySelector('.chip.accent')!.textContent).toBe('Relief 15m');
  store.set({ reliefScale: 36 });
  expect(root.querySelector('.chip.accent')!.textContent).toBe('Relief 36m');
  store.set({ view: 'slope' });
  expect(root.querySelector('.chip.accent')!.textContent).toBe('Slope');
  store.set({ view: 'sky' });
  expect(root.querySelector('.chip.accent')!.textContent).toBe('Sky view');
});

test('context chips are marked coming soon', () => {
  const { root } = setup();
  const chips = [...root.querySelectorAll('.chip.outline')].map(c => [c.textContent, c.getAttribute('title')]);
  expect(chips).toEqual([['Water', 'Coming soon'], ['Topo 1940', 'Coming soon']]);
});

test('every rail and top button is at least 44px', () => {
  const { root } = setup();
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('button')];
  expect(buttons.length).toBeGreaterThanOrEqual(4);
  buttons.forEach(b => {
    expect(b.style.minWidth).toBe('44px');
    expect(b.style.minHeight).toBe('44px');
  });
});

test('search bar shell has the placeholder', () => {
  const root = document.createElement('div');
  mountSearchBar(root, createStore(initialState()), () => {});
  expect(root.querySelector('input')!.placeholder).toBe('Coordinates or section');
});

test('rail, menu and search use augmented-ui frames', () => {
  const { root } = setup();
  mountSearchBar(root, createStore(initialState()), () => {});
  ['[aria-label="Layers"]', '[aria-label="Menu"]', '.search'].forEach(sel =>
    expect(root.querySelector(sel)!.getAttribute('data-augmented-ui')).toBe('tl-clip br-clip border'));
});
