import { mountShortcuts } from '../../src/ui/shortcuts';
import { createStore, initialState, type AppState } from '../../src/state/store';

let off: () => void = () => {};
afterEach(() => { off(); document.body.replaceChildren(); });

const setup = (patch: Partial<AppState> = {}) => {
  const store = createStore<AppState>({ ...initialState(), ...patch });
  off = mountShortcuts(store);
  return store;
};
const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const record = (name: string) => { const got: unknown[] = []; const f = (e: Event) => got.push((e as CustomEvent).detail); window.addEventListener(name, f); return { got, stop: () => window.removeEventListener(name, f) }; };

test('plus and minus zoom the map', () => {
  setup();
  const z = record('klidar:zoom');
  press('+'); press('='); press('-');
  z.stop();
  expect(z.got).toEqual([1, 1, -1]);
});

test('arrow keys pan the map by 120 px', () => {
  setup();
  const p = record('klidar:pan');
  press('ArrowLeft'); press('ArrowRight'); press('ArrowUp'); press('ArrowDown');
  p.stop();
  expect(p.got).toEqual([{ dx: -120, dy: 0 }, { dx: 120, dy: 0 }, { dx: 0, dy: -120 }, { dx: 0, dy: 120 }]);
});

test('A toggles the aerial layer, L opens layers, N opens the notebook', () => {
  const store = setup();
  press('a');
  expect(store.get().context.aerial).toBe(true);
  press('A');
  expect(store.get().context.aerial).toBe(false);
  press('l');
  expect(store.get().sheet).toBe('layers');
  store.set({ sheet: 'none' });
  press('n');
  expect(store.get().page).toEqual({ name: 'notebook' });
});

test('S presses the Scan view button', () => {
  setup();
  const b = document.createElement('button'); b.className = 'scan-btn';
  const click = vi.fn(); b.addEventListener('click', click);
  document.body.append(b);
  press('s');
  expect(click).toHaveBeenCalledTimes(1);
});

test.each(['input', 'textarea', 'select'])('typing in a %s never triggers a shortcut', (tag) => {
  const store = setup();
  const field = document.createElement(tag); document.body.append(field);
  const z = record('klidar:zoom');
  for (const k of ['a', 'l', 'n', 's', '+', '-']) press(k, {}, field);
  z.stop();
  expect(store.get().context.aerial).toBe(false);
  expect(store.get().sheet).toBe('none');
  expect(store.get().page).toEqual({ name: 'map' });
  expect(z.got).toEqual([]);
});

test('typing in a contenteditable element never triggers a shortcut', () => {
  const store = setup();
  const div = document.createElement('div'); div.setAttribute('contenteditable', 'true'); document.body.append(div);
  press('a', {}, div);
  expect(store.get().context.aerial).toBe(false);
});

test.each(['ctrlKey', 'metaKey', 'altKey'])('%s held leaves browser combinations alone', (mod) => {
  const store = setup();
  const z = record('klidar:zoom');
  press('l', { [mod]: true }); press('n', { [mod]: true }); press('+', { [mod]: true }); press('a', { [mod]: true });
  z.stop();
  expect(store.get().sheet).toBe('none');
  expect(store.get().page).toEqual({ name: 'map' });
  expect(store.get().context.aerial).toBe(false);
  expect(z.got).toEqual([]);
});

test('nothing happens while a sheet is open', () => {
  const store = setup({ sheet: 'settings' });
  const z = record('klidar:zoom');
  press('a'); press('n'); press('+');
  z.stop();
  expect(store.get().context.aerial).toBe(false);
  expect(store.get().page).toEqual({ name: 'map' });
  expect(z.got).toEqual([]);
  expect(store.get().sheet).toBe('settings');
});

test('nothing happens while a page is open', () => {
  const store = setup({ page: { name: 'sites' } });
  press('a'); press('l');
  expect(store.get().context.aerial).toBe(false);
  expect(store.get().sheet).toBe('none');
});

test('the returned function removes the listener', () => {
  const store = setup();
  off();
  press('a');
  expect(store.get().context.aerial).toBe(false);
});

test('arrow keys pressed inside the dock are left to the dock', () => {
  setup();
  const dock = document.createElement('div');
  dock.className = 'dock';
  const inner = document.createElement('button');
  dock.append(inner);
  document.body.append(dock);
  const p = record('klidar:pan');
  const z = record('klidar:zoom');
  press('ArrowLeft', {}, inner);
  press('+', {}, inner);
  p.stop(); z.stop();
  expect(p.got).toEqual([]);
  expect(z.got).toEqual([1]);
});
