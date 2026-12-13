import { looksLikeCoordinates, parseCoordinates } from '../../src/geo/coords';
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

// KL-055: anything written as coordinates stays on the phone, even when it cannot be used.
test.each(['35.31, -94.57, 12', 'lat 35.31 lng -94.57', 'latitude: 35.31, longitude: -94.57', '35 N 94 E'])('%s is recognised as coordinates, so it is never sent to a place search', (text) => {
  expect(looksLikeCoordinates(text)).toBe(true);
});
test.each(['Tulsa', '74959', 'S12 T10N R5E', '123 Main St', 'Spiro, OK'])('%s is not mistaken for coordinates', (text) => {
  expect(looksLikeCoordinates(text)).toBe(false);
});
test('hemisphere letters do not get a position outside North America through', () => {
  expect(parseCoordinates('35 N 94 E')).toBeNull();
  expect(parseCoordinates('35.31 N 94.57 W')).toEqual({ lat: 35.31, lng: -94.57 });
});
test('the words lat and lng around a pair are read, not rejected', () => {
  expect(parseCoordinates('lat 35.31 lng -94.57')).toEqual({ lat: 35.31, lng: -94.57 });
  expect(parseCoordinates('Latitude: 35.31, Longitude: -94.57')).toEqual({ lat: 35.31, lng: -94.57 });
});
