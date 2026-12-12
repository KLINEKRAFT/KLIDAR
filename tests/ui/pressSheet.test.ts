import { mountPressSheet, openPressMenu, mountPressPreview } from '../../src/ui/pressSheet';
import { createStore, initialState, type AppState } from '../../src/state/store';

const AT = { lng: -94.5668, lat: 35.3136 };
const open = (over: Partial<AppState> = {}) => {
  const store = createStore<AppState>({ ...initialState(), ...over });
  const root = document.createElement('div');
  mountPressSheet(root, store);
  openPressMenu(store, AT);
  return { store, root };
};
const click = (root: HTMLElement, label: string) => {
  const b = [...root.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim() === label);
  if (!b) throw new Error(`no button ${label}`);
  b.click();
};

test('a long-press opens a small menu for the pressed point', () => {
  const s = open();
  expect(s.store.get().sheet).toBe('press');
  expect(s.store.get().pressAt).toEqual(AT);
  expect(s.root.textContent).toContain('35.31360');
  expect(s.root.textContent).toContain('-94.56680');
});

test('pinning from the menu uses the pressed point and the chosen radius, then closes', () => {
  const s = open();
  click(s.root, '1 km');
  expect(s.store.get().detailRadius).toBe(1000);
  expect([...s.root.querySelectorAll('button[aria-pressed="true"]')].map((b) => b.textContent)).toContain('1 km');
  click(s.root, 'Pin detail area here');
  expect(s.store.get().detailArea).toEqual({ ...AT, radiusM: 1000 });
  expect(s.store.get().sheet).toBe('none');
  expect(s.store.get().pressAt).toBeNull();
});

test('the pin is the one primary action; adding a site is offered as an outline button', () => {
  const s = open();
  const accents = s.root.querySelectorAll('button.accent');
  expect(accents).toHaveLength(1);
  expect(accents[0].textContent).toBe('Pin detail area here');
  click(s.root, 'Add known site here');
  expect(s.store.get().sheet).toBe('site');
  expect(s.store.get().siteDraft).toEqual({ lat: AT.lat, lng: AT.lng });
});

test('an existing pin can be moved here or cleared from the menu', () => {
  const s = open({ detailArea: { lng: -95, lat: 36, radiusM: 250 } });
  expect(s.root.textContent).toContain('Move pin here');
  click(s.root, 'Clear pin');
  expect(s.store.get().detailArea).toBeNull();
  expect(s.store.get().sheet).toBe('none');
});

test('closing the menu forgets the pressed point', () => {
  const s = open();
  s.store.set({ sheet: 'none' });
  expect(s.store.get().pressAt).toBeNull();
});

function fakeMap() {
  const sources: Record<string, { data?: unknown }> = {};
  const layers: string[] = [];
  return {
    sources, layers,
    isStyleLoaded: () => true,
    once: () => {},
    getSource: (id: string) => (sources[id] ? { ...sources[id], setData: (d: unknown) => { sources[id].data = d; } } : undefined),
    addSource: (id: string, s: { data?: unknown }) => { sources[id] = s; },
    removeSource: (id: string) => { delete sources[id]; },
    addLayer: (l: { id: string }) => { layers.push(l.id); },
    removeLayer: (id: string) => { layers.splice(layers.indexOf(id), 1); },
    getLayer: (id: string) => (layers.includes(id) ? { id } : undefined),
    getZoom: () => 16,
    getContainer: () => ({ clientWidth: 390, clientHeight: 844 }),
    easeTo: vi.fn(),
  };
}

test('while the menu is open the map previews the box the chosen radius would pin', () => {
  const store = createStore<AppState>(initialState());
  const map = fakeMap();
  mountPressPreview(map as never, store);
  expect(map.layers).not.toContain('press-preview');
  openPressMenu(store, AT);
  expect(map.layers).toContain('press-preview');
  const box = () => (map.sources['press-preview'].data as { features: { geometry: { coordinates: number[][] } }[] }).features[0].geometry.coordinates;
  const w500 = box()[1][0] - box()[0][0];
  store.set({ detailRadius: 1000 });
  expect(box()[1][0] - box()[0][0]).toBeCloseTo(w500 * 2, 6);
  store.set({ sheet: 'none' });
  expect(map.layers).not.toContain('press-preview');
});

import { pressCamera } from '../../src/ui/pressSheet';
import { detailBounds } from '../../src/scan/detailArea';

describe('pressCamera', () => {
  const view = { w: 390, h: 844, top: 120, bottom: 360 };
  const mpp = (lat: number, z: number) => (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
  it('zooms out so the whole box fits between the top bar and the menu', () => {
    const cam = pressCamera(AT, 1000, 17, view);
    expect(cam.zoom).toBeLessThan(17);
    expect(2000 / mpp(AT.lat, cam.zoom)).toBeLessThanOrEqual(view.w - 32 + 0.5);
    expect(2000 / mpp(AT.lat, cam.zoom)).toBeLessThanOrEqual(view.h - view.top - view.bottom + 0.5);
  });
  it('never zooms in', () => {
    expect(pressCamera(AT, 250, 12, view).zoom).toBe(12);
  });
  it('puts the point midway between the top bar and the menu, so the centre moves south', () => {
    const cam = pressCamera(AT, 250, 12, view);
    expect(cam.center.lng).toBeCloseTo(AT.lng, 9);
    const midY = (view.top + view.h - view.bottom) / 2;
    const dyM = (view.h / 2 - midY) * mpp(AT.lat, 12);
    expect((AT.lat - cam.center.lat) * 111319.49).toBeCloseTo(dyM, -1);
  });
});

test('opening the menu frames the preview box on the map', () => {
  const store = createStore<AppState>(initialState());
  const map = { ...fakeMap(), getZoom: () => 17 };
  mountPressPreview(map as never, store);
  openPressMenu(store, AT);
  expect(map.easeTo).toHaveBeenCalledTimes(1);
  expect(map.easeTo.mock.calls[0][0].zoom).toBeLessThan(17);
  store.set({ detailRadius: 1000 });
  expect(map.easeTo).toHaveBeenCalledTimes(2);
});

test('pinning zooms the map to the pinned box', () => {
  const store = createStore<AppState>(initialState());
  const root = document.createElement('div');
  const fit = vi.fn();
  mountPressSheet(root, store, fit);
  openPressMenu(store, AT);
  click(root, 'Pin detail area here');
  expect(fit).toHaveBeenCalledWith(detailBounds(AT.lng, AT.lat, 500));
});
