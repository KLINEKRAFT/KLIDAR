import { mountPointsPage, type SceneApi } from '../../src/pointcloud/page';
import { createStore, initialState, type AppState } from '../../src/state/store';
import type { PointResult, PointSet } from '../../src/pointcloud/types';

const POINTS: PointSet = {
  n: 2, x: new Float32Array([0, 1]), y: new Float32Array([0, 1]), z: new Float32Array([200, 201]),
  intensity: new Uint16Array([1, 2]), cls: new Uint8Array([2, 5]), zMin: 200, zMax: 201, iMax: 2, dataset: 'USGS_LPC_OK_X_2019', year: 2019, boxM: 150,
};

function fakeScene() {
  const calls: Record<string, unknown[]> = {};
  const api: SceneApi = {
    setPoints: vi.fn(), setColors: vi.fn((c: Float32Array) => { calls.colors = [c]; }), setExaggeration: vi.fn(), setSlice: vi.fn(), setExploded: vi.fn(), setInset: vi.fn(), dispose: vi.fn(),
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
  expect(s.load).toHaveBeenCalledWith(36.15, -95.99, expect.any(Function));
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
  expect(s.load).toHaveBeenCalledWith(36.15, -95.99, expect.any(Function), 320);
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
  expect(s.load).toHaveBeenLastCalledWith(36.15, -95.99, expect.any(Function), 600);
});
