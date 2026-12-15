import { mountLayersSheet, compassPoint } from '../../src/ui/layersSheet';
import { mountSettings } from '../../src/ui/settings';
import { createStore, initialState, type AppState } from '../../src/state/store';

const open = (sheet: AppState['sheet']) => {
  const store = createStore({ ...initialState(), sheet });
  const root = document.createElement('div');
  mountLayersSheet(root, store);
  mountSettings(root, store);
  return { store, root };
};
const click = (root: HTMLElement, label: string) => {
  const b = [...root.querySelectorAll<HTMLButtonElement>('button')].find(x => x.textContent?.trim() === label);
  if (!b) throw new Error(`no button ${label}`);
  b.click();
};

test('scale segment updates store and pressed state', () => {
  const s = open('layers');
  click(s.root, '36 m');
  expect(s.store.get().reliefScale).toBe(36);
  const pressed = [...s.root.querySelectorAll('button[aria-pressed="true"]')].map(b => b.textContent);
  expect(pressed).toContain('36 m');
});

test('terrain view segment switches view', () => {
  const s = open('layers');
  click(s.root, 'Slope');
  expect(s.store.get().view).toBe('slope');
});

test.each([[0, 'N'], [45, 'NE'], [180, 'S'], [315, 'NW'], [337, 'NW'], [338, 'N']])('compass point for %i is %s', (deg, p) => {
  expect(compassPoint(deg)).toBe(p);
});

test('sun and exaggeration labels follow the store', () => {
  const s = open('layers');
  s.store.set({ sunAzimuth: 45, exaggeration: 5 });
  expect(s.root.textContent).toContain('45° NE');
  expect(s.root.textContent).toContain('5×');
});

test('sun slider writes a whole-degree azimuth', () => {
  const s = open('layers');
  const slider = s.root.querySelector<HTMLInputElement>('input[aria-label="Sun angle"]')!;
  slider.value = '120';
  slider.dispatchEvent(new Event('input'));
  expect(s.store.get().sunAzimuth).toBe(120);
});

test('context layers are listed as coming soon', () => {
  const s = open('layers');
  ['Water', 'Historic topo', 'Aerial photos', 'Soils'].forEach(t => expect(s.root.textContent).toContain(t));
  expect(s.root.textContent).toContain('3DEP · best available');
});

test('tapping the backdrop closes the sheet', () => {
  const s = open('layers');
  s.root.querySelector<HTMLElement>('.backdrop')!.click();
  expect(s.store.get().sheet).toBe('none');
});

test('choosing Basalt applies theme and stores it', () => {
  const s = open('settings');
  click(s.root, 'Basalt');
  expect(s.store.get().theme).toBe('basalt');
  expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#B7A9FF');
  expect(localStorage.getItem('klidar.theme')).toBe('basalt');
});

test('settings shows units and version', () => {
  const s = open('settings');
  click(s.root, 'Meters');
  expect(s.store.get().units).toBe('m');
  expect(s.root.textContent).toMatch(/KLIDAR v\d+\.\d+\.\d+/);
});

test('sheet closed renders nothing', () => {
  const s = open('none');
  expect(s.root.textContent).toBe('');
});

test('Layers can hide and show known sites', () => {
  const s = open('layers');
  click(s.root, 'Hide');
  expect(s.store.get().showKnown).toBe(false);
  click(s.root, 'Show');
  expect(s.store.get().showKnown).toBe(true);
});

test('Layers can hide and show the public reference sites', () => {
  const s = open('layers');
  const row = [...s.root.querySelectorAll('.scale-row')].find((r) => r.textContent?.includes('Public sites'))!;
  [...row.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Hide')!.click();
  expect(s.store.get().showPublic).toBe(false);
});

test('Layers enables sky view and explains computed views', () => {
  const s = open('layers');
  click(s.root, 'Sky view');
  expect(s.store.get().view).toBe('sky');
  expect(s.root.textContent).toMatch(/computed on the phone/i);
});

test('Layers offers openness and micro-contours, one view pressed at a time', () => {
  const s = open('layers');
  click(s.root, 'Openness');
  expect(s.store.get().view).toBe('open');
  click(s.root, 'Contours');
  expect(s.store.get().view).toBe('contours');
  const pressed = [...s.root.querySelectorAll('.view-seg button[aria-pressed="true"]')].map((b) => b.textContent);
  expect(pressed).toEqual(['Contours']);
  expect(s.root.textContent).toMatch(/0\.25 m/);
});

test('Layers turns context layers on with their source and year', () => {
  const s = open('layers');
  const row = (name: string) => [...s.root.querySelectorAll('.ctx-row')].find((r) => r.textContent?.includes(name))!;
  expect(row('Water').textContent).toMatch(/NHDPlus HR/);
  expect(row('Aerial photos').textContent).toMatch(/NAIP/);
  expect(row('Soils').textContent).toMatch(/SSURGO/);
  expect(s.root.textContent).not.toMatch(/Coming soon/);
  row('Water').querySelector<HTMLButtonElement>('button')!.click();
  expect(s.store.get().context.water).toBe(true);
  s.store.set({ context: { ...s.store.get().context, aerial: true }, aerialYear: 2025 });
  expect(row('Aerial photos').textContent).toMatch(/2025/);
  const year = s.root.querySelector<HTMLInputElement>('input[aria-label="Topo year"]')!;
  year.value = '1910';
  year.dispatchEvent(new Event('input'));
  expect(s.store.get().topoYear).toBe(1910);
  expect(row('Historic topo').textContent).toMatch(/1910/);
});

test('Layers shows territories with Native Land credit, the disclaimer and the names at the centre', () => {
  const s = open('layers');
  const row = [...s.root.querySelectorAll('.ctx-row')].find((r) => r.textContent?.includes('Territories'))!;
  expect(row.textContent).toMatch(/Native Land Digital/);
  expect(s.root.textContent).toMatch(/not official or legal boundaries/i);
  row.querySelector<HTMLButtonElement>('button')!.click();
  expect(s.store.get().territories.on).toBe(true);
  s.store.set({ territories: { on: true, status: 'ready', names: ['Osage', 'Quapaw'] } });
  expect(s.root.querySelector('.territory-names')!.textContent).toMatch(/Osage · Quapaw/);
  s.store.set({ territories: { on: true, status: 'no-key', names: [] } });
  expect(s.root.querySelector('.territory-names')!.textContent).toMatch(/key/i);
});

test('oil and gas wells can be shown from Layers, with the view status', () => {
  const { store, root } = open('layers');
  const row = [...root.querySelectorAll('.ctx-row')].find((r) => r.textContent?.includes('Oil and gas wells')) as HTMLElement;
  expect(row.textContent).toContain('Oklahoma Corporation Commission');
  [...row.querySelectorAll('button')].find((b) => b.textContent === 'Show')!.click();
  expect(store.get().wells.on).toBe(true);
  store.set({ wells: { on: true, status: 'zoom', count: 0 } });
  expect(row.textContent).toContain('Zoom in closer');
  store.set({ wells: { on: true, status: 'ready', count: 1234 } });
  expect(row.textContent).toContain('1,234 in view');
  store.set({ wells: { on: true, status: 'outside', count: 0 } });
  expect(row.textContent).toContain('Oklahoma only');
});

test('Settings explains that scans mark rises at a pond edge as likely pond dams or spoil', () => {
  const s = open('settings');
  expect(s.root.textContent).toMatch(/pond/i);
  expect(s.root.textContent).toMatch(/Only the scanned box is sent/);
});

test('pinning a detail area uses the map centre and the chosen radius', () => {
  const s = open('layers');
  s.store.set({ center: { lng: -94.62, lat: 35.31 } });
  click(s.root, '1 km');
  expect(s.store.get().detailRadius).toBe(1000);
  click(s.root, 'Pin at map centre');
  expect(s.store.get().detailArea).toEqual({ lng: -94.62, lat: 35.31, radiusM: 1000 });
  expect(s.root.textContent).toMatch(/Pinned · 1 km/);
});

test('a pinned area can be moved to the new map centre or cleared', () => {
  const s = open('layers');
  s.store.set({ detailArea: { lng: -95, lat: 36, radiusM: 500 }, center: { lng: -94, lat: 35 } });
  click(s.root, 'Move pin here');
  expect(s.store.get().detailArea).toEqual({ lng: -94, lat: 35, radiusM: 500 });
  click(s.root, '250 m');
  expect(s.store.get().detailArea).toEqual({ lng: -94, lat: 35, radiusM: 250 });
  click(s.root, 'Clear pin');
  expect(s.store.get().detailArea).toBeNull();
  expect(s.root.textContent).not.toMatch(/Pinned ·/);
});

test('Layers has an Aerial opacity slider that follows the aerial layer and drives it', () => {
  const s = open('layers');
  const range = s.root.querySelector<HTMLInputElement>('input[aria-label="Aerial opacity"]')!;
  expect(range).not.toBeNull();
  expect(range.value).toBe('0');
  expect(s.root.textContent).toContain('0%');
  range.value = '60';
  range.dispatchEvent(new Event('input'));
  expect(s.store.get().aerialOpacity).toBe(60);
  expect(s.store.get().context.aerial).toBe(true);
  expect(range.value).toBe('60');
  expect(s.root.textContent).toContain('60%');
  range.value = '0';
  range.dispatchEvent(new Event('input'));
  expect(s.store.get().context.aerial).toBe(false);
  expect(s.store.get().aerialOpacity).toBe(60);
});

test('Layers lets you pick the aerial year: newest or 2023 at 0.3 m', () => {
  const s = open('layers');
  const row = () => [...s.root.querySelectorAll('.ctx-row')].find((r) => r.textContent?.includes('Aerial photos'))!;
  const pressed = () => [...s.root.querySelectorAll('.aerial-year button[aria-pressed="true"]')].map((b) => b.textContent);
  expect(s.store.get().aerialPick).toBeNull();
  expect(pressed()).toEqual(['Newest']);
  click(s.root, '2023');
  expect(s.store.get().aerialPick).toBe(2023);
  expect(s.store.get().context.aerial).toBe(true);
  expect(pressed()).toEqual(['2023']);
  expect(row().textContent).toMatch(/2023/);
  expect(row().textContent).toMatch(/0\.3 m/);
  click(s.root, 'Newest');
  expect(s.store.get().aerialPick).toBeNull();
  expect(pressed()).toEqual(['Newest']);
});

test('Layers says when the picked aerial year could not be reached', () => {
  const s = open('layers');
  s.store.set({ context: { ...s.store.get().context, aerial: true }, aerialPick: 2023, aerialPickStatus: 'unavailable' });
  expect(s.root.textContent).toMatch(/Could not reach Planetary Computer/);
  click(s.root, '2023');
  expect(s.store.get().aerialPickStatus).toBe('ok');
});

test('Layers has a My point cloud section that follows the store', () => {
  const s = open('layers');
  expect(s.root.textContent).toContain('My point cloud');
  expect([...s.root.querySelectorAll('button')].some(b => b.textContent === 'Choose a file')).toBe(true);
  s.store.set({ ownCloud: { name: 'site.copc.laz', bounds: [-96, 36, -95.9, 36.1], points: 1234, wkt: 'W' } });
  expect(s.root.textContent).toContain('site.copc.laz · 1,234 points');
});
