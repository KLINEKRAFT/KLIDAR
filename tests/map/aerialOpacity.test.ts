import { setAerialOpacity, toggleAerial } from '../../src/map/aerialOpacity';
import { loadPrefs } from '../../src/state/prefs';
import { createStore, initialState, type AppState } from '../../src/state/store';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const setup = () => { const storage = mem(); return { storage, store: createStore<AppState>(initialState()) }; };

test('a value above 0 sets the opacity, turns aerial on and is remembered', () => {
  const { store, storage } = setup();
  setAerialOpacity(store, 40, storage);
  expect(store.get().aerialOpacity).toBe(40);
  expect(store.get().context.aerial).toBe(true);
  expect(loadPrefs(storage).aerialOpacity).toBe(40);
});

test('0 turns aerial off and keeps the remembered value', () => {
  const { store, storage } = setup();
  setAerialOpacity(store, 40, storage);
  setAerialOpacity(store, 0, storage);
  expect(store.get().context.aerial).toBe(false);
  expect(store.get().aerialOpacity).toBe(40);
  expect(loadPrefs(storage).aerialOpacity).toBe(40);
});

test('toggleAerial flips the layer and brings it back at the remembered value', () => {
  const { store, storage } = setup();
  setAerialOpacity(store, 30, storage);
  toggleAerial(store);
  expect(store.get().context.aerial).toBe(false);
  toggleAerial(store);
  expect(store.get().context.aerial).toBe(true);
  expect(store.get().aerialOpacity).toBe(30);
});

test('values clamp to 1..100 and junk is ignored', () => {
  const { store, storage } = setup();
  setAerialOpacity(store, 500, storage);
  expect(store.get().aerialOpacity).toBe(100);
  setAerialOpacity(store, 40, storage);
  setAerialOpacity(store, Number.NaN, storage);
  expect(store.get().aerialOpacity).toBe(40);
  expect(store.get().context.aerial).toBe(true);
});

test('dragging the slider down to 0 leaves a usable value for the A key', () => {
  const { store, storage } = setup();
  for (const v of [40, 3, 2, 1, 0]) setAerialOpacity(store, v, storage);
  expect(store.get().context.aerial).toBe(false);
  expect(store.get().aerialOpacity).toBe(10);
  expect(loadPrefs(storage).aerialOpacity).toBe(10);
  toggleAerial(store, storage);
  expect(store.get().context.aerial).toBe(true);
  expect(store.get().aerialOpacity).toBe(10);
});
