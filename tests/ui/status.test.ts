import { mountStatus } from '../../src/ui/status';
import { createStore, initialState } from '../../src/state/store';

test('status panel shows copy for each state', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  s.set({ terrainStatus: 'no-coverage' });
  expect(root.textContent).toContain('No lidar here. Pan to the US or southern Canada.');
  s.set({ terrainStatus: 'unavailable' });
  expect(root.textContent).toContain('Terrain service not responding.');
  s.set({ terrainStatus: 'ok' });
  expect(root.textContent).toBe('');
});

test('status panel is announced to screen readers', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  s.set({ terrainStatus: 'unavailable' });
  expect(root.querySelector('[role="status"]')).not.toBeNull();
});

test('a computed view that failed says so on the map, and a tap tries again', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  s.set({ terrainStatus: 'ok', computeStatus: 'read-failed' });
  expect(root.textContent).toContain('Could not compute this view');
  const btn = root.querySelector('button')!;
  expect(btn.textContent).toContain('Retry');
  btn.click();
  expect(s.get().computeRetry).toBe(1);
});

test('no 1 m lidar is explained on the map', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  s.set({ terrainStatus: 'ok', computeStatus: 'no-tiles' });
  expect(root.textContent).toContain('No 1 m lidar here');
});

test('computing shows a quiet note, and a zoomed-out view says only the centre is computed', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  s.set({ terrainStatus: 'ok', computeStatus: 'loading' });
  expect(root.textContent).toContain('Computing');
  s.set({ computeStatus: 'ready', computeClipped: true });
  expect(root.textContent).toContain('centre 2 km');
  s.set({ computeClipped: false });
  expect(root.textContent).toBe('');
});

test('the terrain service message comes first', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  s.set({ terrainStatus: 'unavailable', computeStatus: 'read-failed' });
  expect(root.textContent).toContain('Terrain service not responding');
});

// KL-052: the 'offline' code also covers a lidar service that is down, so the line must not claim the phone is offline.
test('a lidar service that cannot be reached is not called being offline', async () => {
  const { mountStatus } = await import('../../src/ui/status');
  const { createStore, initialState } = await import('../../src/state/store');
  const root = document.createElement('div');
  const store = createStore({ ...initialState(), computeStatus: 'offline' as never });
  mountStatus(root, store as never);
  expect(root.textContent).toContain('Elevation service not responding');
  expect(root.textContent).not.toMatch(/offline/i);
  expect(root.querySelector('button')?.textContent).toBe('Retry');
});

test('a terrain service that stopped answering can be retried with a tap', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  let reloads = 0;
  const on = () => { reloads++; };
  window.addEventListener('klidar:reload-tiles', on);
  s.set({ terrainStatus: 'unavailable' });
  root.querySelector('button')!.click();
  window.removeEventListener('klidar:reload-tiles', on);
  expect(reloads).toBe(1);
  expect(s.get().terrainStatus).toBe('loading');
  expect(s.get().computeRetry).toBe(1);
});

test('losing the connection says so, and getting it back tries again by itself', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  s.set({ terrainStatus: 'unavailable' });
  window.dispatchEvent(new Event('offline'));
  expect(root.textContent).toContain('Offline');
  let reloads = 0;
  const on = () => { reloads++; };
  window.addEventListener('klidar:reload-tiles', on);
  window.dispatchEvent(new Event('online'));
  window.removeEventListener('klidar:reload-tiles', on);
  expect(reloads).toBeGreaterThan(0);
  expect(s.get().terrainStatus).toBe('loading');
  expect(root.textContent).not.toContain('Offline');
});
