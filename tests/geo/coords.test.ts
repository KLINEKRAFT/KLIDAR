import { parseCoordinates } from '../../src/geo/coords';
import { mountSearchBar } from '../../src/ui/searchBar';
import { createStore, initialState } from '../../src/state/store';

test.each([
  ['36.07, -95.08', 36.07, -95.08],
  ['36.07 -95.08', 36.07, -95.08],
  ['  36.07,-95.08  ', 36.07, -95.08],
  ['-95.08, 36.07', 36.07, -95.08],
  [`36°4'12"N 95°4'48"W`, 36.07, -95.08],
  ['36 4 12 N 95 4 48 W', 36.07, -95.08],
  ['36.07N 95.08W', 36.07, -95.08],
  ['36.07N, 95.08W', 36.07, -95.08],
  ['49.28, -123.12', 49.28, -123.12],
])('parses %s', (text, lat, lng) => {
  const p = parseCoordinates(text)!;
  expect(p).not.toBeNull();
  expect(p.lat).toBeCloseTo(lat, 4);
  expect(p.lng).toBeCloseTo(lng, 4);
});

test.each(['', 'tulsa', '200, 300', '91, 10', '36.07', '12, 34', '36.07, -95.08, 4', 'N W'])('rejects %s', text => {
  expect(parseCoordinates(text)).toBeNull();
});

test('enter with valid coordinates calls onGo', () => {
  const root = document.createElement('div');
  const go = vi.fn();
  mountSearchBar(root, createStore(initialState()), go);
  const input = root.querySelector('input')!;
  input.value = '36.07, -95.08';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(go).toHaveBeenCalledWith({ lat: 36.07, lng: -95.08 });
});

test('a word that is not a place shows a hint, does not call onGo, and the hint clears on typing', async () => {
  const root = document.createElement('div');
  const go = vi.fn();
  mountSearchBar(root, createStore(initialState()), go, { places: async () => ({ data: [] }) });
  const input = root.querySelector('input')!;
  input.value = 'qwxyz';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  await vi.waitFor(() => expect(root.textContent).toContain('No place found'));
  expect(go).not.toHaveBeenCalled();
  input.value = '36';
  input.dispatchEvent(new Event('input'));
  expect(root.textContent).not.toContain('No place found');
});
