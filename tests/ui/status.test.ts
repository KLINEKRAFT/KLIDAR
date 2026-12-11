import { mountStatus } from '../../src/ui/status';
import { createStore, initialState } from '../../src/state/store';

test('status panel shows copy for each state', () => {
  const s = createStore(initialState());
  const root = document.createElement('div');
  mountStatus(root, s);
  s.set({ terrainStatus: 'no-coverage' });
  expect(root.textContent).toContain('No lidar here. Pan to the US or southern Canada.');
  s.set({ terrainStatus: 'unavailable' });
  expect(root.textContent).toContain('Terrain service not responding. Move the map to try again.');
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
