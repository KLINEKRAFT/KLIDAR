import { createStore, initialState } from '../../src/state/store';

test('store notifies subscribers with merged state', () => {
  const s = createStore({ a: 1, b: 2 });
  const seen: unknown[] = [];
  s.subscribe(v => seen.push(v));
  s.set({ b: 3 });
  expect(seen.at(-1)).toEqual({ a: 1, b: 3 });
});

test('unsubscribe stops notifications', () => {
  const s = createStore({ a: 1 });
  let n = 0;
  const off = s.subscribe(() => n++);
  off();
  s.set({ a: 2 });
  expect(n).toBe(0);
});

test('initial state defaults', () => {
  expect(initialState()).toMatchObject({
    theme: 'gunmetal', view: 'relief', reliefScale: 15, sunAzimuth: 315, exaggeration: 3,
    sheet: 'none', dock: { expanded: false, index: 0 }, terrainStatus: 'loading',
  });
});
