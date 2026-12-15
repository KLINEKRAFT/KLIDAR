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
  store.set({ view: 'open' });
  expect(root.querySelector('.chip.accent')!.textContent).toBe('Openness');
  store.set({ view: 'contours' });
  expect(root.querySelector('.chip.accent')!.textContent).toBe('Contours 0.25m');
});

test('context chips toggle water and the historic topo for the chosen year', () => {
  const { root, store } = setup();
  const chip = (t: RegExp) => [...root.querySelectorAll<HTMLButtonElement>('.chips button')].find((b) => t.test(b.textContent ?? ''))!;
  expect(chip(/Topo 1940/)).toBeTruthy();
  chip(/Water/).click();
  expect(store.get().context.water).toBe(true);
  expect(chip(/Water/).getAttribute('aria-pressed')).toBe('true');
  store.set({ topoYear: 1910 });
  chip(/Topo 1910/).click();
  expect(store.get().context.topo).toBe(true);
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
  expect(root.querySelector('input')!.placeholder).toBe('Place, ZIP, coordinates or section');
});

test('rail, menu and search use augmented-ui frames', () => {
  const { root } = setup();
  mountSearchBar(root, createStore(initialState()), () => {});
  ['[aria-label="Layers"]', '[aria-label="Menu"]', '.search'].forEach(sel =>
    expect(root.querySelector(sel)!.getAttribute('data-augmented-ui')).toBe('tl-clip br-clip border'));
});

test('3D view opens the point-cloud view at the map centre', () => {
  const { store, root } = setup();
  store.set({ center: { lng: -96.1, lat: 36.2 } });
  root.querySelector<HTMLButtonElement>('[aria-label="3D view"]')!.click();
  expect(store.get().page).toEqual({ name: 'points', lat: 36.2, lng: -96.1, label: 'Map centre' });
});

test('Profile starts the line tool on the map and stops any hunt outline', () => {
  const { store, root } = setup();
  store.set({ huntDraw: { points: [] }, sheet: 'layers' });
  root.querySelector<HTMLButtonElement>('[aria-label="Profile"]')!.click();
  expect(store.get().profile).toEqual({ a: null, b: null });
  expect(store.get().huntDraw).toBeNull();
  expect(store.get().sheet).toBe('none');
});

test('the zoom group has Zoom in and Zoom out buttons that send klidar:zoom', () => {
  const { root } = setup();
  const group = root.querySelector('.zoom-ctl')!;
  expect(group).not.toBeNull();
  const seen: number[] = [];
  const on = (e: Event) => seen.push((e as CustomEvent<number>).detail);
  window.addEventListener('klidar:zoom', on);
  group.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.click();
  group.querySelector<HTMLButtonElement>('[aria-label="Zoom out"]')!.click();
  window.removeEventListener('klidar:zoom', on);
  expect(seen).toEqual([1, -1]);
});

test('every rail and zoom button has a hover label that matches its spoken name', () => {
  const { root } = setup();
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('button.btn')];
  expect(buttons.length).toBeGreaterThanOrEqual(9);
  for (const b of buttons) expect(b.title, b.getAttribute('aria-label') ?? '').toBe(b.getAttribute('aria-label'));
});

test('the zoom group starts at the top of the rail so it cannot reach the dock on a short laptop screen', () => {
  const { root } = setup();
  expect((root.querySelector('.zoom-ctl') as HTMLElement).style.top).toBe('calc(var(--safe-top) + 150px)');
});

test('the aerial slider sits under the zoom buttons and drives the aerial layer', () => {
  const { store, root } = setup();
  const group = root.querySelector<HTMLElement>('.aerial-ctl')!;
  expect(group).not.toBeNull();
  expect(group.style.top).toBe('calc(var(--safe-top) + 262px)');
  const input = group.querySelector<HTMLInputElement>('input[type="range"]')!;
  expect(input.getAttribute('aria-label')).toBe('Aerial opacity');
  input.value = '60';
  input.dispatchEvent(new Event('input'));
  expect(store.get().context.aerial).toBe(true);
  expect(store.get().aerialOpacity).toBe(60);
  input.value = '0';
  input.dispatchEvent(new Event('input'));
  expect(store.get().context.aerial).toBe(false);
});

test('the aerial slider follows the store, showing 0 while the layer is off', () => {
  const { store, root } = setup();
  const input = root.querySelector<HTMLInputElement>('.aerial-ctl input')!;
  const readout = root.querySelector('.aerial-ctl .readout')!;
  store.set({ aerialOpacity: 40, context: { ...store.get().context, aerial: true } });
  expect(input.value).toBe('40');
  expect(readout.textContent).toBe('40%');
  store.set({ context: { ...store.get().context, aerial: false } });
  expect(input.value).toBe('0');
  expect(readout.textContent).toBe('0%');
});
