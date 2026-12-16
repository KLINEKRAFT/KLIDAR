// A bottom sheet closes when pulled down, from the handle or from its top while scrolled to the top.
import { attachSwipeDismiss, shouldDismiss, DISMISS_PX } from '../../src/ui/swipeDismiss';
import { mountSheet } from '../../src/ui/sheet';
import { el } from '../../src/ui/dom';
import { createStore, initialState, type AppState } from '../../src/state/store';

function touch(target: Element, type: string, x: number, y: number, t: number) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const pt = { clientX: x, clientY: y };
  Object.assign(e, { touches: type === 'touchend' ? [] : [pt], changedTouches: [pt] });
  Object.defineProperty(e, 'timeStamp', { value: t });
  target.dispatchEvent(e);
  return e;
}

function pull(target: Element, from: number, to: number, ms = 400, x = 100) {
  touch(target, 'touchstart', x, from, 0);
  const steps = 4;
  let moved: Event | undefined;
  for (let i = 1; i <= steps; i++) moved = touch(target, 'touchmove', x, from + ((to - from) * i) / steps, (ms * i) / steps);
  touch(target, 'touchend', x, to, ms);
  return moved!;
}

function setup() {
  const handle = el('button', { className: 'sheet-handle' });
  const slider = el('input', { attrs: { type: 'range' } });
  const text = el('p', { text: 'Body' });
  const sheet = el('div', { className: 'sheet' }, handle, text, slider);
  document.body.replaceChildren(sheet);
  let closed = 0;
  attachSwipeDismiss(sheet, handle, () => { closed++; });
  return { sheet, handle, slider, text, closed: () => closed };
}

test('a long pull or a quick flick closes; a short slow one does not', () => {
  expect(shouldDismiss(DISMISS_PX, 1000)).toBe(true);
  expect(shouldDismiss(40, 50)).toBe(true);
  expect(shouldDismiss(40, 400)).toBe(false);
  expect(shouldDismiss(10, 5)).toBe(false);
});

test('pulling the handle down closes the sheet and stops the page from scrolling', () => {
  const { handle, closed } = setup();
  const move = pull(handle, 100, 260);
  expect(move.defaultPrevented).toBe(true);
  expect(closed()).toBe(1);
});

test('a short pull springs back without closing', () => {
  const { handle, sheet, closed } = setup();
  pull(handle, 100, 140, 800);
  expect(closed()).toBe(0);
  expect(sheet.style.transform).toBe('');
});

test('the body pulls the sheet down only while it is scrolled to the top', () => {
  const { text, sheet, closed } = setup();
  sheet.scrollTop = 0;
  pull(text, 100, 260);
  expect(closed()).toBe(1);
  Object.defineProperty(sheet, 'scrollTop', { value: 50, configurable: true });
  pull(text, 100, 260);
  expect(closed()).toBe(1);
});

test('sliders, upward and sideways drags keep their own gestures', () => {
  const { slider, text, closed } = setup();
  pull(slider, 100, 260);
  pull(text, 260, 100);
  touch(text, 'touchstart', 100, 100, 0);
  touch(text, 'touchmove', 220, 130, 100);
  touch(text, 'touchmove', 300, 140, 200);
  touch(text, 'touchend', 300, 140, 200);
  expect(closed()).toBe(0);
});

test('a tap on the handle is not a drag', () => {
  const { handle, closed } = setup();
  pull(handle, 100, 103, 80);
  expect(closed()).toBe(0);
});

test('every sheet can be pulled down to close', () => {
  const store = createStore<AppState>(initialState());
  const root = el('div');
  document.body.replaceChildren(root);
  mountSheet(root, store, 'layers', (body) => { body.append(el('h2', { text: 'Layers' })); return () => {}; });
  store.set({ sheet: 'layers' });
  pull(root.querySelector('.sheet-handle')!, 100, 300);
  expect(store.get().sheet).toBe('none');
});
