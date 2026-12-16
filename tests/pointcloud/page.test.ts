import type { Mock } from 'vitest';
import { mountPointsPage, type PointsDeps, type SceneApi } from '../../src/pointcloud/page';
import { createStore, initialState, type AppState } from '../../src/state/store';
import type { PointResult, PointSet } from '../../src/pointcloud/types';
import type { OwnCloud } from '../../src/pointcloud/ownFile';
import { setOwnFile } from '../../src/pointcloud/ownFile';
import { copcFile, polyfillBlobBytes } from './fakeCopc';

/** A point loader of the page, as its tests stand in for one. */
type Loader<K extends 'loadOwn' | 'loadD25'> = NonNullable<PointsDeps[K]>;

const POINTS: PointSet = {
  n: 2, x: new Float32Array([0, 1]), y: new Float32Array([0, 1]), z: new Float32Array([200, 201]),
  intensity: new Uint16Array([1, 2]), cls: new Uint8Array([2, 5]), zMin: 200, zMax: 201, iMax: 2, dataset: 'USGS_LPC_OK_X_2019', year: 2019, boxM: 150,
};

function fakeScene() {
  const calls: Record<string, unknown[]> = {};
  const api: SceneApi = {
    setPoints: vi.fn(), setColors: vi.fn((c: Float32Array) => { calls.colors = [c]; }), setExaggeration: vi.fn(), setSlice: vi.fn(), setExploded: vi.fn(), setTrees: vi.fn(), setEdges: vi.fn(), setInset: vi.fn(), dispose: vi.fn(),
  };
  return { api, calls };
}

const open = (load = vi.fn(async (): Promise<PointResult> => ({ data: POINTS })), scene = fakeScene()) => {
  const store = createStore<AppState>(initialState());
  const root = document.createElement('div');
  mountPointsPage(root, store, { load, createScene: async () => scene.api });
  store.set({ page: { name: 'points', lat: 36.15, lng: -95.99, label: 'C-01 · Possible mound' } });
  return { store, root, load, scene };
};
const click = (root: HTMLElement, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === text)!.click();

test('opening the 3D page loads points around the spot and shows the source', async () => {
  const s = open();
  expect(s.load).toHaveBeenCalledWith(36.15, -95.99, expect.any(Function), undefined, expect.any(AbortSignal));
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledWith(POINTS));
  expect(s.root.textContent).toContain('C-01 · Possible mound');
  expect(s.root.textContent).toMatch(/USGS 3DEP.*2019/);
  expect(s.root.textContent).toMatch(/2 points/);
  expect(s.root.textContent).toContain('150 m box');
});

test('the 3D page keeps its source note and carries no law or possibility banner', async () => {
  const s = open();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  expect(s.root.textContent).toContain('Public 3DEP lidar points.');
  expect(s.root.textContent).not.toMatch(/not a confirmed site|never dig|do not go to one/i);
});

test('colour mode, exaggeration, slice and exploded view drive the scene', async () => {
  const s = open();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  click(s.root, 'Class');
  expect(s.scene.api.setColors).toHaveBeenCalledTimes(2);
  const ex = s.root.querySelector<HTMLInputElement>('input[aria-label="Height exaggeration"]')!;
  ex.value = '4'; ex.dispatchEvent(new Event('input'));
  expect(s.scene.api.setExaggeration).toHaveBeenLastCalledWith(4);
  click(s.root, 'Slice');
  expect(s.scene.api.setSlice).toHaveBeenLastCalledWith(expect.objectContaining({ on: true }));
  click(s.root, 'Exploded');
  expect(s.scene.api.setExploded).toHaveBeenLastCalledWith(true);
});

test('the scene is told how much of the screen the controls cover, and again when they are hidden', async () => {
  const s = open();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  expect(s.scene.api.setInset).toHaveBeenCalled();
  const before = (s.scene.api.setInset as ReturnType<typeof vi.fn>).mock.calls.length;
  click(s.root, 'Hide controls');
  expect((s.scene.api.setInset as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before + 1);
});

test('the info line says the post marks the map centre when opened from the map', async () => {
  const store = createStore<AppState>(initialState());
  const root = document.createElement('div');
  const scene = fakeScene();
  mountPointsPage(root, store, { load: vi.fn(async (): Promise<PointResult> => ({ data: POINTS })), createScene: async () => scene.api });
  store.set({ page: { name: 'points', lat: 36.15, lng: -95.99, label: 'Map centre' } });
  await vi.waitFor(() => expect(root.textContent).toMatch(/post marks the map centre/));
});

test('a colour picker changes the colours and is remembered', async () => {
  const s = open();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  const pick = s.root.querySelector<HTMLInputElement>('input[aria-label="High colour"]')!;
  pick.value = '#ff0000'; pick.dispatchEvent(new Event('input'));
  expect(s.scene.api.setColors).toHaveBeenCalledTimes(2);
  expect(JSON.parse(localStorage.getItem('klidar.pointPalette')!).high).toBe('#ff0000');
});

test('no point cloud here shows a plain message; Back returns to the map and frees the scene', async () => {
  const s = open(vi.fn(async (): Promise<PointResult> => ({ error: 'no-data' })));
  await vi.waitFor(() => expect(s.root.textContent).toMatch(/No 3DEP point cloud/));
  s.store.set({ page: { name: 'map' } });
  expect(s.root.textContent).toBe('');
});

test('Back frees the scene', async () => {
  const s = open();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  s.root.querySelector<HTMLButtonElement>('button[aria-label="Back to map"]')!.click();
  expect(s.store.get().page.name).toBe('map');
  expect(s.scene.api.dispose).toHaveBeenCalled();
});

const openSized = (sizeM: number, boxM: number) => {
  const store = createStore<AppState>(initialState());
  const root = document.createElement('div');
  const scene = fakeScene();
  const load = vi.fn(async (): Promise<PointResult> => ({ data: { ...POINTS, boxM } }));
  mountPointsPage(root, store, { load, createScene: async () => scene.api });
  store.set({ page: { name: 'points', lat: 36.15, lng: -95.99, label: 'A', sizeM } });
  return { store, root, load, scene };
};

test('a sized box is passed to the loader, named in the info line and sets the slice range', async () => {
  const s = openSized(320, 320);
  expect(s.load).toHaveBeenCalledWith(36.15, -95.99, expect.any(Function), 320, expect.any(AbortSignal));
  await vi.waitFor(() => expect(s.root.textContent).toContain('320 m box'));
  const pos = s.root.querySelector<HTMLInputElement>('input[aria-label="Slice position"]')!;
  expect(pos.min).toBe('-160');
  expect(pos.max).toBe('160');
});

test('the same spot at another size loads again', async () => {
  const s = openSized(320, 320);
  await vi.waitFor(() => expect(s.root.textContent).toContain('320 m box'));
  s.store.set({ page: { name: 'points', lat: 36.15, lng: -95.99, label: 'A', sizeM: 600 } });
  expect(s.load).toHaveBeenCalledTimes(2);
  expect(s.load).toHaveBeenLastCalledWith(36.15, -95.99, expect.any(Function), 600, expect.any(AbortSignal));
});

// ---- the user's own point cloud ----

const OWN_POINTS: PointSet = {
  n: 1234, x: new Float32Array([0, 1]), y: new Float32Array([0, 1]), z: new Float32Array([200, 201]),
  intensity: new Uint16Array([1, 2]), cls: new Uint8Array([2, 5]), zMin: 200, zMax: 201, iMax: 2, dataset: 'site.copc.laz', year: 0, boxM: 150,
  stats: { densityPerM2: 233.4, groundShare: 0.094 },
};
const CLOUD: OwnCloud = { name: 'site.copc.laz', bounds: [-96.0, 36.1, -95.98, 36.2], points: 99, wkt: 'W' };
const ELSEWHERE: OwnCloud = { name: 'far.copc.laz', bounds: [-90, 30, -89.9, 30.1], points: 5, wkt: 'W' };

function openOwn(o: { cloud?: OwnCloud | null; loadOwn?: Mock<Loader<'loadOwn'>>; at?: [number, number] } = {}) {
  const store = createStore<AppState>({ ...initialState(), ownCloud: o.cloud ?? null });
  const root = document.createElement('div');
  const scene = fakeScene();
  const load = vi.fn(async (): Promise<PointResult> => ({ data: POINTS }));
  const loadOwn = o.loadOwn ?? vi.fn(async (): Promise<PointResult> => ({ data: OWN_POINTS }));
  mountPointsPage(root, store, { load, loadOwn, createScene: async () => scene.api });
  const [lat, lng] = o.at ?? [36.15, -95.99];
  store.set({ page: { name: 'points', lat, lng, label: 'Map centre' } });
  return { store, root, load, loadOwn, scene };
}
const sourceRow = (root: HTMLElement) => root.querySelector<HTMLElement>('.pc-source')!;

test('with no file the page shows no source switch', async () => {
  const s = openOwn();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  expect(sourceRow(s.root).hasAttribute('hidden')).toBe(true);
  expect(s.loadOwn).not.toHaveBeenCalled();
  expect([...s.root.querySelectorAll('button')].some(b => b.textContent === 'Choose a file')).toBe(true);
});

test('with a file covering the spot the page opens on My file and calls loadOwn', async () => {
  const s = openOwn({ cloud: CLOUD });
  expect(s.loadOwn).toHaveBeenCalledWith(36.15, -95.99, expect.any(Function), expect.any(AbortSignal));
  expect(s.load).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledWith(OWN_POINTS));
  expect(sourceRow(s.root).hasAttribute('hidden')).toBe(false);
  expect(s.root.textContent).toContain('Your own file. It stays on this device.');
  expect(s.root.textContent).not.toContain('Public 3DEP lidar points.');
});

test('the info line shows density and ground share', async () => {
  const s = openOwn({ cloud: CLOUD });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  expect(s.root.querySelector('.pc-info')!.textContent).toBe('1,234 points · site.copc.laz · 233 points/m2 · 9% ground · 150 m box');
});

test('with a file elsewhere the page opens on 3DEP, with the switch shown', async () => {
  const s = openOwn({ cloud: ELSEWHERE });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledWith(POINTS));
  expect(s.loadOwn).not.toHaveBeenCalled();
  expect(sourceRow(s.root).hasAttribute('hidden')).toBe(false);
  expect(s.root.textContent).toContain('Public 3DEP lidar points.');
});

test('switching to 3DEP loads 3DEP and back reloads the file', async () => {
  const s = openOwn({ cloud: CLOUD });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(1));
  click(s.root, '3DEP');
  expect(s.load).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(2));
  expect(s.scene.api.dispose).toHaveBeenCalledTimes(1);
  expect(s.root.textContent).toContain('Public 3DEP lidar points.');
  click(s.root, 'My file');
  expect(s.loadOwn).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(3));
  expect(s.root.textContent).toContain('Your own file. It stays on this device.');
});

test('a slow answer for the source switched away from is ignored', async () => {
  let release!: (r: PointResult) => void;
  const slow = vi.fn(() => new Promise<PointResult>(r => { release = r; }));
  const s = openOwn({ cloud: CLOUD, loadOwn: slow });
  click(s.root, '3DEP');
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledWith(POINTS));
  release({ data: OWN_POINTS });
  await new Promise(r => setTimeout(r, 20));
  expect(s.scene.api.setPoints).toHaveBeenCalledTimes(1);
  expect(s.root.textContent).toContain('Public 3DEP lidar points.');
});

test('a file that does not cover the spot shows the not-covered message and a Fly to file button', async () => {
  const s = openOwn({ cloud: ELSEWHERE, loadOwn: vi.fn(async (): Promise<PointResult> => ({ error: 'no-data' })) });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  click(s.root, 'My file');
  await vi.waitFor(() => expect(s.root.textContent).toContain('This file does not cover this spot.'));
  const got: CustomEvent[] = [];
  const on = (e: Event) => got.push(e as CustomEvent);
  window.addEventListener('klidar:flyto', on);
  click(s.root, 'Fly to file');
  window.removeEventListener('klidar:flyto', on);
  expect(got[0].detail).toEqual({ lng: -89.95, lat: 30.05, zoom: 15 });
  expect(s.store.get().page.name).toBe('map');
});

test('an unreadable file says so', async () => {
  const s = openOwn({ cloud: CLOUD, loadOwn: vi.fn(async (): Promise<PointResult> => ({ error: 'unavailable' })) });
  await vi.waitFor(() => expect(s.root.textContent).toContain('Could not read this file.'));
});

test('Choose a file on the page adopts the file and switches to it', async () => {
  polyfillBlobBytes();
  setOwnFile(null);
  const s = openOwn({ at: [36.1075, -95.998] });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledWith(POINTS));
  const input = s.root.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [copcFile('mine.copc.laz')], configurable: true });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(s.loadOwn).toHaveBeenCalledWith(36.1075, -95.998, expect.any(Function), expect.any(AbortSignal)));
  expect(s.store.get().ownCloud?.name).toBe('mine.copc.laz');
  expect(sourceRow(s.root).hasAttribute('hidden')).toBe(false);
  setOwnFile(null);
});

test('a refused file on the page shows its message and changes nothing', async () => {
  polyfillBlobBytes();
  const s = openOwn();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  const input = s.root.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [copcFile('bad.copc.laz', null)], configurable: true });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(s.root.textContent).toContain("KLIDAR cannot read this file's coordinate system."));
  expect(s.store.get().ownCloud).toBeNull();
  expect(s.loadOwn).not.toHaveBeenCalled();
});


// ---- the USGS 2025 lidar source ----

const TILE = { block: 3, x: 2748000, y: 282000 };
const D25_POINTS: PointSet = {
  n: 3000, x: new Float32Array([0, 1]), y: new Float32Array([0, 1]), z: new Float32Array([130, 131]),
  intensity: new Uint16Array([1, 2]), cls: new Uint8Array([2, 5]), zMin: 130, zMax: 131, iMax: 2, dataset: 'USGS_LPC_OK_ArkansasCacheLCimarron_D25', year: 2025, boxM: 150,
  stats: { densityPerM2: 12, groundShare: 0.7 },
};
function openD25(o: { tiles?: typeof TILE[]; loadD25?: Mock<Loader<'loadD25'>>; cloud?: OwnCloud | null } = {}) {
  const store = createStore<AppState>({ ...initialState(), ownCloud: o.cloud ?? null });
  const root = document.createElement('div');
  const scene = fakeScene();
  const load = vi.fn(async (): Promise<PointResult> => ({ data: POINTS }));
  const loadOwn = vi.fn(async (): Promise<PointResult> => ({ data: OWN_POINTS }));
  const loadD25 = o.loadD25 ?? vi.fn(async (): Promise<PointResult> => ({ data: D25_POINTS }));
  mountPointsPage(root, store, { load, loadOwn, loadD25, d25Tiles: () => o.tiles ?? [TILE], createScene: async () => scene.api });
  store.set({ page: { name: 'points', lat: 35.7484, lng: -95.3694, label: 'Map centre' } });
  return { store, root, load, loadOwn, loadD25, scene };
}
const labels = (root: HTMLElement) => [...sourceRow(root).querySelectorAll('button')].map(b => b.textContent);

test('where D25 reaches, the Source row offers 2025 lidar beside 3DEP', async () => {
  const s = openD25();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  expect(sourceRow(s.root).hasAttribute('hidden')).toBe(false);
  expect(labels(s.root)).toEqual(['3DEP', '2025 lidar']);
});

test('where D25 does not reach, there is no 2025 lidar option and no row', async () => {
  const s = openD25({ tiles: [] });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  expect(sourceRow(s.root).hasAttribute('hidden')).toBe(true);
  expect(labels(s.root)).toEqual(['3DEP']);
});

test('the page opens on 3DEP even where D25 reaches, and downloads nothing from D25 until it is tapped', async () => {
  const s = openD25();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledWith(POINTS));
  expect(s.load).toHaveBeenCalledTimes(1);
  expect(s.loadD25).not.toHaveBeenCalled();
});

test('with a file and D25 both available the row has three options', async () => {
  const s = openD25({ cloud: CLOUD });
  expect(labels(s.root)).toEqual(['3DEP', '2025 lidar', 'My file']);
});

test('tapping 2025 lidar reads the D25 tiles and shows their density line, kicker and note', async () => {
  const s = openD25();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(1));
  click(s.root, '2025 lidar');
  expect(s.loadD25).toHaveBeenCalledWith(35.7484, -95.3694, expect.any(Function), undefined, expect.any(AbortSignal));
  expect(s.root.textContent).toContain('Finding the 2025 lidar…');
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledWith(D25_POINTS));
  expect(s.root.querySelector('.pc-info')!.textContent).toBe('3,000 points · USGS D25 2025 · 12 points/m2 · 70% ground · 150 m box');
  expect(s.root.querySelector('.page-kicker')!.textContent).toBe('3D · USGS 2025 lidar');
  expect(s.root.textContent).toContain('Public USGS 2025 lidar points.');
  expect(s.root.textContent).not.toContain('Public 3DEP lidar points.');
});

test('a known site\'s box size reaches the D25 read too', async () => {
  const store = createStore<AppState>(initialState());
  const root = document.createElement('div');
  const loadD25 = vi.fn(async (): Promise<PointResult> => ({ data: { ...D25_POINTS, boxM: 320 } }));
  mountPointsPage(root, store, { load: vi.fn(async (): Promise<PointResult> => ({ data: POINTS })), loadD25, d25Tiles: (_a, _b, size) => (size === 320 ? [TILE] : []), createScene: async () => fakeScene().api });
  store.set({ page: { name: 'points', lat: 35.7484, lng: -95.3694, label: 'A', sizeM: 320 } });
  click(root, '2025 lidar');
  expect(loadD25).toHaveBeenCalledWith(35.7484, -95.3694, expect.any(Function), 320, expect.any(AbortSignal));
});

test.each([
  ['no-data', 'No 2025 lidar points at this spot.'],
  ['offline', 'Offline. The 2025 lidar needs a connection.'],
  ['unavailable', 'Could not read the 2025 lidar here. Sign in and try again.'],
])('a D25 %s answer says %s', async (error, text) => {
  const s = openD25({ loadD25: vi.fn(async (): Promise<PointResult> => ({ error } as PointResult)) });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(1));
  click(s.root, '2025 lidar');
  await vi.waitFor(() => expect(s.root.textContent).toContain(text));
});

test('progress while reading D25 counts tiles', async () => {
  let report!: (d: number, t: number) => void;
  const loadD25 = vi.fn((_a: number, _b: number, onProgress: (d: number, t: number) => void) => { report = onProgress; return new Promise<PointResult>(() => {}); });
  const s = openD25({ loadD25 });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(1));
  click(s.root, '2025 lidar');
  report(1, 3);
  expect(s.root.textContent).toContain('Reading points · 1 of 3 tiles');
});

test('switching away from a running D25 read cancels it and ignores its late answer', async () => {
  let signal!: AbortSignal, release!: (r: PointResult) => void;
  const loadD25 = vi.fn((_a: number, _b: number, _p: unknown, _s: unknown, sig?: AbortSignal) => { signal = sig!; return new Promise<PointResult>(r => { release = r; }); });
  const s = openD25({ loadD25 });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(1));
  click(s.root, '2025 lidar');
  expect(signal.aborted).toBe(false);
  click(s.root, '3DEP');
  expect(signal.aborted).toBe(true);
  release({ data: D25_POINTS });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(2));
  await new Promise(r => setTimeout(r, 20));
  expect(s.scene.api.setPoints).not.toHaveBeenCalledWith(D25_POINTS);
  expect(s.root.textContent).toContain('Public 3DEP lidar points.');
});

test('leaving the page cancels a running read', async () => {
  let signal!: AbortSignal;
  const loadD25 = vi.fn((_a: number, _b: number, _p: unknown, _s: unknown, sig?: AbortSignal) => { signal = sig!; return new Promise<PointResult>(() => {}); });
  const s = openD25({ loadD25 });
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(1));
  click(s.root, '2025 lidar');
  s.store.set({ page: { name: 'map' } });
  expect(signal.aborted).toBe(true);
});

test('adopting a file while D25 is available adds My file to the one row', async () => {
  polyfillBlobBytes();
  setOwnFile(null);
  const s = openD25();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalledTimes(1));
  const input = s.root.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [copcFile('mine.copc.laz')], configurable: true });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(s.loadOwn).toHaveBeenCalled());
  expect(labels(s.root)).toEqual(['3DEP', '2025 lidar', 'My file']);
  expect(s.root.querySelectorAll('.pc-source').length).toBe(1);
  setOwnFile(null);
});

test('3D opened from a park page goes back to that park', async () => {
  const store = createStore<AppState>(initialState());
  const root = document.createElement('div');
  mountPointsPage(root, store, { load: vi.fn(async (): Promise<PointResult> => ({ data: POINTS })), createScene: async () => fakeScene().api });
  store.set({ page: { name: 'points', lat: 36.15, lng: -95.99, label: 'A', fromSite: 'spiro-mounds' } });
  expect(root.querySelector('button[aria-label="Back to map"]')).toBeNull();
  root.querySelector<HTMLButtonElement>('button[aria-label="Back to site"]')!.click();
  expect(store.get().page).toEqual({ name: 'site', slug: 'spiro-mounds' });
});

test('where back goes does not reload the points', async () => {
  const s = openSized(150, 150);
  await vi.waitFor(() => expect(s.load).toHaveBeenCalledTimes(1));
  s.store.set({ page: { name: 'points', lat: 36.15, lng: -95.99, label: 'A', sizeM: 150, fromSite: 'spiro-mounds' } });
  expect(s.load).toHaveBeenCalledTimes(1);
  expect(s.root.querySelector('button[aria-label="Back to site"]')).not.toBeNull();
});

test('the Trees switch shows, ghosts or hides everything that is not ground, and is remembered', async () => {
  localStorage.removeItem('klidar.pointTrees');
  const s = open();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  expect(s.scene.api.setTrees).toHaveBeenLastCalledWith('show');
  click(s.root, 'Ghost');
  expect(s.scene.api.setTrees).toHaveBeenLastCalledWith('ghost');
  click(s.root, 'Off');
  expect(s.scene.api.setTrees).toHaveBeenLastCalledWith('off');
  const again = open();
  await vi.waitFor(() => expect(again.scene.api.setTrees).toHaveBeenCalledWith('off'));
  localStorage.removeItem('klidar.pointTrees');
});

test('edge lighting starts on and the Edges toggle turns it off', async () => {
  localStorage.removeItem('klidar.pointEdges');
  const s = open();
  await vi.waitFor(() => expect(s.scene.api.setEdges).toHaveBeenCalledWith(true));
  click(s.root, 'Edges');
  expect(s.scene.api.setEdges).toHaveBeenLastCalledWith(false);
  localStorage.removeItem('klidar.pointEdges');
});

test('Relief and Above colour modes recolour the scene and explain themselves', async () => {
  const s = open();
  await vi.waitFor(() => expect(s.scene.api.setPoints).toHaveBeenCalled());
  click(s.root, 'Relief');
  expect(s.root.textContent).toMatch(/Orange stands above the ground within 15 m/);
  click(s.root, 'Above');
  expect(s.root.textContent).toMatch(/trees, brush and buildings/);
  expect(s.scene.api.setColors).toHaveBeenCalledTimes(3);
});

test('the info line says how much of the ground the lidar saw', async () => {
  const { terrainOf } = await import('../../src/pointcloud/terrain');
  const p: PointSet = { ...POINTS };
  p.terrain = terrainOf(p);
  const s = open(vi.fn(async (): Promise<PointResult> => ({ data: p })));
  await vi.waitFor(() => expect(s.root.textContent).toMatch(/ground seen in \d+% of 1 m cells/));
});
