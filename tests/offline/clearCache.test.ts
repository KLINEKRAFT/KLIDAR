import { clearCaches } from '../../src/ui/cache';
import { fakeCaches } from './fakeCaches';

test('Clear cache keeps areas saved offline; they are removed one by one from Offline areas', async () => {
  const { api, store } = fakeCaches();
  await api.open('klidar-shell-v1');
  await api.open('klidar-area-a1');
  vi.stubGlobal('caches', api);
  expect(await clearCaches()).toBe(1);
  expect([...store.keys()]).toEqual(['klidar-area-a1']);
  vi.unstubAllGlobals();
});
