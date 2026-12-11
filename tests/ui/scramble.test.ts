import { scramble } from '../../src/ui/scramble';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('ends on the exact target text', async () => {
  const el = document.createElement('span');
  el.textContent = 'OLD';
  const done = scramble(el, 'FETCHING ELEVATION', { duration: 300 });
  await vi.advanceTimersByTimeAsync(400);
  await done;
  expect(el.textContent).toBe('FETCHING ELEVATION');
});

test('shows scrambled characters part way through', async () => {
  const el = document.createElement('span');
  el.textContent = '';
  scramble(el, 'KLIDAR', { duration: 600, rng: () => 0.5 });
  await vi.advanceTimersByTimeAsync(200);
  expect(el.textContent).not.toBe('KLIDAR');
  expect(el.textContent!.length).toBeGreaterThan(0);
});

test('screen readers get the final text at once', () => {
  const el = document.createElement('span');
  scramble(el, '36.0712 N 95.9900 W', { duration: 600 });
  expect(el.getAttribute('aria-label')).toBe('36.0712 N 95.9900 W');
});

test('reduced motion sets the text immediately', async () => {
  const el = document.createElement('span');
  await scramble(el, 'READY', { duration: 600, reducedMotion: true });
  expect(el.textContent).toBe('READY');
});

test('a newer scramble on the same element wins', async () => {
  const el = document.createElement('span');
  scramble(el, 'FIRST VALUE', { duration: 600 });
  const second = scramble(el, 'SECOND', { duration: 200 });
  await vi.advanceTimersByTimeAsync(800);
  await second;
  expect(el.textContent).toBe('SECOND');
});

test('spaces are never scrambled', async () => {
  const el = document.createElement('span');
  scramble(el, 'A B C', { duration: 600, rng: () => 0.9 });
  await vi.advanceTimersByTimeAsync(100);
  expect(el.textContent![1]).toBe(' ');
  expect(el.textContent![3]).toBe(' ');
});
