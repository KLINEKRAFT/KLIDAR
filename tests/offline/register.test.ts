import { registerServiceWorker } from '../../src/offline/register';

test('the service worker is registered in production only', () => {
  const register = vi.fn(async () => ({}));
  const nav = { serviceWorker: { register } } as unknown as Navigator;
  expect(registerServiceWorker(nav, false)).toBe(false);
  expect(register).not.toHaveBeenCalled();
  expect(registerServiceWorker(nav, true)).toBe(true);
  expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
});

test('browsers without service workers are left alone', () => {
  expect(registerServiceWorker({} as Navigator, true)).toBe(false);
});
