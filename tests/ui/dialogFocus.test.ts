import { mountFirstLaunch } from '../../src/ui/firstLaunch';
import { openLightbox } from '../../src/sites/gallery';
import { createStore, initialState } from '../../src/state/store';

const tab = (shift = false) => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }));
afterEach(() => { document.body.replaceChildren(); });

// KL-056: the first-launch notice must be acknowledged; Tab may not walk past it into the app.
test('Tab stays inside the first-launch notice', async () => {
  const behind = document.createElement('button'); document.body.append(behind);
  const root = document.createElement('div'); document.body.append(root);
  const mem = new Map<string, string>();
  mountFirstLaunch(root, createStore(initialState()), { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v); } });
  const ok = root.querySelector<HTMLElement>('.first-ok')!;
  const first = root.querySelector<HTMLElement>('a[href^="tel:"]')!;
  ok.focus(); tab();
  expect(document.activeElement).toBe(first);
  tab(true);
  expect(document.activeElement).toBe(ok);
  behind.focus(); tab();
  expect(root.contains(document.activeElement)).toBe(true);
  ok.click();
  behind.focus(); tab();
  expect(document.activeElement).toBe(behind);
});

// KL-057: the image viewer keeps Tab inside, and Escape closes it wherever focus is.
test('Tab stays inside the image viewer and Escape always closes it', () => {
  const behind = document.createElement('button'); document.body.append(behind);
  openLightbox([{ file: 'a.jpg', alt: 'a', caption: 'c', displayKind: 'Photo', credit: 'x', license: 'CC', sourceUrl: 'https://example.org' } as never, { file: 'b.jpg', alt: 'b', caption: 'c', displayKind: 'Photo', credit: 'x', license: 'CC', sourceUrl: 'https://example.org' } as never], 0, behind);
  const box = document.querySelector<HTMLElement>('.lightbox')!;
  const stops = [...box.querySelectorAll<HTMLElement>('button:not([disabled]), [href]')];
  stops[stops.length - 1].focus(); tab();
  expect(document.activeElement).toBe(stops[0]);
  behind.focus(); tab();
  expect(box.contains(document.activeElement)).toBe(true);
  behind.focus();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(document.querySelector('.lightbox')).toBeNull();
});
