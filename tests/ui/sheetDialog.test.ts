// KL-013: a sheet is a dialog. It has a name, takes focus, keeps Tab inside, closes on Escape
// and hands focus back to the control that opened it.
import { mountSheet } from '../../src/ui/sheet';
import { el } from '../../src/ui/dom';
import { createStore, initialState, type AppState } from '../../src/state/store';

function setup() {
  const store = createStore<AppState>(initialState());
  const opener = el('button', { text: 'Open layers' });
  const root = el('div');
  document.body.replaceChildren(opener, root);
  mountSheet(root, store, 'layers', (body) => {
    body.append(el('div', { className: 'sheet-title' }, el('h2', { text: 'Layers' })), el('button', { text: 'First' }), el('button', { text: 'Last' }));
    return () => {};
  });
  mountSheet(root, store, 'laws', (body) => {
    body.append(el('div', { className: 'sheet-title' }, el('h2', { text: 'Laws and reporting' })), el('button', { text: 'Only' }));
    return () => {};
  });
  opener.focus();
  const sheet = () => root.querySelector<HTMLElement>('.sheet');
  const key = (k: string, shift = false) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));
  const byText = (t: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === t)!;
  return { store, opener, root, sheet, key, byText };
}

test('the sheet is named by its heading', () => {
  const { store, sheet } = setup();
  store.set({ sheet: 'layers' });
  const id = sheet()!.getAttribute('aria-labelledby')!;
  expect(document.getElementById(id)!.textContent).toBe('Layers');
  expect(sheet()!.getAttribute('role')).toBe('dialog');
});

test('opening a sheet moves focus into it, and closing gives focus back to the opener', () => {
  const { store, opener, sheet } = setup();
  store.set({ sheet: 'layers' });
  expect(sheet()!.contains(document.activeElement)).toBe(true);
  store.set({ sheet: 'none' });
  expect(document.activeElement).toBe(opener);
});

test('Escape closes the sheet', () => {
  const { store, key } = setup();
  store.set({ sheet: 'layers' });
  key('Escape');
  expect(store.get().sheet).toBe('none');
});

test('Escape leaves the sheet open while a full-screen image is showing over it', () => {
  const { store, key } = setup();
  store.set({ sheet: 'layers' });
  const box = el('div', { className: 'lightbox' });
  document.body.append(box);
  key('Escape');
  expect(store.get().sheet).toBe('layers');
  box.remove();
});

test('Tab stays inside the sheet, wrapping at both ends', () => {
  const { store, key, byText, sheet } = setup();
  store.set({ sheet: 'layers' });
  byText('Last').focus();
  key('Tab');
  expect(document.activeElement).toBe(sheet()!.querySelector('button'));
  key('Tab', true);
  expect(document.activeElement).toBe(byText('Last'));
});

test('focus that has ended up outside the sheet is brought back in on Tab', () => {
  const { store, opener, sheet } = setup();
  store.set({ sheet: 'layers' });
  opener.focus();
  opener.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  expect(sheet()!.contains(document.activeElement)).toBe(true);
});

test('going from one sheet to another keeps focus in the new sheet, and the last close returns to the first opener', () => {
  const { store, opener, sheet } = setup();
  store.set({ sheet: 'layers' });
  store.set({ sheet: 'laws' });
  expect(sheet()!.getAttribute('data-sheet')).toBe('laws');
  expect(sheet()!.contains(document.activeElement)).toBe(true);
  store.set({ sheet: 'none' });
  expect(document.activeElement).toBe(opener);
});

test('a closed sheet no longer listens for keys', () => {
  const { store, key } = setup();
  store.set({ sheet: 'layers' });
  store.set({ sheet: 'none' });
  store.set({ candidateId: 'x' });
  key('Escape');
  expect(store.get().sheet).toBe('none');
});

const wide = (on: boolean) => { window.matchMedia = vi.fn(() => ({ matches: on, addEventListener() {}, removeEventListener() {} })) as never; };
afterEach(() => { delete (window as { matchMedia?: unknown }).matchMedia; });

test('on a wide screen the docked sheet is not modal, lets Tab leave, and still closes on Escape', () => {
  wide(true);
  const { store, sheet, byText, key } = setup();
  store.set({ sheet: 'layers' });
  expect(sheet()!.getAttribute('aria-modal')).toBe('false');
  byText('Last').focus();
  const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(false);
  key('Escape');
  expect(store.get().sheet).toBe('none');
});

test('on a narrow screen the sheet stays modal and traps Tab', () => {
  wide(false);
  const { store, sheet, byText } = setup();
  store.set({ sheet: 'layers' });
  expect(sheet()!.getAttribute('aria-modal')).toBe('true');
  byText('Last').focus();
  const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
});

test('an open sheet follows the window across the wide breakpoint', () => {
  let fire: () => void = () => {};
  let matches = false;
  window.matchMedia = vi.fn(() => ({ get matches() { return matches; }, addEventListener: (_: string, f: () => void) => { fire = f; }, removeEventListener() {} })) as never;
  const { store, sheet } = setup();
  store.set({ sheet: 'layers' });
  expect(sheet()!.getAttribute('aria-modal')).toBe('true');
  matches = true; fire();
  expect(sheet()!.getAttribute('aria-modal')).toBe('false');
  matches = false; fire();
  expect(sheet()!.getAttribute('aria-modal')).toBe('true');
});
